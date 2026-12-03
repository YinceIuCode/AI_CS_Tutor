from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent
PYTHON_TIMEOUT_SECONDS = 5


def run_python_isolated(
    code: str, stdin: str = "", timeout: float = PYTHON_TIMEOUT_SECONDS
) -> dict[str, Any]:
    runner_script = (
        "import json, sys\n"
        f"sys.path.insert(0, {str(BACKEND_DIR)!r})\n"
        "from opt_runner import run_python\n"
        "payload = json.loads(sys.stdin.read())\n"
        "result = run_python(payload.get('code', ''), payload.get('stdin', ''))\n"
        "sys.stdout.write(json.dumps(result))\n"
    )
    try:
        proc = subprocess.run(
            [sys.executable, "-c", runner_script],
            input=json.dumps({"code": code, "stdin": stdin}),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        return {
            "code": code,
            "error": f"Execution timed out after {int(timeout)}s (possible infinite loop).",
            "trace": [],
        }
    except Exception as exc:
        return {
            "code": code,
            "error": f"Failed to start Python visualizer worker: {exc}",
            "trace": [],
        }

    stdout = proc.stdout.strip()
    if not stdout:
        detail = proc.stderr.strip() or f"Python visualizer exited with code {proc.returncode}"
        return {"code": code, "error": detail[:500], "trace": []}

    try:
        data = json.loads(stdout)
    except json.JSONDecodeError:
        json_line = next(
            (line for line in reversed(stdout.splitlines()) if line.strip().startswith("{")),
            None,
        )
        if not json_line:
            return {
                "code": code,
                "error": f"Invalid Python visualizer output: {stdout[:300]}",
                "trace": [],
            }
        data = json.loads(json_line)

    return data if isinstance(data, dict) else {"code": code, "error": "Invalid trace payload.", "trace": []}


def _normalize_event(raw_event: Any) -> str:
    ev = str(raw_event or "step_line").lower()
    if ev == "call":
        return "call"
    if ev == "return":
        return "return"
    if ev in ("exception", "uncaught_exception"):
        return "exception"
    return "line"


def _unwrap_c_array_struct(entry: Any) -> Any:
    if (
        isinstance(entry, list)
        and len(entry) == 3
        and entry[0] == "C_ARRAY"
        and isinstance(entry[2], list)
        and len(entry[2]) >= 3
        and entry[2][0] == "C_STRUCT"
    ):
        return entry[2]
    return entry


def _extract_heap_type(entry: Any) -> str | None:
    unwrapped = _unwrap_c_array_struct(entry)
    if not isinstance(unwrapped, list) or not unwrapped:
        return None
    tag = unwrapped[0]
    if tag == "C_STRUCT" and len(unwrapped) > 2:
        return str(unwrapped[2])
    if tag in ("INSTANCE", "INSTANCE_PPRINT") and len(unwrapped) > 1:
        return str(unwrapped[1])
    if tag in ("LIST", "TUPLE", "SET", "DICT"):
        return tag.lower()
    if tag in ("C_ARRAY", "C_MULTIDIMENSIONAL_ARRAY"):
        return "array"
    return None


class _OptTraceNormalizer:
    def __init__(self) -> None:
        self._id_map: dict[str, str] = {}
        self._next_num = 1

    def _get_oid(self, raw_key: str) -> str:
        key = str(raw_key)
        if key not in self._id_map:
            if key.isdigit():
                self._id_map[key] = f"o{key}"
            else:
                while f"o{self._next_num}" in self._id_map.values():
                    self._next_num += 1
                self._id_map[key] = f"o{self._next_num}"
                self._next_num += 1
        return self._id_map[key]

    def _is_uninitialized(self, val: Any) -> bool:
        return isinstance(val, str) and val.strip().upper() == "<UNINITIALIZED>"

    def _is_null_addr(self, addr: Any) -> bool:
        if addr is None:
            return True
        s = str(addr).strip().lower()
        return s in ("", "0", "0x0", "0x00", "null", "nullptr", "none")

    def _infer_pointer_type(
        self, raw_type: str, target_addr: str | None, raw_heap: dict[str, Any]
    ) -> str:
        if target_addr and target_addr in raw_heap:
            target_type = _extract_heap_type(raw_heap[target_addr])
            if target_type:
                return f"{target_type}*"
        cleaned = (raw_type or "").strip()
        if cleaned and cleaned.lower() != "pointer":
            return cleaned
        return "ptr"

    def _decode_value(
        self,
        val: Any,
        raw_heap: dict[str, Any],
        extra_heap: dict[str, dict[str, Any]],
    ) -> dict[str, Any]:
        if val is None:
            return {"value": "None", "type": "None"}
        if isinstance(val, bool):
            return {"value": "True" if val else "False", "type": "bool"}
        if isinstance(val, int):
            return {"value": str(val), "type": "int"}
        if isinstance(val, float):
            return {"value": str(val), "type": "float"}
        if isinstance(val, str):
            return {"value": repr(val) if val == "" else val, "type": "str"}

        if isinstance(val, list) and len(val) >= 2:
            tag = val[0]

            if tag == "REF":
                raw_ref = str(val[1])
                oid = self._get_oid(raw_ref)
                target_type = _extract_heap_type(raw_heap.get(raw_ref))
                return {"value": oid, "type": target_type or "ref", "refId": oid}

            if tag == "SPECIAL_FLOAT":
                return {"value": str(val[1]), "type": "float"}

            if tag == "C_DATA":
                type_name = str(val[2]) if len(val) > 2 else ""
                inner_val = val[3] if len(val) > 3 else None
                is_ptr = "pointer" in type_name.lower() or type_name.endswith("*")
                if self._is_uninitialized(inner_val):
                    return {
                        "value": "?",
                        "type": (
                            type_name
                            if type_name and type_name.lower() != "pointer"
                            else ("ptr" if is_ptr else "data")
                        ),
                        **({"refId": None} if is_ptr else {}),
                    }
                if is_ptr:
                    if self._is_null_addr(inner_val):
                        return {"value": "nullptr", "type": "ptr", "refId": None}
                    addr_key = str(inner_val)
                    ptr_type = self._infer_pointer_type(type_name, addr_key, raw_heap)
                    if addr_key in raw_heap or addr_key in extra_heap:
                        oid = self._get_oid(addr_key)
                        return {"value": oid, "type": ptr_type, "refId": oid}
                    return {"value": addr_key, "type": ptr_type, "refId": None}
                return {"value": str(inner_val), "type": type_name or "data"}

            if tag == "C_POINTER":
                target_addr = val[-1]
                if self._is_uninitialized(target_addr):
                    return {"value": "?", "type": "ptr", "refId": None}
                if self._is_null_addr(target_addr):
                    return {"value": "nullptr", "type": "ptr", "refId": None}
                addr_key = str(target_addr)
                ptr_type = self._infer_pointer_type("pointer", addr_key, raw_heap)
                if addr_key in raw_heap or addr_key in extra_heap:
                    oid = self._get_oid(addr_key)
                    return {"value": oid, "type": ptr_type, "refId": oid}
                return {"value": addr_key, "type": ptr_type, "refId": None}

            if tag in ("C_STRUCT", "C_ARRAY", "C_MULTIDIMENSIONAL_ARRAY"):
                unwrapped = _unwrap_c_array_struct(val)
                addr_key = str(unwrapped[1])
                oid = self._get_oid(addr_key)
                if oid not in extra_heap:
                    extra_heap[oid] = self._decode_heap_entry(
                        addr_key, unwrapped, raw_heap, extra_heap
                    )
                obj_type = extra_heap[oid].get("type", "struct")
                return {"value": oid, "type": obj_type, "refId": oid}

        return {"value": str(val)}

    def _decode_heap_entry(
        self,
        raw_key: str,
        entry: Any,
        raw_heap: dict[str, Any],
        extra_heap: dict[str, dict[str, Any]],
    ) -> dict[str, Any]:
        oid = self._get_oid(raw_key)
        unwrapped = _unwrap_c_array_struct(entry)
        fields: dict[str, dict[str, Any]] = {}
        obj_type = "object"

        if isinstance(unwrapped, list) and len(unwrapped) >= 1:
            tag = unwrapped[0]

            if tag in ("LIST", "TUPLE", "SET"):
                obj_type = tag.lower()
                for idx, elem in enumerate(unwrapped[1:]):
                    fields[f"[{idx}]"] = self._decode_value(elem, raw_heap, extra_heap)

            elif tag == "DICT":
                obj_type = "dict"
                for pair in unwrapped[1:]:
                    if isinstance(pair, list) and len(pair) >= 2:
                        k_val = self._decode_value(pair[0], raw_heap, extra_heap)["value"]
                        fields[str(k_val)] = self._decode_value(pair[1], raw_heap, extra_heap)

            elif tag == "INSTANCE":
                obj_type = str(unwrapped[1]) if len(unwrapped) > 1 else "instance"
                for pair in unwrapped[2:]:
                    if isinstance(pair, list) and len(pair) >= 2:
                        fields[str(pair[0])] = self._decode_value(pair[1], raw_heap, extra_heap)

            elif tag == "INSTANCE_PPRINT":
                obj_type = str(unwrapped[1]) if len(unwrapped) > 1 else "instance"
                fields["value"] = {"value": str(unwrapped[2]) if len(unwrapped) > 2 else ""}

            elif tag == "CLASS":
                obj_type = "class"
                fields["name"] = {"value": str(unwrapped[1]) if len(unwrapped) > 1 else "class"}

            elif tag == "FUNCTION":
                obj_type = "function"
                fields["name"] = {"value": str(unwrapped[1]) if len(unwrapped) > 1 else "fn"}

            elif tag == "C_STRUCT":
                obj_type = str(unwrapped[2]) if len(unwrapped) > 2 else "struct"
                for pair in unwrapped[3:]:
                    if isinstance(pair, list) and len(pair) >= 2:
                        fields[str(pair[0])] = self._decode_value(pair[1], raw_heap, extra_heap)

            elif tag in ("C_ARRAY", "C_MULTIDIMENSIONAL_ARRAY"):
                obj_type = "array"
                for idx, elem in enumerate(unwrapped[2:]):
                    fields[f"[{idx}]"] = self._decode_value(elem, raw_heap, extra_heap)

            elif tag == "C_DATA":
                obj_type = str(unwrapped[2]) if len(unwrapped) > 2 else "data"
                fields["value"] = self._decode_value(unwrapped, raw_heap, extra_heap)

            else:
                obj_type = str(tag)
                fields["value"] = {"value": str(unwrapped[1:])}
        else:
            fields["value"] = {"value": str(unwrapped)}

        return {
            "id": oid,
            "type": obj_type,
            "fields": fields,
        }

    def convert(
        self, raw_trace: list[dict[str, Any]], duration_ms: int | None = None
    ) -> tuple[dict[str, Any], dict[str, Any] | None]:
        steps: list[dict[str, Any]] = []
        prev_heap_field_sigs: dict[str, dict[str, str]] = {}
        runtime_error: dict[str, Any] | None = None

        for raw_step in raw_trace:
            if not isinstance(raw_step, dict):
                continue

            raw_event = str(raw_step.get("event") or "step_line")
            event = _normalize_event(raw_event)
            line = int(raw_step.get("line") or 1)
            func_name = str(raw_step.get("func_name") or "<module>")
            stdout = str(raw_step.get("stdout") or "")
            exception_msg = str(raw_step.get("exception_msg") or "")
            stderr = exception_msg if event == "exception" else ""

            if raw_event == "uncaught_exception" and exception_msg:
                runtime_error = {"message": exception_msg, "line": line}

            raw_heap = raw_step.get("heap") if isinstance(raw_step.get("heap"), dict) else {}
            extra_heap: dict[str, dict[str, Any]] = {}

            for hk in raw_heap.keys():
                self._get_oid(str(hk))

            decoded_heap_map: dict[str, dict[str, Any]] = {}
            for hk, hv in raw_heap.items():
                obj = self._decode_heap_entry(str(hk), hv, raw_heap, extra_heap)
                decoded_heap_map[obj["id"]] = obj

            raw_globals = raw_step.get("globals") if isinstance(raw_step.get("globals"), dict) else {}
            ordered_globals = raw_step.get("ordered_globals")
            global_keys = (
                list(ordered_globals)
                if isinstance(ordered_globals, list)
                else list(raw_globals.keys())
            )
            globals_out: dict[str, dict[str, Any]] = {}
            for gname in global_keys:
                if gname in raw_globals:
                    globals_out[str(gname)] = self._decode_value(
                        raw_globals[gname], raw_heap, extra_heap
                    )

            raw_stack = (
                raw_step.get("stack_to_render")
                if isinstance(raw_step.get("stack_to_render"), list)
                else []
            )
            stack_out: list[dict[str, Any]] = []
            for f_idx, frame in enumerate(raw_stack):
                if not isinstance(frame, dict):
                    continue
                encoded_locals = (
                    frame.get("encoded_locals")
                    if isinstance(frame.get("encoded_locals"), dict)
                    else {}
                )
                ordered_vars = frame.get("ordered_varnames")
                var_keys = (
                    list(ordered_vars)
                    if isinstance(ordered_vars, list)
                    else list(encoded_locals.keys())
                )
                for extra_key in encoded_locals.keys():
                    if extra_key not in var_keys:
                        var_keys.append(extra_key)

                locals_out: dict[str, dict[str, Any]] = {}
                for vname in var_keys:
                    if vname in encoded_locals:
                        display_name = "Return value" if vname == "__return__" else str(vname)
                        locals_out[display_name] = self._decode_value(
                            encoded_locals[vname], raw_heap, extra_heap
                        )
                stack_out.append(
                    {
                        "id": str(frame.get("unique_hash") or f"frame-{f_idx}"),
                        "name": str(frame.get("func_name") or func_name),
                        "line": int(frame.get("line") or line),
                        "isActive": bool(frame.get("is_highlighted")),
                        "locals": locals_out,
                    }
                )

            if not stack_out:
                stack_out.append(
                    {
                        "id": "frame-module",
                        "name": func_name,
                        "line": line,
                        "isActive": True,
                        "locals": {},
                    }
                )
            elif not any(f["isActive"] for f in stack_out):
                stack_out[-1]["isActive"] = True

            for oid, obj in extra_heap.items():
                if oid not in decoded_heap_map:
                    decoded_heap_map[oid] = obj

            heap_list: list[dict[str, Any]] = []
            curr_heap_field_sigs: dict[str, dict[str, str]] = {}
            for obj in decoded_heap_map.values():
                if obj["type"] in ("function", "class") and not any(
                    v.get("refId") == obj["id"]
                    for f in stack_out
                    for v in f["locals"].values()
                ):
                    continue

                prev_fields = prev_heap_field_sigs.get(obj["id"])
                is_new_obj = prev_fields is None
                next_fields: dict[str, dict[str, Any]] = {}
                curr_field_sigs: dict[str, str] = {}
                obj_changed = is_new_obj

                for fname, fval in obj["fields"].items():
                    fsig = json.dumps(fval, sort_keys=True)
                    curr_field_sigs[fname] = fsig
                    field_changed = is_new_obj or prev_fields.get(fname) != fsig
                    if field_changed:
                        obj_changed = True
                    next_fields[fname] = (
                        {**fval, "changed": True} if field_changed else fval
                    )

                curr_heap_field_sigs[obj["id"]] = curr_field_sigs
                heap_list.append(
                    {
                        "id": obj["id"],
                        "type": obj["type"],
                        "fields": next_fields,
                        "changed": obj_changed,
                    }
                )

            prev_heap_field_sigs = curr_heap_field_sigs

            steps.append(
                {
                    "stepIndex": len(steps),
                    "line": line,
                    "event": event,
                    "funcName": func_name,
                    "stack": stack_out,
                    "globals": globals_out,
                    "heap": heap_list,
                    "stdout": stdout,
                    "stderr": stderr,
                }
            )

        trace_payload: dict[str, Any] = {
            "steps": steps,
            "totalSteps": len(steps),
        }
        if duration_ms is not None:
            trace_payload["durationMs"] = duration_ms

        return trace_payload, runtime_error


def adapt_opt_trace(
    raw_trace: list[dict[str, Any]], duration_ms: int | None = None
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    return _OptTraceNormalizer().convert(raw_trace, duration_ms=duration_ms)
