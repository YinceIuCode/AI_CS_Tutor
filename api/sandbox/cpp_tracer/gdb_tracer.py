import json
import os
import struct
from collections import deque
import gdb

SOURCE_FILE = "/tmp/main.cpp"
STDOUT_FILE = "/tmp/out.txt"
STDERR_FILE = "/tmp/err.txt"
TRACE_FILE = "/tmp/trace_output.json"
ALLOC_HOOK_SO = "/opt/tracer/liballoc_hook.so"
MAX_STEPS = 400
MAX_HEAP_OBJECTS = 64
MAX_ARRAY_ELEMENTS = 64
MAX_ALLOC_ENTRIES = 4096

FATAL_SIGNALS = {"SIGSEGV", "SIGABRT", "SIGFPE", "SIGBUS", "SIGILL"}


def read_text_file(path):
    if not os.path.exists(path):
        return ""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return ""


def is_user_frame(frame):
    if frame is None:
        return False
    try:
        sal = frame.find_sal()
        if not sal or not sal.symtab:
            return False
        fullname = sal.symtab.fullname() or ""
        filename = sal.symtab.filename or ""
        return fullname == SOURCE_FILE or filename == SOURCE_FILE or filename == "main.cpp"
    except gdb.error:
        return False


def has_user_frame_below(frame):
    cur = frame
    while cur is not None:
        if is_user_frame(cur):
            return True
        try:
            cur = cur.older()
        except gdb.error:
            return False
    return False


def strip_type(t):
    try:
        t = t.strip_typedefs()
        return t.unqualified()
    except gdb.error:
        return t


def clean_type_name(t):
    raw = str(t).strip()
    raw = raw.replace("struct ", "").replace("class ", "")
    raw = raw.replace(" *", "*").replace(" &", "&")
    return raw


def can_read_memory(addr, size=1):
    if addr <= 0:
        return False
    try:
        inferior = gdb.selected_inferior()
        inferior.read_memory(addr, max(1, size))
        return True
    except (gdb.MemoryError, gdb.error, OverflowError):
        return False


def get_heap_ranges(pid):
    ranges = []
    maps_path = f"/proc/{pid}/maps"
    try:
        with open(maps_path, "r", encoding="utf-8") as f:
            for line in f:
                parts = line.split()
                if len(parts) < 6:
                    continue
                perms = parts[1]
                pathname = parts[5]
                if pathname != "[heap]" or "r" not in perms or "w" not in perms:
                    continue
                start_s, end_s = parts[0].split("-")
                start = int(start_s, 16)
                end = int(end_s, 16)
                if start < end:
                    ranges.append((start, end))
    except OSError:
        return None
    return ranges


def is_valid_heap_addr(addr, size, heap_ranges):
    if addr <= 0 or addr % 2 != 0:
        return False
    if heap_ranges is not None:
        in_heap = any(start <= addr and addr + size <= end for start, end in heap_ranges)
        if not in_heap:
            return False
    return can_read_memory(addr, size)


