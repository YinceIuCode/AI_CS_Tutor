"""Manual Docker integration tests for the real C++17 GDB Visualizer container.

Requires Docker Desktop / daemon running with ``offbyone-cpp-tracer:latest`` built:
    docker build -t offbyone-cpp-tracer:latest backend/sandbox/cpp_tracer
    pytest tests/manual/test_visualizer_docker.py -v
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from modules.visualizer import router as visualizer_router

app = FastAPI()
app.include_router(visualizer_router)
client = TestClient(app)


def test_cpp_gdb_real_avl_tree_trace():
    avl_code = """#include <iostream>
using namespace std;

struct Node {
    int key, height;
    Node *left, *right;
    Node(int k) : key(k), height(1), left(nullptr), right(nullptr) {}
};

int getHeight(Node* n) {
    return n ? n->height : 0;
}

Node* rotateRight(Node* y) {
    Node* x = y->left;
    Node* T2 = x->right;
    x->right = y;
    y->left = T2;
    y->height = 1 + max(getHeight(y->left), getHeight(y->right));
    x->height = 1 + max(getHeight(x->left), getHeight(x->right));
    return x;
}

int main() {
    Node* root = new Node(30);
    root->left = new Node(20);
    root->right = new Node(40);
    root->left->left = new Node(10);
    root->left->right = new Node(25);
    root->left->height = 2;
    root->height = 3;
    root = rotateRight(root);
    cout << root->key << " " << root->right->key << " " << root->right->left->key << endl;
    return 0;
}
"""
    res = client.post(
        "/api/visualizer/trace",
        json={"code": avl_code, "language": "cpp", "stdin": ""},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    trace = body["trace"]
    steps = trace["steps"]
    assert trace["totalSteps"] == len(steps)
    assert trace["totalSteps"] >= 20

    ctor_steps = [s for s in steps if "Node::Node" in s["funcName"]]
    assert len(ctor_steps) == 5
    assert steps[0]["heap"] == []
    assert steps[0]["stack"][0]["locals"]["root"]["value"] == "?"
    first_ctor_frame = ctor_steps[0]["stack"][-1]
    assert "this" in first_ctor_frame["locals"]
    assert first_ctor_frame["locals"]["this"]["refId"] == "o1"
    assert first_ctor_frame["locals"]["k"]["value"] == "30"
    assert ctor_steps[0]["stack"][0]["locals"]["root"]["value"] == "?"
    assert ctor_steps[0]["stack"][0]["locals"]["root"]["refId"] is None

    second_ctor_idx = ctor_steps[1]["stepIndex"]
    after_second_ctor = steps[second_ctor_idx + 1]
    assert after_second_ctor["funcName"] == "main"
    assert after_second_ctor["line"] == 27
    after_heap = {obj["id"]: obj for obj in after_second_ctor["heap"]}
    assert set(after_heap.keys()) == {"o1", "o2"}
    assert after_heap["o1"]["fields"]["left"]["refId"] == "o2"
    assert after_heap["o2"]["fields"]["key"]["value"] == "20"

    final_step = steps[-1]
    assert final_step["stdout"].strip() == "20 30 25"
    heap_by_id = {obj["id"]: obj for obj in final_step["heap"]}
    assert len(heap_by_id) == 5

    root_ref = final_step["stack"][0]["locals"]["root"]["refId"]
    assert root_ref is not None
    root_obj = heap_by_id[root_ref]
    assert root_obj["fields"]["key"]["value"] == "20"

    right_ref = root_obj["fields"]["right"]["refId"]
    assert right_ref is not None
    right_obj = heap_by_id[right_ref]
    assert right_obj["fields"]["key"]["value"] == "30"

    right_left_ref = right_obj["fields"]["left"]["refId"]
    assert right_left_ref is not None
    assert heap_by_id[right_left_ref]["fields"]["key"]["value"] == "25"


def test_cpp_gdb_real_missing_semicolon_compile_error():
    bad_code = "#include <iostream>\nint main() {\n    int x = 10\n    return x;\n}\n"
    res = client.post(
        "/api/visualizer/trace",
        json={"code": bad_code, "language": "cpp", "stdin": ""},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is False
    assert body["error_type"] == "compile"
    assert body["line"] == 4
    assert "error:" in body["message"]


def test_cpp_gdb_real_1d_dynamic_array_and_delete():
    code = """#include <iostream>
int main() {
    int* a = new int[4]{10, 20, 30, 40};
    int s = a[0] + a[3];
    delete[] a;
    std::cout << s << std::endl;
    return 0;
}
"""
    res = client.post(
        "/api/visualizer/trace",
        json={"code": code, "language": "cpp", "stdin": ""},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    steps = body["trace"]["steps"]

    step_with_array = next(s for s in steps if s["line"] == 4)
    assert len(step_with_array["heap"]) == 1
    arr_obj = step_with_array["heap"][0]
    assert arr_obj["type"] == "int[4]"
    assert arr_obj["fields"]["[0]"]["value"] == "10"
    assert arr_obj["fields"]["[1]"]["value"] == "20"
    assert arr_obj["fields"]["[2]"]["value"] == "30"
    assert arr_obj["fields"]["[3]"]["value"] == "40"
    assert step_with_array["stack"][0]["locals"]["a"]["refId"] == arr_obj["id"]

    step_after_delete = next(s for s in steps if s["line"] == 6)
    assert step_after_delete["heap"] == []
    assert steps[-1]["stdout"].strip() == "50"


def test_cpp_gdb_real_2d_dynamic_array():
    code = """#include <iostream>
int main() {
    int** m = new int*[2];
    m[0] = new int[3]{1, 2, 3};
    m[1] = new int[3]{4, 5, 6};
    std::cout << m[0][1] << " " << m[1][2] << std::endl;
    delete[] m[0];
    delete[] m[1];
    delete[] m;
    return 0;
}
"""
    res = client.post(
        "/api/visualizer/trace",
        json={"code": code, "language": "cpp", "stdin": ""},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    steps = body["trace"]["steps"]

    step_full = next(s for s in steps if s["line"] == 6)
    heap_by_id = {obj["id"]: obj for obj in step_full["heap"]}
    assert len(heap_by_id) == 3

    m_ref = step_full["stack"][0]["locals"]["m"]["refId"]
    assert m_ref is not None
    m_obj = heap_by_id[m_ref]
    assert m_obj["type"] == "int*[2]"

    row0_ref = m_obj["fields"]["[0]"]["refId"]
    row1_ref = m_obj["fields"]["[1]"]["refId"]
    assert row0_ref is not None and row1_ref is not None
    assert heap_by_id[row0_ref]["type"] == "int[3]"
    assert [heap_by_id[row0_ref]["fields"][f"[{i}]"]["value"] for i in range(3)] == ["1", "2", "3"]
    assert heap_by_id[row1_ref]["type"] == "int[3]"
    assert [heap_by_id[row1_ref]["fields"][f"[{i}]"]["value"] for i in range(3)] == ["4", "5", "6"]
    assert steps[-1]["stdout"].strip() == "2 6"
