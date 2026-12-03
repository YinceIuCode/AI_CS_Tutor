import sys
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from modules.visualizer import router as visualizer_router
from services.visualizer.adapter import adapt_opt_trace

app = FastAPI()
app.include_router(visualizer_router)
client = TestClient(app)


def test_python_valid_code_returns_trace_with_stack_and_heap():
    code = (
        "class Node:\n"
        "    def __init__(self, val):\n"
        "        self.val = val\n"
        "        self.next = None\n"
        "head = Node(10)\n"
        "head.next = Node(20)\n"
        "print(head.val, head.next.val)\n"
    )
    res = client.post(
        "/api/visualizer/trace",
        json={"code": code, "language": "python", "stdin": ""},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    trace = body["trace"]
    assert trace["totalSteps"] == len(trace["steps"])
    assert trace["totalSteps"] >= 4
    last_step = trace["steps"][-1]
    assert "10 20" in last_step["stdout"]
    assert len(last_step["stack"]) >= 1
    assert any(obj["type"] == "Node" for obj in last_step["heap"])


def test_python_syntax_error_returns_compile_error():
    res = client.post(
        "/api/visualizer/trace",
        json={"code": "def broken(:\n    pass\n", "language": "python", "stdin": ""},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is False
    assert body["error_type"] == "compile"
    assert "SyntaxError" in body["message"]
    assert body["line"] == 1


def test_cpp_compile_error_from_gdb_runner_blocks_visualizer():
    mock_cpp_output = {
        "ok": False,
        "error_type": "compile",
        "message": "main.cpp:1:22: error: expected primary-expression before ';' token",
        "line": 1,
    }
    with patch("modules.visualizer.trace.run_cpp_gdb", return_value=mock_cpp_output):
        res = client.post(
            "/api/visualizer/trace",
            json={"code": "int main() { int x = ; }", "language": "cpp", "stdin": ""},
        )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is False
    assert body["error_type"] == "compile"
    assert "expected primary-expression" in body["message"]
    assert body["line"] == 1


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


def test_adapter_unwraps_cpp_c_array_struct_and_preserves_types_and_return_value():
    raw_cpp_trace = [
        {
            "event": "return",
            "line": 12,
            "func_name": "rotateRight",
            "stdout": "",
            "globals": {},
            "ordered_globals": [],
            "stack_to_render": [
                {
                    "func_name": "main",
                    "line": 20,
                    "is_highlighted": False,
                    "unique_hash": "main_1",
                    "ordered_varnames": ["root"],
                    "encoded_locals": {
                        "root": ["C_DATA", "0xFFF000B98", "pointer", "0x5CB8C80"],
                    },
                },
                {
                    "func_name": "rotateRight",
                    "line": 12,
                    "is_highlighted": True,
                    "unique_hash": "rotateRight_2",
                    "ordered_varnames": ["y"],
                    "encoded_locals": {
                        "y": ["C_DATA", "0xFFF000B60", "pointer", "0x5CB8C80"],
                        "__return__": ["C_DATA", "0xFFF000B58", "pointer", "0x5CB8CE0"],
                    },
                },
            ],
            "heap": {
                "0x5CB8C80": [
                    "C_ARRAY",
                    "0x5CB8C80",
                    [
                        "C_STRUCT",
                        "0x5CB8C80",
                        "Node",
                        ["key", ["C_DATA", "0x5CB8C80", "int", 30]],
                        ["height", ["C_DATA", "0x5CB8C84", "int", 2]],
                        ["left", ["C_DATA", "0x5CB8C88", "pointer", "0x5CB8CE0"]],
                        ["right", ["C_DATA", "0x5CB8C90", "pointer", "0x0"]],
                    ],
                ],
                "0x5CB8CE0": [
                    "C_ARRAY",
                    "0x5CB8CE0",
                    [
                        "C_STRUCT",
                        "0x5CB8CE0",
                        "Node",
                        ["key", ["C_DATA", "0x5CB8CE0", "int", 20]],
                        ["height", ["C_DATA", "0x5CB8CE4", "int", 1]],
                        ["left", ["C_DATA", "0x5CB8CE8", "pointer", "0x0"]],
                        ["right", ["C_DATA", "0x5CB8CF0", "pointer", "0x0"]],
                    ],
                ],
            },
        }
    ]

    trace, runtime_error = adapt_opt_trace(raw_cpp_trace, duration_ms=15)
    assert runtime_error is None
    assert trace["totalSteps"] == 1
    assert trace["durationMs"] == 15

    step = trace["steps"][0]
    assert [f["name"] for f in step["stack"]] == ["main", "rotateRight"]
    assert step["stack"][0]["locals"]["root"]["refId"] == "o1"
    assert step["stack"][0]["locals"]["root"]["type"] == "Node*"
    assert step["stack"][1]["locals"]["Return value"]["refId"] == "o2"
    assert step["stack"][1]["locals"]["Return value"]["type"] == "Node*"

    heap_by_id = {obj["id"]: obj for obj in step["heap"]}
    assert set(heap_by_id.keys()) == {"o1", "o2"}
    node1 = heap_by_id["o1"]
    assert node1["type"] == "Node"
    assert node1["fields"]["key"] == {"value": "30", "type": "int", "changed": True}
    assert node1["fields"]["height"] == {"value": "2", "type": "int", "changed": True}
    assert node1["fields"]["left"] == {
        "value": "o2",
        "type": "Node*",
        "refId": "o2",
        "changed": True,
    }
    assert node1["fields"]["right"] == {
        "value": "nullptr",
        "type": "ptr",
        "refId": None,
        "changed": True,
    }


def test_adapter_preserves_constructor_locals_and_distinguishes_uninitialized_from_nullptr():
    raw_trace = [
        {
            "event": "call",
            "line": 4,
            "func_name": "Node::Node(int)",
            "stdout": "",
            "globals": {},
            "ordered_globals": [],
            "stack_to_render": [
                {
                    "func_name": "main",
                    "line": 34,
                    "is_highlighted": False,
                    "unique_hash": "main_1",
                    "ordered_varnames": ["root"],
                    "encoded_locals": {
                        "root": ["C_DATA", "0xFFF000B78", "pointer", "<UNINITIALIZED>"],
                    },
                },
                {
                    "func_name": "Node::Node(int)",
                    "line": 4,
                    "is_highlighted": True,
                    "unique_hash": "node_ctor_2",
                    "ordered_varnames": ["this", "k"],
                    "encoded_locals": {
                        "this": ["C_DATA", "0xFFF000B40", "pointer", "0x5CB8CE0"],
                        "k": ["C_DATA", "0xFFF000B48", "int", 20],
                    },
                },
            ],
            "heap": {
                "0x5CB8CE0": [
                    "C_ARRAY",
                    "0x5CB8CE0",
                    [
                        "C_STRUCT",
                        "0x5CB8CE0",
                        "Node",
                        ["key", ["C_DATA", "0x5CB8CE0", "int", "<UNINITIALIZED>"]],
                        ["height", ["C_DATA", "0x5CB8CE4", "int", "<UNINITIALIZED>"]],
                        ["left", ["C_DATA", "0x5CB8CE8", "pointer", "<UNINITIALIZED>"]],
                        ["right", ["C_DATA", "0x5CB8CF0", "pointer", "<UNINITIALIZED>"]],
                    ],
                ],
            },
        },
        {
            "event": "return",
            "line": 8,
            "func_name": "Node::Node(int)",
            "stdout": "",
            "globals": {},
            "ordered_globals": [],
            "stack_to_render": [
                {
                    "func_name": "main",
                    "line": 34,
                    "is_highlighted": False,
                    "unique_hash": "main_1",
                    "ordered_varnames": ["root"],
                    "encoded_locals": {
                        "root": ["C_DATA", "0xFFF000B78", "pointer", "<UNINITIALIZED>"],
                    },
                },
                {
                    "func_name": "Node::Node(int)",
                    "line": 8,
                    "is_highlighted": True,
                    "unique_hash": "node_ctor_2",
                    "ordered_varnames": ["this", "k"],
                    "encoded_locals": {
                        "this": ["C_DATA", "0xFFF000B40", "pointer", "0x5CB8CE0"],
                        "k": ["C_DATA", "0xFFF000B48", "int", 20],
                    },
                },
            ],
            "heap": {
                "0x5CB8CE0": [
                    "C_ARRAY",
                    "0x5CB8CE0",
                    [
                        "C_STRUCT",
                        "0x5CB8CE0",
                        "Node",
                        ["key", ["C_DATA", "0x5CB8CE0", "int", 20]],
                        ["height", ["C_DATA", "0x5CB8CE4", "int", 1]],
                        ["left", ["C_DATA", "0x5CB8CE8", "pointer", "0x0"]],
                        ["right", ["C_DATA", "0x5CB8CF0", "pointer", "0x0"]],
                    ],
                ],
            },
        },
    ]

    trace, runtime_error = adapt_opt_trace(raw_trace)
    assert runtime_error is None
    assert trace["totalSteps"] == 2

    step0 = trace["steps"][0]
    assert step0["stack"][0]["locals"]["root"]["value"] == "?"
    assert step0["stack"][0]["locals"]["root"]["refId"] is None
    ctor_locals = step0["stack"][1]["locals"]
    assert ctor_locals["this"]["refId"] == "o1"
    assert ctor_locals["k"]["value"] == "20"

    obj0 = step0["heap"][0]
    assert obj0["id"] == "o1"
    assert obj0["type"] == "Node"
    assert obj0["fields"]["key"]["value"] == "?"
    assert obj0["fields"]["height"]["value"] == "?"
    assert obj0["fields"]["left"]["value"] == "?"
    assert obj0["fields"]["left"]["refId"] is None
    assert obj0["fields"]["right"]["value"] == "?"

    step1 = trace["steps"][1]
    obj1 = step1["heap"][0]
    assert obj1["fields"]["key"]["value"] == "20"
    assert obj1["fields"]["key"]["changed"] is True
    assert obj1["fields"]["height"]["value"] == "1"
    assert obj1["fields"]["left"]["value"] == "nullptr"
    assert obj1["fields"]["left"]["refId"] is None
    assert obj1["fields"]["right"]["value"] == "nullptr"
