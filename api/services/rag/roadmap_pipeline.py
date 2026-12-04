import asyncio
import json
import logging
import queue
import random
import re
import threading
from collections.abc import Callable
from typing import Any

from services.ai.llm_client import ModelRoute, acall_llm_json, call_llm_json, parse_llm_json
from services.database import DatabaseService
from services.database.groups import build_group_scoped_id
from services.rag.ingestion import (
    EMBED_BATCH_SIZE,
    embed_batch,
    get_cached_document_text,
)

logger = logging.getLogger(__name__)

COW_SEMANTIC_THRESHOLD = 0.94
GROUNDING_THRESHOLD = 0.35

_PREFETCH_META_LOCK = threading.Lock()
_NODE_GEN_LOCKS: dict[str, threading.Lock] = {}
_QUEUED_PREFETCH_NODES: set[str] = set()
_PREFETCHING_NODES = _QUEUED_PREFETCH_NODES
_ACTIVE_PREFETCH_NODE: str | None = None
_GROUP_GENERATION_EPOCH: dict[str, int] = {}
_PREFETCH_QUEUE: queue.Queue[tuple[str, str, int]] = queue.Queue()
_PREFETCH_WORKER_STARTED = False


def _get_node_lock(node_id: str) -> threading.Lock:
    with _PREFETCH_META_LOCK:
        lock = _NODE_GEN_LOCKS.get(node_id)
        if lock is None:
            lock = threading.Lock()
            _NODE_GEN_LOCKS[node_id] = lock
        return lock


def get_group_generation_epoch(group_id: str) -> int:
    if not group_id:
        return 0
    with _PREFETCH_META_LOCK:
        return _GROUP_GENERATION_EPOCH.get(str(group_id), 0)


def bump_group_generation_epoch(group_id: str) -> int:
    if not group_id:
        return 0
    gid = str(group_id)
    with _PREFETCH_META_LOCK:
        next_epoch = _GROUP_GENERATION_EPOCH.get(gid, 0) + 1
        _GROUP_GENERATION_EPOCH[gid] = next_epoch
        return next_epoch


def is_node_prefetching(node_id: str) -> bool:
    if not node_id:
        return False
    with _PREFETCH_META_LOCK:
        return _ACTIVE_PREFETCH_NODE == node_id


def compute_bfs_prefetch_order(
    nodes: list[dict[str, Any]],
    root_node_id: str,
) -> list[str]:
    if not nodes:
        return []
    all_ids = [str(n["id"]) for n in nodes if n.get("id")]
    children_map: dict[str, list[str]] = {nid: [] for nid in all_ids}
    for n in nodes:
        nid = str(n.get("id") or "")
        if not nid:
            continue
        for prereq in n.get("prerequisites") or []:
            pid = str(prereq)
            if pid in children_map and nid not in children_map[pid]:
                children_map[pid].append(nid)

    visited: set[str] = set()
    bfs_order: list[str] = []
    q: list[str] = []

    if root_node_id in children_map:
        visited.add(root_node_id)
        q.append(root_node_id)

    while q:
        curr = q.pop(0)
        for child in children_map.get(curr) or []:
            if child not in visited:
                visited.add(child)
                bfs_order.append(child)
                q.append(child)

    for nid in all_ids:
        if nid not in visited and nid != root_node_id:
            visited.add(nid)
            bfs_order.append(nid)

    return bfs_order


def _prefetch_worker_loop() -> None:
    global _ACTIVE_PREFETCH_NODE
    while True:
        group_id, node_id, expected_epoch = _PREFETCH_QUEUE.get()
        try:
            if get_group_generation_epoch(group_id) != expected_epoch:
                print(f"[prefetch] skipped (stale epoch) node={node_id}", flush=True)
                continue
            with _PREFETCH_META_LOCK:
                _QUEUED_PREFETCH_NODES.discard(node_id)
                _ACTIVE_PREFETCH_NODE = node_id
            print(f"[prefetch] start group={group_id} node={node_id}", flush=True)
            res = generate_node_tasks(
                group_id,
                node_id,
                force=False,
                expected_epoch=expected_epoch,
            )
            if res.get("skipped"):
                print(f"[prefetch] skipped node={node_id}", flush=True)
            else:
                print(f"[prefetch] done group={group_id} node={node_id}", flush=True)
        except Exception as exc:
            logger.warning("Background prefetch failed for node=%s: %s", node_id, exc)
        finally:
            with _PREFETCH_META_LOCK:
                if _ACTIVE_PREFETCH_NODE == node_id:
                    _ACTIVE_PREFETCH_NODE = None
                _QUEUED_PREFETCH_NODES.discard(node_id)
            _PREFETCH_QUEUE.task_done()


def _ensure_prefetch_worker() -> None:
    global _PREFETCH_WORKER_STARTED
    if not _PREFETCH_WORKER_STARTED:
        _PREFETCH_WORKER_STARTED = True
        threading.Thread(
            target=_prefetch_worker_loop,
            name="node-prefetch-worker",
            daemon=True,
        ).start()


def schedule_node_prefetch(
    group_id: str,
    node_ids: list[str],
    max_nodes: int | None = 2,
) -> list[str]:
    if not group_id or not node_ids:
        return []
    unique_ids = list(dict.fromkeys(str(nid).strip() for nid in node_ids if nid))
    if max_nodes is not None:
        unique_ids = unique_ids[: max(1, int(max_nodes))]

    epoch = get_group_generation_epoch(group_id)
    scheduled: list[str] = []

    for nid in unique_ids:
        with _PREFETCH_META_LOCK:
            if nid == _ACTIVE_PREFETCH_NODE or nid in _QUEUED_PREFETCH_NODES:
                continue
        try:
            existing = DatabaseService.get_tasks_by_node_id(nid)
            existing_types = {str(t.get("task_type") or "").lower() for t in existing}
            if len(existing) >= 2 and {"theory", "quiz"}.issubset(existing_types):
                continue
        except Exception:
            continue

        with _PREFETCH_META_LOCK:
            if nid == _ACTIVE_PREFETCH_NODE or nid in _QUEUED_PREFETCH_NODES:
                continue
            _QUEUED_PREFETCH_NODES.add(nid)
            _ensure_prefetch_worker()
            _PREFETCH_QUEUE.put((group_id, nid, epoch))
            scheduled.append(nid)

    if scheduled:
        print(f"[prefetch] bfs_queue={scheduled}", flush=True)

    return scheduled


def prefetch_unlocked_nodes_for_user(
    user_id: str,
    completed_tasks: dict[str, Any] | None,
) -> None:
    if not user_id or not completed_tasks:
        return

    def _scan_and_schedule() -> None:
        try:
            groups = DatabaseService.list_groups_by_user(user_id) or []
            remaining = 2
            for g in groups:
                if remaining <= 0:
                    break
                gid = str(g.get("id") or "")
                if not gid:
                    continue
                nodes = DatabaseService.get_roadmap_nodes_by_group(gid) or []
                if not nodes:
                    continue
                evaluated = evaluate_roadmap_completion(nodes, completed_tasks)
                candidates = [
                    str(n["id"])
                    for n in evaluated
                    if n.get("status") == "current" and int(n.get("totalTasks") or 0) < 2
                ]
                if candidates:
                    queued = schedule_node_prefetch(gid, candidates[:remaining], max_nodes=remaining)
                    remaining -= len(queued)
        except Exception as exc:
            logger.warning("Prefetch scan after progress update skipped: %s", exc)

    threading.Thread(target=_scan_and_schedule, daemon=True).start()


def _parse_llm_json(raw: str) -> dict[str, Any]:
    return parse_llm_json(raw)


def _call_ollama_json(
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.25,
    timeout: float = 90.0,
    on_progress: Callable[[int], None] | None = None,
    route: ModelRoute = "auto",
) -> dict[str, Any]:
    return call_llm_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        timeout=timeout,
        on_progress=on_progress,
        route=route,
    )


def _natural_sort_key(text: str) -> list[int | str]:
    return [
        int(part) if part.isdigit() else part.lower()
        for part in re.split(r"(\d+)", text or "")
    ]


