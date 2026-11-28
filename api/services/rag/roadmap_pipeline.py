import logging
import queue
import random
import re
import threading
from collections.abc import Callable
from typing import Any

from services.ai.llm_client import call_llm_json, parse_llm_json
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
) -> dict[str, Any]:
    return call_llm_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=temperature,
        timeout=timeout,
        on_progress=on_progress,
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
                },
                "grounding_status": "ungrounded",
            }
        )

    return postprocess_tiered_dag(normalized)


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
            has_existing_tasks = bool(node.get("tasks"))
            if matches or has_mapped_indexed_doc:
                resolved_status = (
                    "update_available" if (only_ungrounded and has_existing_tasks) else "grounded"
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
    existing_types = {str(t.get("task_type") or "").lower() for t in existing}
    if not force and len(existing) >= 2 and {"theory", "quiz"}.issubset(existing_types):
        return {
            "nodeId": node_id,
            "source": "database",
            "cached": True,
            "groundingStatus": node.get("grounding_status") or "ungrounded",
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
    default_coding = _should_include_coding(label, description, rag_context)

    _emit(
        {
            "stage": "generating",
            "message": "Synthesizing Theory & Quiz...",
            "chars": 0,
        }
    )

    system_prompt = (
        "You are an expert Computer Science tutor creating structured learning tasks for one module.\n"
        "First decide 'include_coding' (boolean):\n"
        "- Set 'include_coding': false for pure theory, hardware, digital logic/circuits, logic gates, "
        "CPU/Datapath architecture, networking concepts, or OS concepts without programming. "
        "In this case generate ONLY 'theory' and 'quiz' (with 5 to 6 rich questions combining conceptual "
        "understanding and slide-grounded calculation/application) and omit 'coding'.\n"
        "- Set 'include_coding': true for algorithms, data structures, C++/Python programming, OOP, or "
        "bitwise/binary manipulation in code. In this case generate 'theory', 'quiz' (3 to 4 questions), and 'coding'.\n"
        "Return ONLY valid JSON with keys: 'include_coding' (bool), 'theory', 'quiz', and optionally 'coding' (only if include_coding is true).\n"
        "- 'theory': { 'title', 'markdownContent' (include citations like [File - Trang X] when provided), 'keyTakeaways': [str], 'slideReference': str }\n"
        "- 'quiz': { 'title', 'questions': [objects with 'question', 'options': [{'id':'A'..'D','text':str,'isCorrect':bool}], 'explanation': str] } (self-contained, no Yes/No filler questions)\n"
        "- 'coding' (ONLY when include_coding=true): { 'title', 'language': 'C++', 'problemStatement': str, 'constraints': [str], "
        "'starterCode': str (valid C++17 with required #include headers, std::vector instead of VLA, and '// TODO' without solving), "
        "'testCases': [3 to 5 objects with 'label', 'input', 'expectedOutput', 'isPublic': bool] }"
    )
    user_prompt = (
        f"Module: {label}\nDescription: {description}\n"
        f"Grounding Status: {grounding_status}\n"
        f"Suggested include_coding: {str(default_coding).lower()}\n\n"
        f"Reference Context:\n{rag_context}\n\n"
        "Return ONLY the valid JSON object."
    )

    llm_data = _call_ollama_json(
        system_prompt,
        user_prompt,
        temperature=0.25,
        on_progress=(
            (
                lambda count: _emit(
                    {
                        "stage": "generating",
                        "message": "Synthesizing Theory & Quiz...",
                        "chars": count,
                    }
                )
            )
            if emit
            else None
        ),
    )

    raw_include_coding = llm_data.get("include_coding")
    include_coding = (
        bool(raw_include_coding)
        if isinstance(raw_include_coding, bool)
        else default_coding
    )

    theory_raw = llm_data.get("theory") if isinstance(llm_data.get("theory"), dict) else {}
    quiz_raw = llm_data.get("quiz") if isinstance(llm_data.get("quiz"), dict) else {}
    coding_raw = llm_data.get("coding") if isinstance(llm_data.get("coding"), dict) else {}

    theory_md = str(theory_raw.get("markdownContent") or f"## {label}\n\n{description}")
    if not is_grounded and "ungrounded" not in theory_md.lower():
        theory_md = f"> **Note (Ungrounded):** Generated from standard CS fundamentals because no matching slide was found.\n\n{theory_md}"

    theory_content = {
        "markdownContent": theory_md,
        "keyTakeaways": theory_raw.get("keyTakeaways") if isinstance(theory_raw.get("keyTakeaways"), list) else [],
        "slideReference": theory_raw.get("slideReference") or (", ".join(citations[:3]) if citations else "Ungrounded"),
        "groundingStatus": grounding_status,
    }

    quiz_content = _shuffle_quiz_questions(dict(quiz_raw))
    quiz_content["groundingStatus"] = grounding_status

    task_rows = [
        {
            "id": f"{node_id}-task-1",
            "node_id": node_id,
            "task_type": "theory",
            "title": str(theory_raw.get("title") or f"{label}: Core Theory"),
            "description": f"Core concepts and key takeaways for {label}.",
            "sequence_order": 1,
            "content": theory_content,
        },
        {
            "id": f"{node_id}-task-2",
            "node_id": node_id,
            "task_type": "quiz",
            "title": str(quiz_raw.get("title") or f"{label}: Concept Check"),
            "description": f"Multiple-choice verification for {label}.",
            "sequence_order": 2,
            "content": quiz_content,
        },
    ]

    if include_coding:
        starter_code = str(
            coding_raw.get("starterCode")
            or "#include <iostream>\n#include <vector>\n\nint main() {\n    // TODO: Implement solution\n    return 0;\n}\n"
        )
        if "// TODO" not in starter_code:
            starter_code = f"// TODO: Complete the implementation below\n{starter_code}"

        coding_content = {
            "language": str(coding_raw.get("language") or "C++"),
            "problemStatement": str(coding_raw.get("problemStatement") or f"Implement {label}."),
            "constraints": coding_raw.get("constraints") if isinstance(coding_raw.get("constraints"), list) else [],
            "starterCode": starter_code,
            "testCases": coding_raw.get("testCases") if isinstance(coding_raw.get("testCases"), list) else [],
            "groundingStatus": grounding_status,
        }
        task_rows.append(
            {
                "id": f"{node_id}-task-3",
                "node_id": node_id,
                "task_type": "coding",
                "title": str(coding_raw.get("title") or f"{label}: Practice Challenge"),
                "description": f"Hands-on coding implementation for {label}.",
                "sequence_order": 3,
                "content": coding_content,
            }
        )

    if expected_epoch is not None:
        if get_group_generation_epoch(group_id) != expected_epoch or not DatabaseService.get_roadmap_node_by_id(node_id):
            return {"nodeId": node_id, "source": "cancelled", "skipped": True, "tasks": []}

    _emit(
        {
            "stage": "saving",
            "message": "Saving lesson & quiz to workspace...",
        }
    )

    DatabaseService.create_tasks(task_rows)
    DatabaseService.bulk_update_nodes_grounding(group_id, {node_id: grounding_status})

    persisted = DatabaseService.get_tasks_by_node_id(node_id)
    return {
        "nodeId": node_id,
        "source": "llm",
        "cached": False,
        "groundingStatus": grounding_status,
        "tasks": persisted or task_rows,
    }