class Tracer:
    def __init__(self):
        self.addr_to_id = {}
        self.next_obj_num = 1
        self.steps = []
        self.prev_heap_map = {}
        self.prev_stack_depth = 0
        self.last_line = 1
        self.last_func = "main"
        self.fatal_signal = None
        self.exited = False
        self.heap_ranges = None
        self.alloc_table = {}
        self.alloc_hook_active = False
        self.frame_max_line = {}
        self.last_top_by_depth = {}

    def read_alloc_table(self):
        try:
            count = int(gdb.parse_and_eval("(int)__offbyone_alloc_count"))
        except gdb.error:
            self.alloc_hook_active = False
            return {}

        self.alloc_hook_active = True
        if count <= 0:
            return {}

        count = min(count, MAX_ALLOC_ENTRIES)
        try:
            base_addr = int(gdb.parse_and_eval("(unsigned long long)&__offbyone_allocs[0]"))
            raw = gdb.selected_inferior().read_memory(base_addr, count * 16).tobytes()
        except (gdb.MemoryError, gdb.error, ValueError):
            return {}

        table = {}
        for ptr, size in struct.iter_unpack("<QQ", raw):
            if ptr != 0 and size > 0:
                table[ptr] = size
        return table

    def lookup_alloc_size(self, addr):
        size = self.alloc_table.get(addr)
        if size is not None:
            return size
        cookie_size = self.alloc_table.get(addr - 8)
        if cookie_size is not None and cookie_size > 8:
            return cookie_size - 8
        return None

    def get_obj_id(self, addr):
        if addr not in self.addr_to_id:
            self.addr_to_id[addr] = f"o{self.next_obj_num}"
            self.next_obj_num += 1
        return self.addr_to_id[addr]

    def on_stop(self, event):
        if isinstance(event, gdb.SignalEvent):
            sig = getattr(event, "stop_signal", None)
            if sig in FATAL_SIGNALS:
                self.fatal_signal = sig

    def on_exit(self, _event):
        self.exited = True

    def encode_value(self, val, bfs_queue):
        try:
            t_raw = val.type
            t = strip_type(t_raw)
            type_name = clean_type_name(t_raw)
        except gdb.error:
            return {"value": "?", "type": "unknown", "refId": None}

        if val.is_optimized_out:
            return {"value": "?", "type": type_name, "refId": None}

        code = t.code

        if code == gdb.TYPE_CODE_REF:
            try:
                target_val = val.referenced_value()
                return self.encode_value(target_val, bfs_queue)
            except (gdb.MemoryError, gdb.error):
                return {"value": "?", "type": type_name, "refId": None}

        if code == gdb.TYPE_CODE_PTR:
            try:
                addr = int(val)
            except (gdb.MemoryError, gdb.error, ValueError):
                return {"value": "?", "type": type_name, "refId": None}

            if addr == 0:
                return {"value": "nullptr", "type": type_name, "refId": None}

            target_type = strip_type(t.target())
            target_size = max(1, target_type.sizeof) if target_type.sizeof else 1

            if is_valid_heap_addr(addr, target_size, self.heap_ranges):
                alloc_bytes = self.lookup_alloc_size(addr)
                if alloc_bytes is not None:
                    count = alloc_bytes // target_size if target_size > 0 else 1
                    if target_type.code in (gdb.TYPE_CODE_STRUCT, gdb.TYPE_CODE_UNION) and count <= 1:
                        obj_id = self.get_obj_id(addr)
                        bfs_queue.append(("struct", addr, val, 1))
                        return {"value": obj_id, "type": type_name, "refId": obj_id}
                    if target_type.code != gdb.TYPE_CODE_VOID and count >= 1:
                        obj_id = self.get_obj_id(addr)
                        bfs_queue.append(("array", addr, val, count))
                        return {"value": obj_id, "type": type_name, "refId": obj_id}
                elif not self.alloc_hook_active and target_type.code in (
                    gdb.TYPE_CODE_STRUCT,
                    gdb.TYPE_CODE_UNION,
                ):
                    obj_id = self.get_obj_id(addr)
                    bfs_queue.append(("struct", addr, val, 1))
                    return {"value": obj_id, "type": type_name, "refId": obj_id}
                else:
                    return {"value": "?", "type": type_name, "refId": None}

            if target_type.code in (gdb.TYPE_CODE_STRUCT, gdb.TYPE_CODE_UNION):
                return {"value": "?", "type": type_name, "refId": None}

            if not can_read_memory(addr, target_size):
                return {"value": "?", "type": type_name, "refId": None}

            if target_type.code == gdb.TYPE_CODE_INT and target_type.sizeof == 1:
                try:
                    s = val.string(length=64)
                    return {"value": json.dumps(s), "type": type_name, "refId": None}
                except (gdb.MemoryError, gdb.error, UnicodeDecodeError):
                    pass

            return {"value": "?", "type": type_name, "refId": None}

        if code == gdb.TYPE_CODE_BOOL:
            try:
                return {"value": "true" if bool(val) else "false", "type": "bool"}
            except (gdb.MemoryError, gdb.error):
                return {"value": "?", "type": "bool"}

        if code == gdb.TYPE_CODE_INT:
            try:
                if t.sizeof == 1 and "char" in type_name:
                    num = int(val)
                    if 32 <= num <= 126:
                        return {"value": f"'{chr(num)}'", "type": type_name}
                    return {"value": str(num), "type": type_name}
                return {"value": str(int(val)), "type": type_name}
            except (gdb.MemoryError, gdb.error, ValueError):
                return {"value": "?", "type": type_name}

        if code == gdb.TYPE_CODE_FLT:
            try:
                return {"value": f"{float(val):.6g}", "type": type_name}
            except (gdb.MemoryError, gdb.error, ValueError):
                return {"value": "?", "type": type_name}

        if code == gdb.TYPE_CODE_ENUM:
            try:
                return {"value": str(val), "type": type_name}
            except (gdb.MemoryError, gdb.error):
                return {"value": "?", "type": type_name}

        if code == gdb.TYPE_CODE_ARRAY:
            try:
                low, high = t.range()
                length = high - low + 1
                items = []
                limit = min(length, 16)
                for i in range(limit):
                    elem = self.encode_value(val[low + i], bfs_queue)
                    items.append(elem["value"])
                suffix = ", ..." if length > limit else ""
                return {"value": "[" + ", ".join(items) + suffix + "]", "type": type_name}
            except (gdb.MemoryError, gdb.error):
                return {"value": "?", "type": type_name}

        if code in (gdb.TYPE_CODE_STRUCT, gdb.TYPE_CODE_UNION):
            if "basic_string" in type_name:
                try:
                    text = str(val)
                    return {"value": text, "type": "std::string"}
                except (gdb.MemoryError, gdb.error):
                    return {"value": "?", "type": "std::string"}
            try:
                parts = []
                for f in t.fields():
                    if f.is_base_class or not hasattr(f, "bitpos") or not f.name:
                        continue
                    try:
                        fv = self.encode_value(val[f], bfs_queue)
                        parts.append(f"{f.name}: {fv['value']}")
                    except (gdb.MemoryError, gdb.error):
                        parts.append(f"{f.name}: ?")
                return {"value": "{" + ", ".join(parts) + "}", "type": type_name}
            except (gdb.MemoryError, gdb.error):
                return {"value": "?", "type": type_name}

        try:
            return {"value": str(val), "type": type_name}
        except (gdb.MemoryError, gdb.error):
            return {"value": "?", "type": type_name}

    def collect_frame_locals(self, frame, max_line_reached, bfs_queue):
        args_syms = []
        var_syms = []
        seen = set()

        try:
            block = frame.block()
        except (gdb.error, RuntimeError):
            block = None

        while block is not None and not block.is_global and not block.is_static:
            for sym in block:
                name = sym.name
                if not name or name in seen:
                    continue
                if name.startswith("__") and name != "__return__":
                    continue
                if sym.is_argument:
                    seen.add(name)
                    args_syms.append(sym)
                elif sym.is_variable:
                    seen.add(name)
                    var_syms.append(sym)
            block = block.superblock

        locals_dict = {}
        for sym in args_syms + var_syms:
            if not sym.is_argument:
                decl_line = int(getattr(sym, "line", 0) or 0)
                if decl_line > 0 and max_line_reached <= decl_line:
                    locals_dict[sym.name] = {
                        "value": "?",
                        "type": clean_type_name(sym.type),
                        "refId": None,
                    }
                    continue
            try:
                val = sym.value(frame)
                locals_dict[sym.name] = self.encode_value(val, bfs_queue)
            except (gdb.MemoryError, gdb.error):
                locals_dict[sym.name] = {
                    "value": "?",
                    "type": clean_type_name(sym.type),
                    "refId": None,
                }
        return locals_dict

    def collect_globals(self, frame, bfs_queue):
        globals_dict = {}
        try:
            block = frame.block()
            while block is not None and not block.is_global:
                block = block.superblock
        except (gdb.error, RuntimeError):
            return globals_dict

        if block is None:
            return globals_dict

        for sym in block:
            if not sym.is_variable or sym.is_function:
                continue
            if not sym.symtab:
                continue
            fname = sym.symtab.fullname() or sym.symtab.filename or ""
            if fname != SOURCE_FILE and fname != "main.cpp":
                continue
            name = sym.name
            if not name or name.startswith("_"):
                continue
            try:
                val = sym.value()
                globals_dict[name] = self.encode_value(val, bfs_queue)
            except (gdb.MemoryError, gdb.error):
                globals_dict[name] = {
                    "value": "?",
                    "type": clean_type_name(sym.type),
                    "refId": None,
                }
        return globals_dict

    def collect_heap(self, bfs_queue):
        heap_map = {}
        visited = set()

        while bfs_queue and len(heap_map) < MAX_HEAP_OBJECTS:
            kind, addr, ptr_val, count = bfs_queue.popleft()
            if addr in visited:
                continue
            visited.add(addr)

            obj_id = self.get_obj_id(addr)
            fields = {}

            if kind == "struct":
                try:
                    target_val = ptr_val.dereference()
                    target_type = strip_type(target_val.type)
                    if target_type.code not in (gdb.TYPE_CODE_STRUCT, gdb.TYPE_CODE_UNION):
                        continue
                    if not can_read_memory(addr, max(1, target_type.sizeof)):
                        continue
                except (gdb.MemoryError, gdb.error):
                    continue

                obj_type = clean_type_name(target_val.type)
                for f in target_type.fields():
                    if f.is_base_class or not hasattr(f, "bitpos") or not f.name:
                        continue
                    try:
                        fval = target_val[f]
                        fields[f.name] = self.encode_value(fval, bfs_queue)
                    except (gdb.MemoryError, gdb.error):
                        fields[f.name] = {
                            "value": "?",
                            "type": clean_type_name(f.type),
                            "refId": None,
                        }
            else:
                try:
                    ptr_type = strip_type(ptr_val.type)
                    elem_type_raw = ptr_type.target()
                    elem_type = strip_type(elem_type_raw)
                    elem_size = max(1, elem_type.sizeof) if elem_type.sizeof else 1
                    elem_type_name = clean_type_name(elem_type_raw)
                    if not can_read_memory(addr, elem_size):
                        continue
                except (gdb.MemoryError, gdb.error):
                    continue

                obj_type = f"{elem_type_name}[{count}]"
                limit = min(count, MAX_ARRAY_ELEMENTS)
                for i in range(limit):
                    try:
                        elem_val = (ptr_val + i).dereference()
                        fields[f"[{i}]"] = self.encode_value(elem_val, bfs_queue)
                    except (gdb.MemoryError, gdb.error):
                        fields[f"[{i}]"] = {
                            "value": "?",
                            "type": elem_type_name,
                            "refId": None,
                        }
                if count > MAX_ARRAY_ELEMENTS:
                    fields["..."] = {
                        "value": f"+{count - MAX_ARRAY_ELEMENTS} more",
                        "type": "info",
                    }

            prev_obj = self.prev_heap_map.get(obj_id)
            obj_changed = prev_obj is None
            for fname, fdata in fields.items():
                if prev_obj is None:
                    fdata["changed"] = True
                else:
                    prev_f = prev_obj["fields"].get(fname)
                    if (
                        prev_f is None
                        or prev_f.get("value") != fdata.get("value")
                        or prev_f.get("refId") != fdata.get("refId")
                    ):
                        fdata["changed"] = True
                        obj_changed = True

            heap_obj = {
                "id": obj_id,
                "type": obj_type,
                "label": obj_type,
                "fields": fields,
            }
            if obj_changed:
                heap_obj["changed"] = True
            heap_map[obj_id] = heap_obj

        sorted_heap = sorted(
            heap_map.values(),
            key=lambda item: int(item["id"][1:]) if item["id"].startswith("o") else 0,
        )
        return sorted_heap, heap_map

    def record_step(self, event_override=None):
        newest = gdb.newest_frame()
        user_frames = []
        cur = newest
        while cur is not None:
            if is_user_frame(cur):
                user_frames.append(cur)
            try:
                cur = cur.older()
            except gdb.error:
                break

        if not user_frames:
            return False

        user_frames.reverse()
        depth = len(user_frames)
        top_frame = user_frames[-1]
        top_sal = top_frame.find_sal()
        top_line = int(top_sal.line or 1)
        top_func = top_frame.name() or "unknown"

        if (
            event_override is None
            and depth < self.prev_stack_depth
            and self.last_top_by_depth.get(depth) == (top_func, top_line)
        ):
            return False

        inf = gdb.selected_inferior()
        self.heap_ranges = get_heap_ranges(inf.pid) if inf and inf.pid else None
        self.alloc_table = self.read_alloc_table()

        active_frame_keys = set()
        bfs_queue = deque()
        stack_payload = []

        for idx, frame in enumerate(user_frames):
            sal = frame.find_sal()
            line_no = int(sal.line or 1)
            func_name = frame.name() or "unknown"
            try:
                frame_id_reg = int(frame.read_register("rbp"))
            except (gdb.error, ValueError):
                frame_id_reg = idx
            frame_key = (func_name, frame_id_reg)
            active_frame_keys.add(frame_key)

            prev_max = self.frame_max_line.get(frame_key, 0)
            cur_max = max(prev_max, line_no)
            self.frame_max_line[frame_key] = cur_max

            locals_dict = self.collect_frame_locals(frame, cur_max, bfs_queue)
            stack_payload.append(
                {
                    "id": f"{func_name}_{idx}",
                    "name": func_name,
                    "line": line_no,
                    "isActive": idx == depth - 1,
                    "locals": locals_dict,
                }
            )

        for stale_key in list(self.frame_max_line.keys()):
            if stale_key not in active_frame_keys:
                del self.frame_max_line[stale_key]

        globals_dict = self.collect_globals(user_frames[0], bfs_queue)
        heap_list, heap_map = self.collect_heap(bfs_queue)

        active = stack_payload[-1]
        if event_override:
            event = event_override
        elif not self.steps:
            event = "call"
        elif depth > self.prev_stack_depth:
            event = "call"
        elif depth < self.prev_stack_depth:
            event = "return"
        else:
            event = "line"

        stdout_text = read_text_file(STDOUT_FILE)
        stderr_text = read_text_file(STDERR_FILE)

        step_obj = {
            "stepIndex": len(self.steps),
            "line": active["line"],
            "event": event,
            "funcName": active["name"],
            "stack": stack_payload,
            "globals": globals_dict,
            "heap": heap_list,
            "stdout": stdout_text,
            "stderr": stderr_text,
        }

        self.steps.append(step_obj)
        self.prev_heap_map = heap_map
        self.prev_stack_depth = depth
        self.last_top_by_depth[depth] = (active["name"], active["line"])
        self.last_line = active["line"]
        self.last_func = active["name"]
        return True

    def run(self):
        gdb.execute("set pagination off", to_string=True)
        gdb.execute("set confirm off", to_string=True)
        gdb.execute("set disable-randomization on", to_string=True)
        gdb.execute("set print elements 32", to_string=True)
        gdb.execute("set print repeats 0", to_string=True)
        gdb.execute("set print null-stop on", to_string=True)
        gdb.execute("set print static-members off", to_string=True)
        gdb.execute(f"set environment LD_PRELOAD {ALLOC_HOOK_SO}", to_string=True)

        gdb.events.stop.connect(self.on_stop)
        gdb.events.exited.connect(self.on_exit)

        gdb.execute("break main", to_string=True)
        try:
            gdb.execute(f"run < /tmp/in.txt > {STDOUT_FILE} 2> {STDERR_FILE}", to_string=True)
        except gdb.error as exc:
            self.write_output(runtime_error=str(exc))
            return

        runtime_error = None
        guard_iterations = 0
        max_guard = MAX_STEPS * 8

        while len(self.steps) < MAX_STEPS and guard_iterations < max_guard:
            guard_iterations += 1
            if self.exited:
                break

            inf = gdb.selected_inferior()
            if not inf or not inf.is_valid() or not inf.threads():
                break

            if self.fatal_signal:
                self.record_step(event_override="exception")
                runtime_error = f"Runtime signal {self.fatal_signal} at line {self.last_line}"
                break

            try:
                frame = gdb.newest_frame()
            except gdb.error:
                break

            if not is_user_frame(frame):
                if not has_user_frame_below(frame):
                    break
                try:
                    gdb.execute("finish", to_string=True)
                except gdb.error:
                    break
                continue

            self.record_step()

            try:
                gdb.execute("step", to_string=True)
            except gdb.error:
                break

        if self.steps:
            final_stdout = read_text_file(STDOUT_FILE)
            final_stderr = read_text_file(STDERR_FILE)
            if final_stdout and len(final_stdout) >= len(self.steps[-1]["stdout"]):
                self.steps[-1]["stdout"] = final_stdout
            if final_stderr and len(final_stderr) >= len(self.steps[-1]["stderr"]):
                self.steps[-1]["stderr"] = final_stderr

        self.write_output(runtime_error=runtime_error)

    def write_output(self, runtime_error=None):
        output = {
            "ok": True,
            "trace": {
                "steps": self.steps,
                "totalSteps": len(self.steps),
            },
        }
        if runtime_error:
            output["runtime_error"] = runtime_error
        with open(TRACE_FILE, "w", encoding="utf-8") as f:
            json.dump(output, f)


Tracer().run()