def _sort_docs_naturally(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(docs, key=lambda d: _natural_sort_key(str(d.get("name") or "")))


def _is_vietnamese_text(text: str) -> bool:
    return bool(
        re.search(
            r"[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]",
            (text or "").lower(),
        )
    )


def _is_algorithm_course(group_name: str, outline_text: str) -> bool:
    haystack = f"{group_name} {outline_text[:1000]}".lower()
    keywords = (
        "dsa",
        "data structure",
        "algorithm",
        "cấu trúc dữ liệu",
        "cau truc du lieu",
        "giải thuật",
        "giai thuat",
        "thuật toán",
        "thuat toan",
    )
    return any(kw in haystack for kw in keywords)


def _default_level_badge(tier: int, vietnamese: bool) -> str:
    if vietnamese:
        if tier <= 1:
            return "Cơ bản"
        if tier == 2:
            return "Nền tảng"
        if tier == 3:
            return "Trung bình"
        return "Nâng cao"
    if tier <= 1:
        return "Foundation"
    if tier == 2:
        return "Core"
    if tier == 3:
        return "Intermediate"
    return "Advanced"


def _extract_doc_preview(
    file_chunks: list[dict[str, Any]],
    cached_text: str,
    budget: int = 500,
) -> str:
    raw = (
        "\n".join(str(c.get("content") or "") for c in file_chunks)
        if file_chunks
        else cached_text
    )
    if not raw:
        return ""
    cleaned_lines: list[str] = []
    for line in raw.splitlines():
        item = re.sub(r"\s+", " ", line).strip()
        if not item or item.isdigit():
            continue
        cleaned_lines.append(item)
        if sum(len(x) + 3 for x in cleaned_lines) >= budget + 80:
            break
    joined = " | ".join(cleaned_lines)
    return joined[:budget].strip()


def _build_outline_text(
    group_name: str,
    all_docs: list[dict[str, Any]],
) -> str:
    sorted_docs = _sort_docs_naturally(all_docs)
    all_hashes = [str(d.get("file_hash") or "") for d in sorted_docs if d.get("file_hash")]
    chunks_by_hash: dict[str, list[dict[str, Any]]] = {}
    if all_hashes:
        chunk_limit = max(30, len(all_hashes) * 4)
        rows = DatabaseService.get_chunks_by_file_hashes(all_hashes, limit=chunk_limit)
        for row in rows:
            fhash = str(row.get("file_hash") or "")
            if not fhash:
                continue
            bucket = chunks_by_hash.setdefault(fhash, [])
            if len(bucket) < 3:
                bucket.append(row)

    lines: list[str] = [
        f"Course: {group_name}",
        f"Total Documents ({len(sorted_docs)}):",
    ]
    per_file_budget = 500 if len(sorted_docs) <= 10 else 380

    for idx, doc in enumerate(sorted_docs, start=1):
        doc_name = str(doc.get("name") or f"Document_{idx}.pdf").strip()
        fhash = str(doc.get("file_hash") or "")
        file_chunks = chunks_by_hash.get(fhash) or []
        cached = (get_cached_document_text(fhash) or "") if fhash and not file_chunks else ""
        preview = _extract_doc_preview(file_chunks, cached, budget=per_file_budget)
        if preview:
            lines.append(f"[DOC_{idx}] {doc_name}: {preview}")
        else:
            lines.append(f"[DOC_{idx}] {doc_name}")

    return "\n".join(lines)[:7600]


def _slugify(text: str, fallback: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")
    return slug[:40] or fallback


def _fallback_skeleton_nodes(
    group_name: str,
    docs: list[dict[str, Any]],
    vietnamese: bool = False,
    is_algo: bool = False,
) -> list[dict[str, Any]]:
    sorted_docs = _sort_docs_naturally(docs)
    topics = [
        re.sub(r"\.pdf$", "", str(d.get("name") or ""), flags=re.IGNORECASE)
        .replace("_", " ")
        .replace("-", " ")
        .strip()
        for d in sorted_docs[:10]
        if d.get("name")
    ]
    if len(topics) < 4:
        defaults = (
            [
                f"Tổng quan {group_name}",
                "Khái niệm nền tảng",
                "Kiến trúc & Thành phần cốt lõi",
                "Thực hành & Ứng dụng",
            ]
            if vietnamese
            else [
                f"{group_name} Foundations",
                "Core Concepts & Models",
                "Intermediate Architecture",
                "Applied Problem Solving",
            ]
        )
        for title in defaults:
            if len(topics) >= 4:
                break
            topics.append(title)

    nodes: list[dict[str, Any]] = []
    total = len(topics)
    for idx, topic in enumerate(topics):
        slug = _slugify(topic, f"module-{idx + 1}")
        if idx == 0:
            tier = 1
        elif idx <= max(1, total // 3):
            tier = 2
        elif idx < max(3, (2 * total) // 3):
            tier = 3
        else:
            tier = 4
        complexity = "O(N)" if is_algo else _default_level_badge(tier, vietnamese)
        nodes.append(
            {
                "slug": slug,
                "short_code": f"{idx + 1:02d}",
                "label": topic[:64],
                "description": (
                    f"Nội dung trọng tâm và bài tập thực hành cho {topic}."
                    if vietnamese
                    else f"Core concepts, invariants, and practice for {topic}."
                ),
                "tier": tier,
                "source_doc_indices": [idx + 1] if idx < len(sorted_docs) else [],
                "target_complexity": complexity,
                "sequence_order": idx + 1,
                "prerequisites": [],
                "retrieval_query": f"{group_name} {topic}",
            }
        )
    return nodes


def _parse_tier(raw_tier: Any, idx: int, total: int) -> int:
    try:
        val = int(raw_tier)
        if 1 <= val <= 4:
            return val
    except (TypeError, ValueError):
        pass
    if idx == 0:
        return 1
    ratio = idx / max(1, total - 1)
    if ratio < 0.45:
        return 2
    if ratio < 0.75:
        return 3
    return 4


def _parse_doc_indices(raw_indices: Any, max_doc_idx: int) -> list[int]:
    if not isinstance(raw_indices, list) or max_doc_idx <= 0:
        return []
    result: list[int] = []
    for item in raw_indices:
        if isinstance(item, str):
            m = re.search(r"\d+", item)
            val = int(m.group(0)) if m else -1
        else:
            try:
                val = int(item)
            except (TypeError, ValueError):
                val = -1
        if 1 <= val <= max_doc_idx and val not in result:
            result.append(val)
    return result


def _is_reachable_ancestor(
    target: str,
    start: str,
    prereq_map: dict[str, list[str]],
) -> bool:
    visited: set[str] = set()
    stack = list(prereq_map.get(start) or [])
    while stack:
        curr = stack.pop()
        if curr == target:
            return True
        if curr in visited:
            continue
        visited.add(curr)
        stack.extend(prereq_map.get(curr) or [])
    return False


def postprocess_tiered_dag(nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not nodes:
        return nodes

    enriched: list[tuple[int, int, dict[str, Any]]] = []
    for orig_idx, node in enumerate(nodes):
        profile = node.get("socratic_profile") if isinstance(node.get("socratic_profile"), dict) else {}
        tier = _parse_tier(node.get("tier", profile.get("tier")), orig_idx, len(nodes))
        enriched.append((tier, orig_idx, node))

    enriched.sort(key=lambda entry: (entry[0], entry[1]))
    ordered_nodes = [entry[2] for entry in enriched]
    tiers = [entry[0] for entry in enriched]

    if tiers:
        tiers[0] = 1
        for i in range(1, len(tiers)):
            if tiers[i] <= 1:
                tiers[i] = 2

    id_to_tier: dict[str, int] = {}
    id_to_pos: dict[str, int] = {}
    for pos, (node, tier) in enumerate(zip(ordered_nodes, tiers)):
        nid = str(node["id"])
        id_to_tier[nid] = tier
        id_to_pos[nid] = pos
        node["sequence_order"] = pos + 1
        node["short_code"] = f"{pos + 1:02d}"
        profile = node.get("socratic_profile") if isinstance(node.get("socratic_profile"), dict) else {}
        profile["tier"] = tier
        node["socratic_profile"] = profile

    root_id = str(ordered_nodes[0]["id"])
    for pos, (node, tier) in enumerate(zip(ordered_nodes, tiers)):
        nid = str(node["id"])
        if pos == 0:
            node["prerequisites"] = []
            continue

        valid: list[str] = []
        for p in node.get("prerequisites") or []:
            pid = str(p)
            if pid in id_to_tier and pid != nid and id_to_tier[pid] < tier and pid not in valid:
                valid.append(pid)

        if valid:
            chosen = max(valid, key=lambda pid: (id_to_tier[pid], id_to_pos[pid]))
            node["prerequisites"] = [chosen]
        else:
            candidates = [
                str(ordered_nodes[i]["id"])
                for i in range(pos)
                if tiers[i] == tier - 1
            ]
            if not candidates:
                candidates = [
                    str(ordered_nodes[i]["id"])
                    for i in range(pos)
                    if tiers[i] < tier
                ]
            node["prerequisites"] = [candidates[-1] if candidates else root_id]

    return ordered_nodes


def _normalize_generated_nodes(
    raw_nodes: Any,
    group_id: str,
    group_name: str,
    docs: list[dict[str, Any]],
    outline_text: str = "",
) -> list[dict[str, Any]]:
    sorted_docs = _sort_docs_naturally(docs)
    vietnamese = _is_vietnamese_text(f"{group_name} {outline_text}")
    is_algo = _is_algorithm_course(group_name, outline_text)
    max_nodes = max(8, min(len(sorted_docs), 10))
    items = (
        raw_nodes
        if isinstance(raw_nodes, list) and len(raw_nodes) >= 3
        else _fallback_skeleton_nodes(group_name, sorted_docs, vietnamese=vietnamese, is_algo=is_algo)
    )
    items = [item for item in items if isinstance(item, dict)][:max_nodes]

    scoped_ids: list[str] = []
    key_to_id: dict[str, str] = {}
    used_ids: set[str] = set()

    for idx, item in enumerate(items):
        label = str(item.get("label") or item.get("title") or f"Module {idx + 1}").strip()
        raw_key = str(item.get("slug") or item.get("id") or _slugify(label, f"module-{idx + 1}")).strip()
        scoped_id = build_group_scoped_id(group_id, raw_key)
        if scoped_id in used_ids:
            scoped_id = f"{scoped_id}-{idx + 1}"
        used_ids.add(scoped_id)
        scoped_ids.append(scoped_id)
        key_to_id[raw_key] = scoped_id
        key_to_id[raw_key.lower()] = scoped_id
        key_to_id[str(idx + 1)] = scoped_id
        key_to_id[f"{idx + 1:02d}"] = scoped_id

    total_nodes = len(items)
    normalized: list[dict[str, Any]] = []
    for idx, item in enumerate(items):
        node_id = scoped_ids[idx]
        label = str(item.get("label") or item.get("title") or f"Module {idx + 1}").strip()
        description = str(item.get("description") or f"Master {label}.").strip()
        tier = _parse_tier(item.get("tier"), idx, total_nodes)

        doc_indices = _parse_doc_indices(item.get("source_doc_indices"), len(sorted_docs))
        source_file_hashes = [
            str(sorted_docs[i - 1].get("file_hash") or "")
            for i in doc_indices
            if sorted_docs[i - 1].get("file_hash")
        ]

        raw_prereqs = item.get("prerequisites") if isinstance(item.get("prerequisites"), list) else []
        mapped_prereqs: list[str] = []
        for p in raw_prereqs:
            p_str = str(p).strip()
            target = key_to_id.get(p_str) or key_to_id.get(p_str.lower())
            if target and target != node_id and target not in mapped_prereqs:
                mapped_prereqs.append(target)

        raw_complexity = str(item.get("target_complexity") or item.get("complexity") or "").strip()
        if not raw_complexity or (not is_algo and re.match(r"^o\s*\(", raw_complexity, flags=re.IGNORECASE)):
            raw_complexity = "O(N)" if is_algo else _default_level_badge(tier, vietnamese)

        retrieval_query = str(
            item.get("retrieval_query") or f"{label} {description}"
        ).strip()
        raw_has_coding = item.get("has_coding", item.get("requires_coding", item.get("include_coding")))
        has_coding = (
            bool(raw_has_coding)
            if isinstance(raw_has_coding, bool)
            else _should_include_coding(label, description, f"{group_name} {outline_text[:600]}")
        )
        expected_task_types = ["theory", "quiz", "coding"] if has_coding else ["theory", "quiz"]

        normalized.append(
            {
                "id": node_id,
                "group_id": group_id,
                "short_code": f"{idx + 1:02d}",
                "label": label[:80],
                "description": description,
                "target_complexity": raw_complexity[:24],
                "sequence_order": idx + 1,
                "prerequisites": mapped_prereqs,
                "socratic_profile": {
                    "conceptArchetype": label,
                    "retrieval_query": retrieval_query,
                    "tier": tier,
                    "source_doc_indices": doc_indices,
                    "source_file_hashes": source_file_hashes,
                    "has_coding": has_coding,
                    "expected_task_types": expected_task_types,
                },
                "grounding_status": "ungrounded",
            }
        )

    return postprocess_tiered_dag(normalized)


def _node_has_generated_content(node: dict[str, Any]) -> bool:
    tasks = node.get("tasks")
    return isinstance(tasks, list) and len(tasks) > 0


def _doc_affects_node_for_update(
    doc: dict[str, Any],
    node: dict[str, Any],
) -> bool:
    doc_status = str(doc.get("status") or "").lower()
    if doc_status not in ("indexed", "cached", "ready"):
        return False
    node_id = str(node.get("id") or "")
    raw_pins = doc.get("pinned_node_ids") if isinstance(doc.get("pinned_node_ids"), list) else []
    pins = [str(p) for p in raw_pins if p]
    if pins:
        return node_id in pins

    doc_created = str(doc.get("created_at") or "").strip()
    if not doc_created:
        return False
    tasks = node.get("tasks") if isinstance(node.get("tasks"), list) else []
    task_times = [str(t.get("created_at") or "").strip() for t in tasks if t.get("created_at")]
    ref_time = max(task_times) if task_times else str(node.get("created_at") or "").strip()
    if not ref_time:
        return False
    return doc_created > ref_time


def compute_update_available_node_ids(
    nodes: list[dict[str, Any]],
    docs: list[dict[str, Any]],
) -> set[str]:
    affected: set[str] = set()
    for node in nodes:
        if not _node_has_generated_content(node):
            continue
        if str(node.get("status") or "").lower() == "locked":
            continue
        if any(_doc_affects_node_for_update(doc, node) for doc in docs):
            affected.add(str(node["id"]))
    return affected


def evaluate_group_grounding(
    group_id: str,
    only_ungrounded: bool = False,
    emit: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, str]:
    nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
    if not nodes:
        return {}

    targets = [
        n for n in nodes
        if not only_ungrounded or str(n.get("grounding_status") or "ungrounded") == "ungrounded"
    ]
    if not targets:
        return {}

    group_docs = _sort_docs_naturally(DatabaseService.get_documents_by_group(group_id) or [])
    indexed_hashes = {
        str(d.get("file_hash") or "")
        for d in group_docs
        if d.get("file_hash")
        and (
            int(d.get("chunks_count") or 0) > 0
            or str(d.get("status") or "").lower() in ("indexed", "cached")
        )
    }

    queries: list[str] = []
    for n in targets:
        profile = n.get("socratic_profile") if isinstance(n.get("socratic_profile"), dict) else {}
        query = str(
            profile.get("retrieval_query")
            or f"{n.get('label', '')} {n.get('description', '')}"
        ).strip()
        queries.append(query or str(n.get("label") or n.get("id")))

    vectors: list[list[float]] = []
    for start in range(0, len(queries), EMBED_BATCH_SIZE):
        batch_queries = queries[start : start + EMBED_BATCH_SIZE]
        vectors.extend(embed_batch(batch_queries))

    status_updates: dict[str, str] = {}
    total_targets = len(targets)
    for idx, (node, vec) in enumerate(zip(targets, vectors), start=1):
        node_id = str(node["id"])
        node_label = str(node.get("label") or node_id)
        profile = node.get("socratic_profile") if isinstance(node.get("socratic_profile"), dict) else {}
        mapped_hashes: set[str] = {
            str(h) for h in (profile.get("source_file_hashes") or []) if h
        }
        for doc_idx in _parse_doc_indices(profile.get("source_doc_indices"), len(group_docs)):
            fhash = str(group_docs[doc_idx - 1].get("file_hash") or "")
            if fhash:
                mapped_hashes.add(fhash)
        has_mapped_indexed_doc = bool(mapped_hashes & indexed_hashes)

        if emit:
            emit(
                {
                    "stage": "grounding",
                    "current": idx,
                    "total": total_targets,
                    "node_label": node_label,
                    "message": f"Grounding {idx}/{total_targets} nodes against RAG chunks...",
                }
            )
        try:
            matches = DatabaseService.match_group_chunks(
                group_id=group_id,
                query_embedding=vec,
                threshold=GROUNDING_THRESHOLD,
                match_count=3,
                node_id=node_id,
            )
            top_score = max(
                (float(m.get("similarity") or 0.0) for m in matches),
                default=0.0,
            )
            has_existing_tasks = _node_has_generated_content(node)
            has_affecting_doc = any(_doc_affects_node_for_update(d, node) for d in group_docs)
            if matches or has_mapped_indexed_doc:
                resolved_status = (
                    "update_available"
                    if (only_ungrounded and has_existing_tasks and has_affecting_doc)
                    else "grounded"
                )
                status_updates[node_id] = resolved_status
            else:
                resolved_status = "ungrounded"
                if not only_ungrounded:
                    status_updates[node_id] = resolved_status
            print(
                f"[grounding] node={node_id} top_score={top_score:.3f} matched={len(matches)} mapped_doc={has_mapped_indexed_doc} -> {resolved_status}",
                flush=True,
            )
        except Exception:
            logger.exception("Grounding RPC failed for group=%s node=%s", group_id, node_id)
            resolved_status = "grounded" if has_mapped_indexed_doc else "ungrounded"
            if has_mapped_indexed_doc or not only_ungrounded:
                status_updates[node_id] = resolved_status
            print(
                f"[grounding] node={node_id} top_score=0.000 matched=0 mapped_doc={has_mapped_indexed_doc} -> {resolved_status}",
                flush=True,
            )

    if status_updates:
        DatabaseService.bulk_update_nodes_grounding(group_id, status_updates)

    return status_updates


def refresh_ungrounded_nodes_for_group(group_id: str) -> None:
    try:
        evaluate_group_grounding(group_id, only_ungrounded=True)
    except Exception:
        logger.exception("Auto-refresh grounding failed for group=%s", group_id)


def generate_group_skeleton(
    group_id: str,
    user_id: str,
    emit: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    def _emit(event: dict[str, Any]) -> None:
        if emit:
            emit(event)

    group = DatabaseService.get_group_by_id(group_id)
    if not group or str(group.get("user_id")) != str(user_id):
        raise ValueError("Course group not found or access denied.")

    bump_group_generation_epoch(group_id)
    try:
        DatabaseService.clear_user_progress_for_group(user_id, group_id)
    except Exception:
        logger.warning("Failed to clear previous progress for group=%s", group_id)

    all_docs = DatabaseService.get_documents_by_group(group_id)
    if not all_docs:
        raise ValueError("Please upload at least one Syllabus or Lecture PDF before generating.")

    _emit(
        {
            "stage": "analyzing",
            "message": f"Scanning {len(all_docs)} course document{'s' if len(all_docs) != 1 else ''}...",
        }
    )

    all_docs = _sort_docs_naturally(all_docs)
    syllabus_docs = [d for d in all_docs if str(d.get("role") or "").lower() == "syllabus"]
    primary_syllabus_hash = (
        str(syllabus_docs[0].get("file_hash") or "") if syllabus_docs else None
    ) or None

    _emit(
        {
            "stage": "cow_check",
            "message": "Checking reusable syllabus (Copy-on-Write)...",
        }
    )

    if primary_syllabus_hash:
        reusable = DatabaseService.find_reusable_group_by_hash(
            primary_syllabus_hash,
            exclude_group_id=group_id,
        )
        if reusable and reusable.get("id"):
            DatabaseService.clone_roadmap_to_group(str(reusable["id"]), group_id)
            DatabaseService.update_group_syllabus_metadata(
                group_id,
                source_syllabus_hash=primary_syllabus_hash,
            )
            try:
                evaluate_group_grounding(group_id, only_ungrounded=False, emit=emit)
            except Exception:
                logger.warning("Grounding check skipped after exact-hash CoW for group=%s", group_id)
            final_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
            return {
                "courseTitle": group.get("name") or "Course Roadmap",
                "nodes": final_nodes,
                "reused": True,
                "reuse_mode": "exact_hash",
            }

    outline_text = _build_outline_text(
        str(group.get("name") or "Course"),
        all_docs,
    )

    outline_embedding: list[float] | None = None
    try:
        outline_embedding = embed_batch([outline_text[:2500]])[0]
        semantic_matches = DatabaseService.match_reusable_syllabus_group(
            outline_embedding,
            threshold=COW_SEMANTIC_THRESHOLD,
        )
        for match in semantic_matches:
            candidate_gid = str(match.get("group_id") or match.get("id") or "")
            if not candidate_gid or candidate_gid == str(group_id):
                continue
            existing_nodes = DatabaseService.get_roadmap_nodes_by_group(candidate_gid)
            if existing_nodes:
                DatabaseService.clone_roadmap_to_group(candidate_gid, group_id)
                DatabaseService.update_group_syllabus_metadata(
                    group_id,
                    source_syllabus_hash=primary_syllabus_hash,
                    outline_embedding=outline_embedding,
                )
                try:
                    evaluate_group_grounding(group_id, only_ungrounded=False, emit=emit)
                except Exception:
                    logger.warning("Grounding check skipped after semantic CoW for group=%s", group_id)
                final_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
                return {
                    "courseTitle": group.get("name") or "Course Roadmap",
                    "nodes": final_nodes,
                    "reused": True,
                    "reuse_mode": "semantic_cow",
                }
    except Exception:
        logger.warning("Semantic CoW lookup skipped for group=%s", group_id)

    _emit(
        {
            "stage": "generating",
            "chars": 0,
            "message": "Synthesizing Skill Tree on GPU...",
        }
    )

    target_min = max(5, min(len(all_docs), 6))
    target_max = max(8, min(len(all_docs), 10))
    system_prompt = (
        "You are a Computer Science curriculum architect building a clean, crossing-free Skill Tree (Strict Tree).\n"
        "HARD RULES:\n"
        "1. FULL COVERAGE & SPECIFIC LABELS: Every [DOC_i] in the numbered list MUST be mapped into at least one "
        "node's 'source_doc_indices'. Use concrete topic labels from the actual slides (e.g. 'Biểu diễn Số nguyên & "
        "Số chấm động', 'Mạch số', 'Kiến trúc LEGv8'). NEVER create generic duplicate nodes (e.g. both 'Kiến trúc "
        "Máy tính' and 'Kiến trúc CPU').\n"
        "2. STRICT TREE STRUCTURE (NO CONVERGING MULTI-PARENT EDGES):\n"
        "   - Root node '01' (tier 1) MUST have prerequisites=[].\n"
        "   - EVERY other node (tier 2..4) MUST have EXACTLY 1 slug in 'prerequisites' (its single most direct, "
        "most important parent from a strictly lower tier: prereq.tier < node.tier).\n"
        "   - Encourage natural branching (a parent node branching into 2-3 child nodes, depth 3-4 tiers) rather "
        "than a straight linear chain.\n"
        "3. PEDAGOGICAL TIER ORDER (tier 1..4):\n"
        "   - tier 1 ('Cơ bản' / 'Foundation'): Course overview / foundational hardware (prerequisites=[]).\n"
        "   - tier 2 ('Cơ bản' or 'Nền tảng' / 'Core'): Parallel foundational branches under Root.\n"
        "   - tier 3 ('Trung bình' / 'Intermediate'): Core architecture / intermediate modules branching from tier 2.\n"
        "   - tier 4 ('Nâng cao' / 'Advanced'): Specialized tracks or capstone topics branching from tier 3.\n"
        "4. LANGUAGE, COMPLEXITY & RAG QUERY: Match the document language (Vietnamese for Vietnamese slides, "
        "preserving terms like LEGv8, x86, CPU, ALU, IEEE 754, Floating-Point). Write 'retrieval_query' using "
        "exact slide keywords for RAG grounding (e.g. 'số nguyên bù 2 biểu diễn nhị phân số chấm động IEEE 754'). "
        "Use Big-O in 'target_complexity' ONLY for DSA/Algorithms courses; for all other CS courses use "
        "'Cơ bản', 'Nền tảng', 'Trung bình', 'Nâng cao' (or English equivalents).\n"
        "Return ONLY a valid JSON object with key 'nodes': an array of objects with keys: "
        "'slug' (lowercase ASCII kebab-case), 'short_code' ('01'..'10'), 'label', 'description', "
        "'tier' (int 1..4), 'source_doc_indices' (array of 1-based ints matching [DOC_i]), "
        "'target_complexity', 'sequence_order' (1-based int), 'prerequisites' (empty for root, EXACTLY 1 lower-tier slug for all other nodes), "
        "'retrieval_query' (exact slide keywords)."
    )
    user_prompt = (
        f"Course Name: {group.get('name', 'Course')}\n"
        f"Target Module Count: {target_min} to {target_max} (every [DOC_1]..[DOC_{len(all_docs)}] must be covered)\n\n"
        f"Numbered Course Documents & Headings:\n{outline_text}\n\n"
        "Return ONLY valid JSON with key 'nodes'."
    )

    raw_nodes: Any = None
    try:
        llm_data = _call_ollama_json(
            system_prompt,
            user_prompt,
            temperature=0.2,
            route="strong",
            on_progress=(
                (lambda count: _emit({"stage": "generating", "chars": count, "message": "Synthesizing Skill Tree on GPU..."}))
                if emit
                else None
            ),
        )
        raw_nodes = llm_data.get("nodes") or llm_data.get("modules")
    except Exception:
        logger.exception("LLM skeleton generation failed for group=%s, using fallback", group_id)

    normalized_nodes = _normalize_generated_nodes(
        raw_nodes,
        group_id=group_id,
        group_name=str(group.get("name") or "Course"),
        docs=all_docs,
        outline_text=outline_text,
    )

    bump_group_generation_epoch(group_id)

    DatabaseService.delete_roadmap_nodes_by_group(group_id)
    DatabaseService.create_roadmap_nodes(normalized_nodes)
    DatabaseService.update_group_syllabus_metadata(
        group_id,
        source_syllabus_hash=primary_syllabus_hash,
        outline_embedding=outline_embedding,
    )

    try:
        evaluate_group_grounding(group_id, only_ungrounded=False, emit=emit)
    except Exception:
        logger.warning("Post-generation grounding check failed for group=%s", group_id)

    final_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
    if final_nodes:
        root_node = next(
            (n for n in final_nodes if not (n.get("prerequisites") or [])),
            final_nodes[0],
        )
        root_id = str(root_node["id"]) if root_node and root_node.get("id") else ""
        if root_id:
            _emit(
                {
                    "stage": "preparing_first_node",
                    "node_id": root_id,
                    "message": "Preparing Lesson 01 (Theory & Quiz)...",
                    "chars": 0,
                }
            )

            def _forward_first_node_event(sub_evt: dict[str, Any]) -> None:
                sub_stage = sub_evt.get("stage")
                if sub_stage == "generating":
                    _emit(
                        {
                            "stage": "preparing_first_node",
                            "node_id": root_id,
                            "message": "Preparing Lesson 01 (Theory & Quiz)...",
                            "chars": int(sub_evt.get("chars") or 0),
                        }
                    )
                elif sub_stage == "saving":
                    _emit(
                        {
                            "stage": "preparing_first_node",
                            "node_id": root_id,
                            "message": "Saving Lesson 01 to workspace...",
                        }
                    )

            try:
                generate_node_tasks(
                    group_id,
                    root_id,
                    force=False,
                    emit=_forward_first_node_event if emit else None,
                )
            except Exception as exc:
                logger.warning("Inline Lesson 01 generation skipped for node=%s: %s", root_id, exc)

            final_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
            bfs_order = compute_bfs_prefetch_order(final_nodes, root_id)
            if bfs_order:
                schedule_node_prefetch(group_id, bfs_order, max_nodes=None)

    return {
        "courseTitle": group.get("name") or "Course Roadmap",
        "nodes": final_nodes,
        "reused": False,
        "reuse_mode": "generated",
    }


def _shuffle_quiz_questions(quiz_content: dict[str, Any]) -> dict[str, Any]:
    questions = quiz_content.get("questions")
    if not isinstance(questions, list):
        quiz_content["questions"] = []
        return quiz_content
    labels = ["A", "B", "C", "D"]
    cleaned_questions: list[dict[str, Any]] = []
    for idx, q in enumerate(questions):
        if not isinstance(q, dict):
            continue
        raw_options = (
            q.get("options")
            if isinstance(q.get("options"), list)
            else q.get("choices")
            if isinstance(q.get("choices"), list)
            else []
        )
        normalized_opts: list[dict[str, Any]] = []
        for o_idx, opt in enumerate(raw_options):
            if isinstance(opt, dict):
                text = str(opt.get("text") or opt.get("label") or "").strip()
                if not text:
                    continue
                normalized_opts.append(
                    {
                        "text": text,
                        "isCorrect": bool(opt.get("isCorrect") or opt.get("is_correct")),
                    }
                )
            elif isinstance(opt, str) and opt.strip():
                normalized_opts.append({"text": opt.strip(), "isCorrect": o_idx == 0})

        if len(normalized_opts) < 2:
            continue

        shuffled = list(normalized_opts)
        random.shuffle(shuffled)
        correct_id = None
        relabelled: list[dict[str, Any]] = []
        for o_idx, opt in enumerate(shuffled[:4]):
            new_id = labels[o_idx]
            is_correct = bool(opt.get("isCorrect"))
            if is_correct and correct_id is None:
                correct_id = new_id
            relabelled.append(
                {
                    "id": new_id,
                    "text": opt["text"],
                    "isCorrect": is_correct,
                }
            )
        cleaned_questions.append(
            {
                "id": str(q.get("id") or f"q-{idx + 1}"),
                "question": str(q.get("question") or q.get("prompt") or "").strip(),
                "options": relabelled,
                "correctOption": correct_id or "A",
                "explanation": str(q.get("explanation") or "").strip(),
            }
        )

    quiz_content["questions"] = cleaned_questions
    if cleaned_questions:
        quiz_content["question"] = cleaned_questions[0]["question"]
        quiz_content["options"] = cleaned_questions[0]["options"]
        quiz_content["explanation"] = cleaned_questions[0]["explanation"]
    return quiz_content


def _should_include_coding(label: str, description: str, rag_context: str) -> bool:
    text = f"{label} {description} {rag_context[:600]}".lower()
    coding_signals = (
        "thuật toán",
        "giải thuật",
        "cấu trúc dữ liệu",
        "algorithm",
        "data structure",
        "c++",
        "python",
        "oop",
        "lập trình",
        "programming",
        "coding",
        "linked list",
        "stack",
        "queue",
        "sorting",
        "binary search",
        "graph",
        "tree",
        "recursion",
        "đệ quy",
        "con trỏ",
        "pointer",
        "bitwise",
        "xử lý bit",
    )
    theory_only_signals = (
        "phần cứng",
        "mạch số",
        "cổng logic",
        "logic gate",
        "digital logic",
        "datapath",
        "bộ xử lý",
        "kiến trúc máy tính",
        "tổng quan",
        "giới thiệu",
        "hardware",
        "computer architecture",
        "quản trị mạng",
        "mô hình osi",
        "khái niệm hệ điều hành",
    )
    if any(kw in text for kw in coding_signals):
        return True
    if any(kw in text for kw in theory_only_signals):
        return False
    return False


def resolve_node_expected_task_types(
    node: dict[str, Any],
    rag_context: str = "",
    existing_tasks: list[dict[str, Any]] | None = None,
) -> tuple[bool, list[str]]:
    if existing_tasks and any(
        str(t.get("task_type") or t.get("type") or "").lower() == "coding"
        for t in existing_tasks
    ):
        return True, ["theory", "quiz", "coding"]

    profile = node.get("socratic_profile") if isinstance(node.get("socratic_profile"), dict) else {}
    for container in (node, profile):
        for flag_key in ("has_coding", "requires_coding", "include_coding", "hasCoding"):
            val = container.get(flag_key)
            if isinstance(val, bool):
                return val, (["theory", "quiz", "coding"] if val else ["theory", "quiz"])
        raw_types = container.get("expected_task_types") or container.get("expectedTaskTypes")
        if isinstance(raw_types, list) and raw_types:
            cleaned = [str(t).lower() for t in raw_types if str(t).lower() in ("theory", "quiz", "coding")]
            if cleaned:
                return ("coding" in cleaned), cleaned

    label = str(node.get("label") or node.get("id") or "")
    description = str(node.get("description") or "")
    has_coding = _should_include_coding(label, description, rag_context)
    return has_coding, (["theory", "quiz", "coding"] if has_coding else ["theory", "quiz"])


def evaluate_roadmap_completion(
    nodes: list[dict[str, Any]],
    completed_tasks: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    done_map = {str(k): bool(v) for k, v in (completed_tasks or {}).items() if v}
    completed_node_ids: set[str] = set()
    unlocked_node_ids: set[str] = set()

    changed = True
    iterations = 0
    max_iterations = max(10, len(nodes) * 2)

    while changed and iterations < max_iterations:
        changed = False
        iterations += 1
        for node in nodes:
            nid = str(node.get("id") or "")
            if not nid or nid in completed_node_ids:
                continue
            prereqs = [str(p) for p in (node.get("prerequisites") or []) if p]
            if not prereqs or all(p in completed_node_ids for p in prereqs):
                if nid not in unlocked_node_ids:
                    unlocked_node_ids.add(nid)
                    changed = True
                node_tasks = node.get("tasks") if isinstance(node.get("tasks"), list) else []
                total_tasks = len(node_tasks)
                done_count = sum(1 for t in node_tasks if done_map.get(str(t.get("id") or "")))
                if total_tasks > 0 and done_count >= total_tasks:
                    completed_node_ids.add(nid)
                    changed = True

    evaluated: list[dict[str, Any]] = []
    for node in nodes:
        nid = str(node.get("id") or "")
        node_tasks = node.get("tasks") if isinstance(node.get("tasks"), list) else []
        total_tasks = len(node_tasks)
        done_count = sum(1 for t in node_tasks if done_map.get(str(t.get("id") or "")))

        if nid not in unlocked_node_ids:
            node_status = "locked"
            done_count = 0
            progress = 0
        elif total_tasks > 0 and done_count >= total_tasks:
            node_status = "completed"
            done_count = total_tasks
            progress = 100
        else:
            node_status = "current"
            progress = round((done_count / total_tasks) * 100) if total_tasks > 0 else 0

        evaluated.append(
            {
                **node,
                "status": node_status,
                "completedTasks": done_count,
                "totalTasks": total_tasks,
                "progress": progress,
            }
        )
    return evaluated


def generate_node_tasks(
    group_id: str,
    node_id: str,
    force: bool = False,
    emit: Callable[[dict[str, Any]], None] | None = None,
    expected_epoch: int | None = None,
) -> dict[str, Any]:
    with _get_node_lock(node_id):
        return _generate_node_tasks_locked(
            group_id=group_id,
            node_id=node_id,
            force=force,
            emit=emit,
            expected_epoch=expected_epoch,
        )


def _generate_node_tasks_locked(
    group_id: str,
    node_id: str,
    force: bool = False,
    emit: Callable[[dict[str, Any]], None] | None = None,
    expected_epoch: int | None = None,
) -> dict[str, Any]:
    def _emit(event: dict[str, Any]) -> None:
        if emit:
            emit(event)

    if expected_epoch is not None and get_group_generation_epoch(group_id) != expected_epoch:
        return {"nodeId": node_id, "source": "cancelled", "skipped": True, "tasks": []}

    node = DatabaseService.get_roadmap_node_by_id(node_id)
    if not node or str(node.get("group_id")) != str(group_id):
        if expected_epoch is not None:
            return {"nodeId": node_id, "source": "cancelled", "skipped": True, "tasks": []}
        raise ValueError("Roadmap node not found in this course group.")

    existing = DatabaseService.get_tasks_by_node_id(node_id)
    existing_by_type = {
        str(t.get("task_type") or "").lower(): t for t in existing if t.get("task_type")
    }
    existing_types = set(existing_by_type.keys())
    initial_has_coding, initial_expected_types = resolve_node_expected_task_types(
        node, existing_tasks=existing
    )
    if not force and set(initial_expected_types).issubset(existing_types):
        return {
            "nodeId": node_id,
            "source": "database",
            "cached": True,
            "groundingStatus": node.get("grounding_status") or "ungrounded",
            "hasCoding": initial_has_coding,
            "expectedTaskTypes": initial_expected_types,
            "tasks": existing,
        }

    _emit(
        {
            "stage": "retrieving",
            "message": "Searching relevant slide chunks (RAG)...",
        }
    )

    docs = DatabaseService.get_documents_by_group(group_id)
    hash_to_name = {
        str(d.get("file_hash")): str(d.get("name") or "Lecture.pdf")
        for d in docs
        if d.get("file_hash")
    }

    profile = node.get("socratic_profile") if isinstance(node.get("socratic_profile"), dict) else {}
    query = str(
        profile.get("retrieval_query")
        or f"{node.get('label', '')} {node.get('description', '')}"
    ).strip()

    matched_chunks: list[dict[str, Any]] = []
    try:
        query_vec = embed_batch([query])[0]
        matched_chunks = DatabaseService.match_group_chunks(
            group_id=group_id,
            query_embedding=query_vec,
            threshold=GROUNDING_THRESHOLD,
            match_count=8,
            node_id=node_id,
        )
    except Exception:
        logger.warning("RAG retrieval failed for node=%s, continuing ungrounded", node_id)

    matched_slides = len(
        {str(c.get("file_hash") or "") for c in matched_chunks if c.get("file_hash")}
    )
    _emit(
        {
            "stage": "retrieving",
            "message": "Searching relevant slide chunks (RAG)...",
            "detail": (
                f"Matched {len(matched_chunks)} chunks from {matched_slides} slide{'s' if matched_slides != 1 else ''}"
                if matched_chunks
                else "No matching slides found — using CS fundamentals"
            ),
            "chunks": len(matched_chunks),
            "slides": matched_slides,
        }
    )

    is_grounded = len(matched_chunks) > 0
    grounding_status = "grounded" if is_grounded else "ungrounded"

    context_blocks: list[str] = []
    citations: list[str] = []
    for chunk in matched_chunks[:8]:
        fname = hash_to_name.get(str(chunk.get("file_hash") or ""), "Lecture.pdf")
        page = chunk.get("page_number") or 1
        cite = f"[{fname} - Trang {page}]"
        if cite not in citations:
            citations.append(cite)
        context_blocks.append(f"{cite}\n{str(chunk.get('content') or '')}")

    rag_context = (
        "\n\n".join(context_blocks)[:3200]
        if context_blocks
        else "UNGROUNDED: No matching lecture slides found. Use standard CS knowledge and clearly note Ungrounded."
    )

    label = str(node.get("label") or node_id)
    description = str(node.get("description") or "")
    include_coding, expected_task_types = resolve_node_expected_task_types(
        node, rag_context=rag_context, existing_tasks=existing
    )

    if not force and set(expected_task_types).issubset(existing_types):
        return {
            "nodeId": node_id,
            "source": "database",
            "cached": True,
            "groundingStatus": node.get("grounding_status") or grounding_status,
            "hasCoding": include_coding,
            "expectedTaskTypes": expected_task_types,
            "tasks": existing,
        }

    _emit(
        {
            "stage": "generating",
            "message": "Synthesizing lesson content...",
            "chars": 0,
        }
    )

    def _is_stale() -> bool:
        if expected_epoch is None:
            return False
        return (
            get_group_generation_epoch(group_id) != expected_epoch
            or not DatabaseService.get_roadmap_node_by_id(node_id)
        )

    async def _run_progressive() -> list[dict[str, Any]]:
        saved_tasks: list[dict[str, Any]] = []

        async def _branch_theory_and_quiz() -> None:
            theory_md = ""
            if force or "theory" not in existing_types:
                theory_sys = (
                    "You are an expert Computer Science tutor writing a clear, concise Theory lesson.\n"
                    "Return ONLY valid JSON with keys:\n"
                    "- 'title': string\n"
                    "- 'markdownContent': string (structured Markdown, include citations like [File - Trang X] when provided)\n"
                    "- 'keyTakeaways': list of 3-5 concise strings\n"
                    "- 'slideReference': string\n"
                    "When writing LaTeX math inside JSON strings, ALWAYS escape backslashes as '\\\\' (e.g. '\\\\frac', '\\\\nabla')."
                )
                theory_user = (
                    f"Module: {label}\nDescription: {description}\n"
                    f"Grounding Status: {grounding_status}\n\n"
                    f"Reference Context:\n{rag_context}\n\n"
                    "Return ONLY the valid JSON object for the Theory lesson."
                )
                theory_raw = await acall_llm_json(
                    theory_sys,
                    theory_user,
                    temperature=0.25,
                    route="fast",
                    on_progress=(
                        (
                            lambda count: _emit(
                                {
                                    "stage": "generating",
                                    "message": "Synthesizing Theory...",
                                    "chars": count,
                                }
                            )
                        )
                        if emit
                        else None
                    ),
                )
                if _is_stale():
                    return
                theory_md = str(
                    theory_raw.get("markdownContent") or f"## {label}\n\n{description}"
                )
                if not is_grounded and "ungrounded" not in theory_md.lower():
                    theory_md = (
                        "> **Note (Ungrounded):** Generated from standard CS fundamentals because no matching slide was found.\n\n"
                        f"{theory_md}"
                    )
                theory_content = {
                    "markdownContent": theory_md,
                    "keyTakeaways": (
                        theory_raw.get("keyTakeaways")
                        if isinstance(theory_raw.get("keyTakeaways"), list)
                        else []
                    ),
                    "slideReference": theory_raw.get("slideReference")
                    or (", ".join(citations[:3]) if citations else "Ungrounded"),
                    "groundingStatus": grounding_status,
                }
                theory_task = {
                    "id": f"{node_id}-task-1",
                    "node_id": node_id,
                    "task_type": "theory",
                    "title": str(theory_raw.get("title") or f"{label}: Core Theory"),
                    "description": f"Core concepts and key takeaways for {label}.",
                    "sequence_order": 1,
                    "content": theory_content,
                }
                await asyncio.to_thread(DatabaseService.create_tasks, [theory_task])
                await asyncio.to_thread(
                    DatabaseService.bulk_update_nodes_grounding,
                    group_id,
                    {node_id: grounding_status},
                )
                saved_tasks.append(theory_task)
            else:
                existing_theory = existing_by_type.get("theory") or {}
                existing_content = existing_theory.get("content")
                if isinstance(existing_content, dict):
                    theory_md = str(existing_content.get("markdownContent") or "")

            if force or "quiz" not in existing_types:
                if _is_stale():
                    return
                q_count = "3 to 4" if include_coding else "5 to 6"
                quiz_sys = (
                    "You are an expert Computer Science tutor creating a self-contained multiple-choice Quiz.\n"
                    f"Generate {q_count} rich questions grounded on the Theory lesson and slides. "
                    "Avoid Yes/No filler questions and avoid synonymous distractors.\n"
                    "Return ONLY valid JSON with keys:\n"
                    "- 'title': string\n"
                    "- 'questions': list of objects with 'question' (str), "
                    "'options': [{'id':'A'..'D','text':str,'isCorrect':bool}], 'explanation': str\n"
                    "When writing LaTeX math inside JSON strings, ALWAYS escape backslashes as '\\\\'."
                )
                quiz_user = (
                    f"Module: {label}\nDescription: {description}\n\n"
                    f"Theory Summary:\n{theory_md[:2400]}\n\n"
                    f"Reference Context:\n{rag_context[:1600]}\n\n"
                    "Return ONLY the valid JSON object for the Quiz."
                )
                quiz_raw = await acall_llm_json(
                    quiz_sys,
                    quiz_user,
                    temperature=0.25,
                    route="fast",
                )
                if _is_stale():
                    return
                quiz_content = _shuffle_quiz_questions(dict(quiz_raw))
                quiz_content["groundingStatus"] = grounding_status
                quiz_task = {
                    "id": f"{node_id}-task-2",
                    "node_id": node_id,
                    "task_type": "quiz",
                    "title": str(quiz_raw.get("title") or f"{label}: Concept Check"),
                    "description": f"Multiple-choice verification for {label}.",
                    "sequence_order": 2,
                    "content": quiz_content,
                }
                await asyncio.to_thread(DatabaseService.create_tasks, [quiz_task])
                saved_tasks.append(quiz_task)

        async def _branch_coding() -> None:
            if not include_coding or (not force and "coding" in existing_types):
                return
            coding_sys = (
                "You are an expert Computer Science tutor designing a practical C++17 coding challenge.\n"
                "HARD RULES for starterCode:\n"
                "- Include all required #include headers.\n"
                "- NEVER use VLAs (int arr[n]); use std::vector.\n"
                "- Use std::getline when inputs contain spaces.\n"
                "- Include '// TODO' and NEVER pre-solve the problem.\n"
                "Return ONLY valid JSON with keys: 'title', 'language' ('C++'), 'problemStatement', "
                "'constraints' ([str]), 'starterCode' (str), "
                "'testCases' (3 to 5 objects with 'label', 'input', 'expectedOutput', 'isPublic': bool).\n"
                "When writing LaTeX math inside JSON strings, ALWAYS escape backslashes as '\\\\'."
            )
            coding_user = (
                f"Module: {label}\nDescription: {description}\n"
                f"Grounding Status: {grounding_status}\n\n"
                f"Reference Context:\n{rag_context}\n\n"
                "Return ONLY the valid JSON object for the Coding challenge."
            )
            coding_raw = await acall_llm_json(
                coding_sys,
                coding_user,
                temperature=0.25,
                route="strong",
            )
            if _is_stale():
                return
            starter_code = str(
                coding_raw.get("starterCode")
                or "#include <iostream>\n#include <vector>\n\nint main() {\n    // TODO: Implement solution\n    return 0;\n}\n"
            )
            if "// TODO" not in starter_code:
                starter_code = f"// TODO: Complete the implementation below\n{starter_code}"

            coding_content = {
                "language": str(coding_raw.get("language") or "C++"),
                "problemStatement": str(
                    coding_raw.get("problemStatement") or f"Implement {label}."
                ),
                "constraints": (
                    coding_raw.get("constraints")
                    if isinstance(coding_raw.get("constraints"), list)
                    else []
                ),
                "starterCode": starter_code,
                "testCases": (
                    coding_raw.get("testCases")
                    if isinstance(coding_raw.get("testCases"), list)
                    else []
                ),
                "groundingStatus": grounding_status,
            }
            coding_task = {
                "id": f"{node_id}-task-3",
                "node_id": node_id,
                "task_type": "coding",
                "title": str(coding_raw.get("title") or f"{label}: Practice Challenge"),
                "description": f"Hands-on coding implementation for {label}.",
                "sequence_order": 3,
                "content": coding_content,
            }
            await asyncio.to_thread(DatabaseService.create_tasks, [coding_task])
            saved_tasks.append(coding_task)

        if include_coding:
            branch_results = await asyncio.gather(
                _branch_theory_and_quiz(),
                _branch_coding(),
                return_exceptions=True,
            )
            theory_quiz_err, coding_err = branch_results
            if isinstance(coding_err, Exception):
                logger.warning("Coding branch failed for node=%s: %s", node_id, coding_err)
        else:
            (theory_quiz_err,) = await asyncio.gather(
                _branch_theory_and_quiz(),
                return_exceptions=True,
            )

        if isinstance(theory_quiz_err, Exception):
            if not saved_tasks:
                raise theory_quiz_err
            logger.warning(
                "Theory/Quiz branch partially failed for node=%s: %s",
                node_id,
                theory_quiz_err,
            )
        return saved_tasks

    saved_rows = asyncio.run(_run_progressive())

    if _is_stale():
        return {"nodeId": node_id, "source": "cancelled", "skipped": True, "tasks": []}

    _emit(
        {
            "stage": "saving",
            "message": "Saving lesson to workspace...",
        }
    )

    persisted = DatabaseService.get_tasks_by_node_id(node_id)
    return {
        "nodeId": node_id,
        "source": "llm",
        "cached": False,
        "groundingStatus": grounding_status,
        "hasCoding": include_coding,
        "expectedTaskTypes": expected_task_types,
        "tasks": persisted or saved_rows,
    }


def _has_dag_cycle(prereq_map: dict[str, list[str]]) -> bool:
    state: dict[str, int] = {}

    def _dfs(node_id: str) -> bool:
        st = state.get(node_id, 0)
        if st == 1:
            return True
        if st == 2:
            return False
        state[node_id] = 1
        for dep in prereq_map.get(node_id, []):
            if dep in prereq_map and _dfs(dep):
                return True
        state[node_id] = 2
        return False

    return any(_dfs(nid) for nid in prereq_map if state.get(nid, 0) == 0)


def _is_node_completed_for_sync(
    node: dict[str, Any],
    completed_tasks: dict[str, Any],
) -> bool:
    if str(node.get("status") or "").lower() == "completed":
        return True
    tasks = node.get("tasks") if isinstance(node.get("tasks"), list) else []
    if not tasks:
        return False
    return all(bool(completed_tasks.get(str(t.get("id")))) for t in tasks if t.get("id"))


def _slugify_sync_node_id(group_id: str, title: str, used_ids: set[str]) -> str:
    prefix = str(group_id).replace("-", "")[:8]
    raw = re.sub(r"[^a-z0-9]+", "-", (title or "topic").lower()).strip("-")[:36] or "topic"
    base = f"{prefix}_{raw}"
    candidate = base
    suffix = 2
    while candidate in used_ids:
        candidate = f"{base}-{suffix}"
        suffix += 1
    used_ids.add(candidate)
    return candidate


def sync_group_roadmap(group_id: str, user_id: str) -> dict[str, Any]:
    existing_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
    if not existing_nodes:
        return {
            "synced": False,
            "message": "No existing roadmap found for this course group. Generate a roadmap first.",
            "added_nodes_count": 0,
            "updated_nodes_count": 0,
            "added_nodes": [],
            "updated_nodes": [],
            "nodes": [],
        }

    docs = DatabaseService.get_documents_by_group(group_id)
    existing_node_ids = {str(n["id"]) for n in existing_nodes if n.get("id")}

    unsynced_docs: list[dict[str, Any]] = []
    for doc in docs:
        doc_status = str(doc.get("status") or "").lower()
        if doc_status not in ("indexed", "cached", "ready"):
            continue
        raw_pins = doc.get("pinned_node_ids") if isinstance(doc.get("pinned_node_ids"), list) else []
        linked = any(str(pid) in existing_node_ids for pid in raw_pins)
        if not linked:
            unsynced_docs.append(doc)

    if not unsynced_docs:
        return {
            "synced": False,
            "message": "All documents are already synced with the roadmap.",
            "added_nodes_count": 0,
            "updated_nodes_count": 0,
            "added_nodes": [],
            "updated_nodes": [],
            "nodes": existing_nodes,
        }

    progress = DatabaseService.get_user_progress(user_id) if user_id else None
    completed_tasks = (
        progress.get("completed_tasks")
        if isinstance((progress or {}).get("completed_tasks"), dict)
        else {}
    )

    existing_completed: dict[str, bool] = {
        str(n["id"]): _is_node_completed_for_sync(n, completed_tasks)
        for n in existing_nodes
        if n.get("id")
    }
    existing_status_by_id: dict[str, str] = {}
    for n in existing_nodes:
        nid = str(n.get("id") or "")
        if not nid:
            continue
        if existing_completed.get(nid):
            existing_status_by_id[nid] = "completed"
        else:
            prereqs = [str(p) for p in (n.get("prerequisites") or []) if str(p) in existing_node_ids]
            existing_status_by_id[nid] = (
                "active" if (not prereqs or all(existing_completed.get(p) for p in prereqs)) else "locked"
            )

    file_hashes = [str(d["file_hash"]) for d in unsynced_docs if d.get("file_hash")]
    all_chunks = (
        DatabaseService.get_chunks_by_file_hashes(file_hashes, limit=max(8, len(unsynced_docs) * 4))
        if file_hashes
        else []
    )
    chunks_by_hash: dict[str, list[str]] = {}
    for ch in all_chunks:
        fh = str(ch.get("file_hash") or "")
        content = str(ch.get("content") or "").strip()
        if fh and content and len(chunks_by_hash.get(fh, [])) < 3:
            chunks_by_hash.setdefault(fh, []).append(content[:450])

    existing_summary = [
        {
            "id": str(n.get("id")),
            "title": str(n.get("label") or ""),
            "summary": str(n.get("description") or "")[:240],
            "difficulty": str(n.get("target_complexity") or "Intermediate"),
            "status": existing_status_by_id.get(str(n.get("id")), "locked"),
        }
        for n in existing_nodes
    ]

    unsynced_summary = []
    for doc in unsynced_docs:
        fh = str(doc.get("file_hash") or "")
        snippets = chunks_by_hash.get(fh) or []
        if not snippets and fh:
            cached_txt = get_cached_document_text(fh)
            if cached_txt:
                snippets = [cached_txt[:900]]
        unsynced_summary.append(
            {
                "document_id": str(doc["id"]),
                "name": str(doc.get("name") or doc["id"]),
                "role": str(doc.get("role") or "lecture"),
                "excerpts": snippets,
            }
        )

    sync_sys = (
        "You are an expert Computer Science curriculum architect performing an INCREMENTAL DAG MERGE.\n"
        "Rules:\n"
        "- NEVER delete, rename, or alter the ID of any existing node.\n"
        "- For each unsynced document, decide whether it supplements existing node(s) ('map_to_existing') "
        "OR introduces genuinely new chapter/topic node(s) ('new_nodes').\n"
        "- Every prerequisite_ids entry in 'new_nodes' MUST reference a valid existing node id or a 'temp_id' in 'new_nodes', and MUST NOT create any cycle.\n"
        "- Match the language of the existing roadmap titles (Vietnamese or English).\n"
        "- Return ONLY valid JSON with exact keys 'map_to_existing' and 'new_nodes':\n"
        "{\n"
        '  "map_to_existing": [{"document_id": "...", "node_ids": ["..."], "reason": "..."}],\n'
        '  "new_nodes": [{"temp_id": "new_1", "title": "...", "summary": "...", "difficulty": "Beginner|Intermediate|Advanced", "prerequisite_ids": ["..."], "document_ids": ["..."], "has_coding": true}]\n'
        "}"
    )
    sync_user = (
        f"EXISTING ROADMAP NODES:\n{json.dumps(existing_summary, ensure_ascii=False)}\n\n"
        f"UNSYNCED NEW DOCUMENTS:\n{json.dumps(unsynced_summary, ensure_ascii=False)}\n\n"
        "Return ONLY the strict JSON object."
    )

    llm_raw = call_llm_json(sync_sys, sync_user, temperature=0.2, route="strong")
    raw_map_to_existing = (
        llm_raw.get("map_to_existing") if isinstance(llm_raw.get("map_to_existing"), list) else []
    )
    raw_new_nodes = (
        llm_raw.get("new_nodes") if isinstance(llm_raw.get("new_nodes"), list) else []
    )

    unsynced_doc_ids = {str(d["id"]) for d in unsynced_docs}
    doc_pins_map: dict[str, set[str]] = {doc_id: set() for doc_id in unsynced_doc_ids}
    updated_existing_ids: set[str] = set()

    for entry in raw_map_to_existing:
        if not isinstance(entry, dict):
            continue
        doc_id = str(entry.get("document_id") or "")
        if doc_id not in unsynced_doc_ids:
            continue
        raw_nids = entry.get("node_ids") if isinstance(entry.get("node_ids"), list) else []
        for nid in raw_nids:
            nid_str = str(nid)
            if nid_str in existing_node_ids:
                doc_pins_map[doc_id].add(nid_str)
                updated_existing_ids.add(nid_str)

    used_ids = set(existing_node_ids)
    temp_to_real: dict[str, str] = {}
    staged_new: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_new_nodes):
        if not isinstance(item, dict):
            continue
        title = str(item.get("title") or item.get("label") or "").strip()
        if not title:
            continue
        temp_id = str(item.get("temp_id") or f"new_{idx + 1}").strip()
        real_id = _slugify_sync_node_id(group_id, title, used_ids)
        temp_to_real[temp_id] = real_id
        staged_new.append({**item, "_temp_id": temp_id, "_real_id": real_id, "_title": title})

    valid_all_ids = set(existing_node_ids) | {item["_real_id"] for item in staged_new}
    dag_prereqs: dict[str, list[str]] = {
        str(n["id"]): [str(p) for p in (n.get("prerequisites") or []) if str(p) in existing_node_ids]
        for n in existing_nodes
        if n.get("id")
    }
    for item in staged_new:
        dag_prereqs[item["_real_id"]] = []

    max_seq = max(
        (int(n.get("sequence_order") or 0) for n in existing_nodes),
        default=len(existing_nodes),
    )

    new_node_records: list[dict[str, Any]] = []
    added_nodes_summary: list[dict[str, Any]] = []
    for offset, item in enumerate(staged_new, start=1):
        real_id = item["_real_id"]
        raw_prereqs = (
            item.get("prerequisite_ids")
            if isinstance(item.get("prerequisite_ids"), list)
            else []
        )
        accepted_prereqs: list[str] = []
        for raw_pid in raw_prereqs:
            mapped_pid = temp_to_real.get(str(raw_pid), str(raw_pid))
            if mapped_pid == real_id or mapped_pid not in valid_all_ids:
                continue
            if mapped_pid in accepted_prereqs:
                continue
            dag_prereqs[real_id] = accepted_prereqs + [mapped_pid]
            if _has_dag_cycle(dag_prereqs):
                dag_prereqs[real_id] = accepted_prereqs
                continue
            accepted_prereqs.append(mapped_pid)

        dag_prereqs[real_id] = accepted_prereqs
        is_unlocked = (not accepted_prereqs) or all(
            existing_status_by_id.get(pid) == "completed" for pid in accepted_prereqs
        )
        initial_status = "active" if is_unlocked else "locked"
        has_coding = bool(item.get("has_coding"))
        difficulty = str(item.get("difficulty") or "Intermediate").strip()
        summary = str(item.get("summary") or item.get("description") or "").strip()
        seq = max_seq + offset

        record = {
            "id": real_id,
            "group_id": group_id,
            "short_code": f"{seq:02d}",
            "label": item["_title"],
            "description": summary,
            "target_complexity": difficulty,
            "sequence_order": seq,
            "prerequisites": accepted_prereqs,
            "grounding_status": "grounded",
            "socratic_profile": {
                "has_coding": has_coding,
                "expected_task_types": ["theory", "quiz", "coding"] if has_coding else ["theory", "quiz"],
                "initial_status": initial_status,
            },
        }
        new_node_records.append(record)
        added_nodes_summary.append(
            {
                "id": real_id,
                "label": item["_title"],
                "difficulty": difficulty,
                "prerequisites": accepted_prereqs,
                "status": initial_status,
                "has_coding": has_coding,
            }
        )

        raw_doc_ids = item.get("document_ids") if isinstance(item.get("document_ids"), list) else []
        for did in raw_doc_ids:
            did_str = str(did)
            if did_str in unsynced_doc_ids:
                doc_pins_map[did_str].add(real_id)

    fallback_node_id = str(existing_nodes[0]["id"])
    for doc_id in unsynced_doc_ids:
        if not doc_pins_map[doc_id]:
            doc_pins_map[doc_id].add(fallback_node_id)
            updated_existing_ids.add(fallback_node_id)

    if new_node_records:
        DatabaseService.create_roadmap_nodes(new_node_records)

    existing_nodes_by_id = {str(n["id"]): n for n in existing_nodes if n.get("id")}
    if updated_existing_ids:
        grounding_patch = {
            nid: (
                "update_available"
                if _node_has_generated_content(existing_nodes_by_id.get(nid, {}))
                else "grounded"
            )
            for nid in updated_existing_ids
        }
        DatabaseService.bulk_update_nodes_grounding(group_id, grounding_patch)
        updated_existing_ids = {
            nid for nid, st in grounding_patch.items() if st == "update_available"
        }

    existing_docs_by_id = {str(d["id"]): d for d in unsynced_docs}
    for doc_id, assigned_node_ids in doc_pins_map.items():
        if not assigned_node_ids:
            continue
        prev_pins = existing_docs_by_id.get(doc_id, {}).get("pinned_node_ids")
        merged_pins = sorted(
            set(str(p) for p in (prev_pins if isinstance(prev_pins, list) else []))
            | assigned_node_ids
        )
        DatabaseService.update_document_pins(doc_id, group_id, merged_pins)

    refreshed_nodes = DatabaseService.get_roadmap_nodes_by_group(group_id)
    return {
        "synced": True,
        "added_nodes_count": len(new_node_records),
        "updated_nodes_count": len(updated_existing_ids),
        "added_nodes": added_nodes_summary,
        "updated_nodes": sorted(updated_existing_ids),
        "nodes": refreshed_nodes,
    }
