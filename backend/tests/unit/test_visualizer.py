import sys
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from modules.authenticate.security import create_access_token
from modules.visualizer import router as visualizer_router
from services.visualizer.adapter import adapt_opt_trace

app = FastAPI()
app.include_router(visualizer_router)
client = TestClient(app)


def _auth_headers() -> dict[str, str]:
    token = create_access_token(
        user_id="vis-user-1",
        email="vis@example.com",
        role="student",
        account_type="registered",
    )
    return {"Authorization": f"Bearer {token}"}


def test_python_visualizer_disabled_returns_422():
    res = client.post(
        "/api/visualizer/trace",
        headers=_auth_headers(),
        json={"code": "print(1)\n", "language": "python", "stdin": ""},
    )
    assert res.status_code == 422


def test_visualizer_requires_authentication():
    res = client.post(
        "/api/visualizer/trace",
        json={"code": "int main() { return 0; }", "language": "cpp", "stdin": ""},
    )
    assert res.status_code == 401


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
            headers=_auth_headers(),
            json={"code": "int main() { int x = ; }", "language": "cpp", "stdin": ""},
        )
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is False
    assert body["error_type"] == "compile"
    assert "expected primary-expression" in body["message"]
    assert body["line"] == 1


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
