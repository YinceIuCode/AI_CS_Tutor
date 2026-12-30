from services.database import DatabaseService
from services.rag import roadmap_pipeline


def _setup_sync_mocks(monkeypatch, existing_nodes, docs, completed_tasks, llm_response):
    state = {
        "nodes": [dict(n) for n in existing_nodes],
        "docs": {str(d["id"]): dict(d) for d in docs},
        "grounding_updates": {},
        "pin_updates": {},
        "created_nodes": [],
    }

    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes_by_group",
        staticmethod(lambda gid: [dict(n) for n in state["nodes"]]),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_documents_by_group",
        staticmethod(lambda gid: list(state["docs"].values())),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_user_progress",
        staticmethod(lambda uid: {"user_id": uid, "completed_tasks": dict(completed_tasks)}),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_chunks_by_file_hashes",
        staticmethod(
            lambda hashes, limit=16: [
                {"file_hash": fh, "content": f"Representative excerpt for {fh}"}
                for fh in hashes
            ]
        ),
    )

    def _fake_create_nodes(nodes_data):
        state["created_nodes"].extend(nodes_data)
        state["nodes"].extend(nodes_data)
        return nodes_data

    def _fake_bulk_grounding(gid, status_map):
        state["grounding_updates"].update(status_map)
        for n in state["nodes"]:
            if n["id"] in status_map:
                n["grounding_status"] = status_map[n["id"]]
        return len(status_map)

    def _fake_update_pins(doc_id, gid, pinned_node_ids):
        state["pin_updates"][doc_id] = list(pinned_node_ids)
        if doc_id in state["docs"]:
            state["docs"][doc_id]["pinned_node_ids"] = list(pinned_node_ids)
        return state["docs"].get(doc_id)

    monkeypatch.setattr(DatabaseService, "create_roadmap_nodes", staticmethod(_fake_create_nodes))
    monkeypatch.setattr(DatabaseService, "bulk_update_nodes_grounding", staticmethod(_fake_bulk_grounding))
    monkeypatch.setattr(DatabaseService, "update_document_pins", staticmethod(_fake_update_pins))
    monkeypatch.setattr(
        roadmap_pipeline,
        "call_llm_json",
        lambda sys_p, user_p, temperature=0.2, route="strong", **kwargs: llm_response,
    )
    return state


def test_sync_maps_doc_to_existing_completed_node_preserves_progress_and_marks_update_available(
    monkeypatch,
):
    group_id = "11111111-1111-4111-8111-111111111111"
    existing_nodes = [
        {
            "id": "11111111_arrays",
            "group_id": group_id,
            "short_code": "01",
            "label": "Arrays & Memory",
            "description": "Contiguous memory basics",
            "target_complexity": "Beginner",
            "sequence_order": 1,
            "prerequisites": [],
            "grounding_status": "grounded",
            "status": "completed",
            "tasks": [{"id": "11111111_arrays-task-1", "task_type": "theory"}],
        }
    ]
    docs = [
        {
            "id": "doc-new-1",
            "group_id": group_id,
            "name": "Week2_Arrays_Extra.pdf",
            "role": "lecture",
            "status": "indexed",
            "file_hash": "hash-extra-1",
            "pinned_node_ids": [],
        }
    ]
    llm_resp = {
        "map_to_existing": [
            {
                "document_id": "doc-new-1",
                "node_ids": ["11111111_arrays"],
                "reason": "Adds extra array exercises",
            }
        ],
        "new_nodes": [],
    }

    state = _setup_sync_mocks(
        monkeypatch,
        existing_nodes,
        docs,
        completed_tasks={"11111111_arrays-task-1": True},
        llm_response=llm_resp,
    )

    result = roadmap_pipeline.sync_group_roadmap(group_id, "user-1")

    assert result["synced"] is True
    assert result["added_nodes_count"] == 0
    assert result["updated_nodes_count"] == 1
    assert result["updated_nodes"] == ["11111111_arrays"]
    assert state["grounding_updates"] == {"11111111_arrays": "update_available"}
    assert state["pin_updates"]["doc-new-1"] == ["11111111_arrays"]
    existing_after = next(n for n in state["nodes"] if n["id"] == "11111111_arrays")
    assert existing_after["status"] == "completed"


def test_sync_new_nodes_unlock_when_prereq_completed_and_lock_when_prereq_incomplete(monkeypatch):
    group_id = "22222222-2222-4222-8222-222222222222"
    existing_nodes = [
        {
            "id": "22222222_intro",
            "group_id": group_id,
            "short_code": "01",
            "label": "Intro",
            "target_complexity": "Beginner",
            "sequence_order": 1,
            "prerequisites": [],
            "tasks": [{"id": "t-intro-1", "task_type": "theory"}],
        },
        {
            "id": "22222222_trees",
            "group_id": group_id,
            "short_code": "02",
            "label": "Trees",
            "target_complexity": "Intermediate",
            "sequence_order": 2,
            "prerequisites": ["22222222_intro"],
            "tasks": [{"id": "t-trees-1", "task_type": "theory"}],
        },
    ]
    docs = [
        {
            "id": "doc-new-2",
            "group_id": group_id,
            "name": "Graphs_And_Tries.pdf",
            "role": "lecture",
            "status": "indexed",
            "file_hash": "hash-graphs",
            "pinned_node_ids": [],
        }
    ]
    llm_resp = {
        "map_to_existing": [],
        "new_nodes": [
            {
                "temp_id": "new_1",
                "title": "Hash Tables",
                "summary": "Direct addressing and hashing",
                "difficulty": "Intermediate",
                "prerequisite_ids": ["22222222_intro"],
                "document_ids": ["doc-new-2"],
                "has_coding": True,
            },
            {
                "temp_id": "new_2",
                "title": "Trie & Prefix Tree",
                "summary": "String search trees",
                "difficulty": "Advanced",
                "prerequisite_ids": ["22222222_trees"],
                "document_ids": ["doc-new-2"],
                "has_coding": True,
            },
        ],
    }

    _setup_sync_mocks(
        monkeypatch,
        existing_nodes,
        docs,
        completed_tasks={"t-intro-1": True, "t-trees-1": False},
        llm_response=llm_resp,
    )

    result = roadmap_pipeline.sync_group_roadmap(group_id, "user-1")

    assert result["synced"] is True
    assert result["added_nodes_count"] == 2
    by_label = {n["label"]: n for n in result["added_nodes"]}
    assert by_label["Hash Tables"]["status"] == "active"
    assert by_label["Trie & Prefix Tree"]["status"] == "locked"


def test_sync_detects_and_removes_cyclic_prerequisite_edges(monkeypatch):
    group_id = "33333333-3333-4333-8333-333333333333"
    existing_nodes = [
        {
            "id": "33333333_base",
            "group_id": group_id,
            "short_code": "01",
            "label": "Base",
            "target_complexity": "Beginner",
            "sequence_order": 1,
            "prerequisites": [],
            "tasks": [],
        }
    ]
    docs = [
        {
            "id": "doc-cycle",
            "group_id": group_id,
            "name": "Cyclic_Topics.pdf",
            "role": "lecture",
            "status": "indexed",
            "file_hash": "hash-cycle",
            "pinned_node_ids": [],
        }
    ]
    llm_resp = {
        "map_to_existing": [],
        "new_nodes": [
            {
                "temp_id": "new_a",
                "title": "Topic A",
                "summary": "A",
                "difficulty": "Intermediate",
                "prerequisite_ids": ["new_b", "new_a"],
                "document_ids": ["doc-cycle"],
                "has_coding": False,
            },
            {
                "temp_id": "new_b",
                "title": "Topic B",
                "summary": "B",
                "difficulty": "Intermediate",
                "prerequisite_ids": ["new_a"],
                "document_ids": ["doc-cycle"],
                "has_coding": False,
            },
        ],
    }

    state = _setup_sync_mocks(
        monkeypatch,
        existing_nodes,
        docs,
        completed_tasks={},
        llm_response=llm_resp,
    )

    result = roadmap_pipeline.sync_group_roadmap(group_id, "user-1")

    assert result["synced"] is True
    assert result["added_nodes_count"] == 2
    prereq_map = {n["id"]: list(n.get("prerequisites") or []) for n in state["nodes"]}
    assert roadmap_pipeline._has_dag_cycle(prereq_map) is False
    for nid, deps in prereq_map.items():
        assert nid not in deps


def test_pinned_new_doc_only_triggers_update_available_for_target_node_with_generated_tasks():
    nodes = [
        {
            "id": "node-01",
            "label": "Node 1",
            "status": "completed",
            "created_at": "2026-12-01T10:00:00Z",
            "tasks": [{"id": "n1-t1", "created_at": "2026-12-01T10:05:00Z"}],
        },
        {
            "id": "node-07",
            "label": "07 Hệ thống nhập xuất",
            "status": "active",
            "created_at": "2026-12-01T10:00:00Z",
            "tasks": [{"id": "n7-t1", "created_at": "2026-12-01T10:05:00Z"}],
        },
        {
            "id": "node-08",
            "label": "Node 8 Uninitialized",
            "status": "active",
            "created_at": "2026-12-01T10:00:00Z",
            "tasks": [],
        },
        {
            "id": "node-09",
            "label": "Node 9 Locked",
            "status": "locked",
            "created_at": "2026-12-01T10:00:00Z",
            "tasks": [{"id": "n9-t1", "created_at": "2026-12-01T10:05:00Z"}],
        },
    ]

    docs_pinned_node7 = [
        {
            "id": "doc-io",
            "name": "Chap10_IO_system.pdf",
            "status": "indexed",
            "pinned_node_ids": ["node-07"],
            "created_at": "2026-12-03T03:30:00Z",
        }
    ]
    affected = roadmap_pipeline.compute_update_available_node_ids(nodes, docs_pinned_node7)
    assert affected == {"node-07"}
    assert "node-01" not in affected
    assert "node-08" not in affected
    assert "node-09" not in affected

    docs_pinned_uninit_and_locked = [
        {
            "id": "doc-other",
            "name": "Extra.pdf",
            "status": "indexed",
            "pinned_node_ids": ["node-08", "node-09"],
            "created_at": "2026-12-03T03:30:00Z",
        }
    ]
    affected_none = roadmap_pipeline.compute_update_available_node_ids(
        nodes, docs_pinned_uninit_and_locked
    )
    assert affected_none == set()


def test_get_group_roadmap_clears_stale_update_available_on_unaffected_active_node(monkeypatch):
    from fastapi.testclient import TestClient
    from modules.api.__main__ import app
    from modules.authenticate import security
    from modules.authenticate.security import create_access_token

    group_id = "44444444-4444-4444-8444-444444444444"
    monkeypatch.setattr(security, "JWT_SECRET_KEY", "test-secret-key-for-roadmap-get-32b")
    monkeypatch.setattr(security, "JWT_ALGORITHM", "HS256")
    monkeypatch.setattr(
        DatabaseService,
        "get_user_by_id",
        staticmethod(
            lambda uid: {
                "id": "u-1",
                "email": "student@example.com",
                "role": "student",
                "is_active": True,
            }
            if uid == "u-1"
            else None
        ),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda gid: {"id": gid, "user_id": "u-1", "name": "HTMT"}),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_roadmap_nodes_by_group",
        staticmethod(
            lambda gid: [
                {
                    "id": "node-01",
                    "group_id": gid,
                    "short_code": "01",
                    "label": "Phạm vi & Các loại máy tính",
                    "grounding_status": "update_available",
                    "created_at": "2026-12-01T10:00:00Z",
                    "tasks": [{"id": "n1-t1", "task_type": "theory", "created_at": "2026-12-01T10:10:00Z"}],
                },
                {
                    "id": "node-07",
                    "group_id": gid,
                    "short_code": "07",
                    "label": "Hệ thống nhập xuất",
                    "grounding_status": "update_available",
                    "created_at": "2026-12-01T10:00:00Z",
                    "tasks": [{"id": "n7-t1", "task_type": "theory", "created_at": "2026-12-01T10:10:00Z"}],
                },
            ]
        ),
    )
    monkeypatch.setattr(
        DatabaseService,
        "get_documents_by_group",
        staticmethod(
            lambda gid: [
                {
                    "id": "doc-old",
                    "group_id": gid,
                    "name": "Week1.pdf",
                    "status": "indexed",
                    "pinned_node_ids": [],
                    "created_at": "2026-12-01T09:00:00Z",
                },
                {
                    "id": "doc-io",
                    "group_id": gid,
                    "name": "Chap10_IO_system.pdf",
                    "status": "indexed",
                    "pinned_node_ids": ["node-07"],
                    "created_at": "2026-12-03T03:30:00Z",
                },
            ]
        ),
    )
    healed: dict[str, str] = {}
    monkeypatch.setattr(
        DatabaseService,
        "bulk_update_nodes_grounding",
        staticmethod(lambda gid, patch: healed.update(patch) or len(patch)),
    )

    token = create_access_token("u-1", "student@example.com", "student")
    client = TestClient(app)
    resp = client.get(
        f"/api/groups/{group_id}/roadmap",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 200
    nodes_by_id = {n["id"]: n for n in resp.json()["nodes"]}
    assert nodes_by_id["node-01"]["groundingStatus"] == "grounded"
    assert nodes_by_id["node-07"]["groundingStatus"] == "update_available"
    assert healed == {"node-01": "grounded"}


def test_generate_roadmap_auto_pins_docs_and_leaves_zero_unsynced(monkeypatch):
    group_id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    docs = [
        {
            "id": "doc-1",
            "group_id": group_id,
            "name": "01_Intro.pdf",
            "role": "syllabus",
            "status": "indexed",
            "chunks_count": 5,
            "file_hash": "hash-1",
            "pinned_node_ids": [],
        },
        {
            "id": "doc-2",
            "group_id": group_id,
            "name": "02_Arrays.pdf",
            "role": "lecture",
            "status": "indexed",
            "chunks_count": 5,
            "file_hash": "hash-2",
            "pinned_node_ids": [],
        },
        {
            "id": "doc-3",
            "group_id": group_id,
            "name": "03_Trees.pdf",
            "role": "lecture",
            "status": "indexed",
            "chunks_count": 5,
            "file_hash": "hash-3",
            "pinned_node_ids": [],
        },
    ]
    saved_nodes: list[dict] = []

    monkeypatch.setattr(
        DatabaseService,
        "get_group_by_id",
        staticmethod(lambda gid: {"id": gid, "name": "DSA", "user_id": "u-1"}),
    )
    monkeypatch.setattr(DatabaseService, "get_documents_by_group", staticmethod(lambda gid: docs))
    monkeypatch.setattr(DatabaseService, "find_reusable_group_by_hash", staticmethod(lambda *a, **k: None))
    monkeypatch.setattr(DatabaseService, "match_reusable_syllabus_group", staticmethod(lambda *a, **k: []))
    monkeypatch.setattr(roadmap_pipeline, "embed_batch", lambda texts: [[0.1] * 4 for _ in texts])
    monkeypatch.setattr(roadmap_pipeline, "_build_outline_text", lambda name, d: "Outline")
    monkeypatch.setattr(
        roadmap_pipeline,
        "_call_ollama_json",
        lambda *a, **k: {
            "nodes": [
                {
                    "slug": "intro",
                    "short_code": "01",
                    "label": "Intro",
                    "description": "Intro",
                    "tier": 1,
                    "source_doc_indices": [1],
                    "prerequisites": [],
                    "retrieval_query": "intro",
                },
                {
                    "slug": "arrays",
                    "short_code": "02",
                    "label": "Arrays",
                    "description": "Arrays",
                    "tier": 2,
                    "source_doc_indices": [2],
                    "prerequisites": ["intro"],
                    "retrieval_query": "arrays",
                },
                {
                    "slug": "trees",
                    "short_code": "03",
                    "label": "Trees",
                    "description": "Trees",
                    "tier": 2,
                    "source_doc_indices": [3],
                    "prerequisites": ["intro"],
                    "retrieval_query": "trees",
                },
            ]
        },
    )
    monkeypatch.setattr(DatabaseService, "delete_roadmap_nodes_by_group", staticmethod(lambda gid: True))
    monkeypatch.setattr(
        DatabaseService,
        "create_roadmap_nodes",
        staticmethod(lambda nodes: saved_nodes.extend(nodes) or True),
    )
    monkeypatch.setattr(DatabaseService, "update_group_syllabus_metadata", staticmethod(lambda *a, **k: True))
    monkeypatch.setattr(roadmap_pipeline, "evaluate_group_grounding", lambda *a, **k: {})
    monkeypatch.setattr(DatabaseService, "get_roadmap_nodes_by_group", staticmethod(lambda gid: list(saved_nodes)))
    monkeypatch.setattr(DatabaseService, "clear_user_progress_for_group", staticmethod(lambda *a, **k: True))
    monkeypatch.setattr(
        roadmap_pipeline,
        "call_llm_json",
        lambda *a, **k: {"is_academic": True, "reason": "ok"},
    )
    monkeypatch.setattr(
        roadmap_pipeline,
        "generate_node_tasks",
        lambda *a, **k: {
            "tasks": [
                {"id": "t1", "task_type": "theory"},
                {"id": "t2", "task_type": "quiz"},
            ]
        },
    )
    monkeypatch.setattr(roadmap_pipeline, "schedule_node_prefetch", lambda *a, **k: None)

    real_thread = roadmap_pipeline.threading.Thread

    def _safe_thread(*a, **k):
        target = k.get("target") or (a[1] if len(a) > 1 else None)
        if getattr(target, "__name__", "") == "_run_remaining_nodes_bg":
            class _NoOp:
                def start(self):
                    pass
            return _NoOp()
        return real_thread(*a, **k)

    monkeypatch.setattr(roadmap_pipeline.threading, "Thread", _safe_thread)

    def _update_pins(doc_id, gid, pinned_ids):
        for d in docs:
            if d["id"] == doc_id:
                d["pinned_node_ids"] = list(pinned_ids)
        return True

    monkeypatch.setattr(DatabaseService, "update_document_pins", staticmethod(_update_pins))

    gen_res = roadmap_pipeline.generate_group_skeleton(group_id, "u-1")
    assert len(gen_res["nodes"]) == 4  # 3 course nodes + 1 automatic Capstone node
    for d in docs:
        assert len(d["pinned_node_ids"]) >= 1

    sync_res = roadmap_pipeline.sync_group_roadmap(group_id, "u-1")
    assert sync_res["synced"] is False
    assert "already synced" in sync_res["message"].lower()


def test_sync_does_not_overwrite_completed_tasks_or_unaffected_nodes(monkeypatch):
    group_id = "bbbbbbbb-1111-2222-3333-444444444444"
    existing_nodes = [
        {
            "id": "bbbbbbbb_intro",
            "group_id": group_id,
            "short_code": "01",
            "label": "Intro",
            "target_complexity": "Beginner",
            "sequence_order": 1,
            "prerequisites": [],
            "tasks": [{"id": "bbbbbbbb_intro-task-1", "task_type": "theory"}],
        },
        {
            "id": "bbbbbbbb_arrays",
            "group_id": group_id,
            "short_code": "02",
            "label": "Arrays",
            "target_complexity": "Intermediate",
            "sequence_order": 2,
            "prerequisites": ["bbbbbbbb_intro"],
            "tasks": [{"id": "bbbbbbbb_arrays-task-1", "task_type": "theory"}],
        },
    ]
    docs = [
        {
            "id": "doc-extra",
            "group_id": group_id,
            "name": "Extra.pdf",
            "role": "lecture",
            "status": "indexed",
            "file_hash": "hash-extra",
            "pinned_node_ids": [],
        }
    ]
    llm_resp = {
        "map_to_existing": [
            {
                "document_id": "doc-extra",
                "node_ids": ["bbbbbbbb_arrays"],
                "reason": "Covers arrays only",
            }
        ],
        "new_nodes": [],
    }

    state = _setup_sync_mocks(
        monkeypatch,
        existing_nodes,
        docs,
        completed_tasks={"bbbbbbbb_intro-task-1": True},
        llm_response=llm_resp,
    )
    create_tasks_called: list[Any] = []
    monkeypatch.setattr(
        DatabaseService,
        "create_tasks",
        staticmethod(lambda rows: create_tasks_called.append(rows) or True),
    )

    result = roadmap_pipeline.sync_group_roadmap(group_id, "user-1")
    assert result["synced"] is True
    assert create_tasks_called == []
    assert "bbbbbbbb_intro" not in result["updated_nodes"]
    assert "bbbbbbbb_intro" not in state["grounding_updates"]
    assert "bbbbbbbb_arrays" in result["updated_nodes"]
    assert state["grounding_updates"]["bbbbbbbb_arrays"] == "update_available"


def test_regenerate_node_tasks_resets_stale_progress_and_respects_preserve_completed(monkeypatch):
    group_id = "cccccccc-1111-2222-3333-444444444444"
    node_id = "cccccccc_stack"
    node = {
        "id": node_id,
        "group_id": group_id,
        "label": "Stack",
        "description": "LIFO structure",
        "socratic_profile": {"has_coding": False, "expected_task_types": ["theory", "quiz"]},
    }
    existing_tasks = [
        {"id": f"{node_id}-task-1", "node_id": node_id, "task_type": "theory", "content": {"markdownContent": "Old"}},
        {"id": f"{node_id}-task-2", "node_id": node_id, "task_type": "quiz", "content": {"questions": []}},
    ]
    user_progress_store = {
        "user_id": "u-1",
        "completed_tasks": {f"{node_id}-task-1": True, f"{node_id}-task-2": True},
        "quiz_answers": {f"{node_id}-task-2": {"selectedOption": "A", "isSubmitted": True}},
        "code_drafts": {},
    }

    monkeypatch.setattr(DatabaseService, "get_group_by_id", staticmethod(lambda gid: {"id": gid, "name": "DSA"}))
    monkeypatch.setattr(DatabaseService, "get_roadmap_node_by_id", staticmethod(lambda nid: node))
    monkeypatch.setattr(DatabaseService, "get_tasks_by_node_id", staticmethod(lambda nid: list(existing_tasks)))
    monkeypatch.setattr(DatabaseService, "get_documents_by_group", staticmethod(lambda gid: []))
    monkeypatch.setattr(DatabaseService, "get_user_progress", staticmethod(lambda uid: dict(user_progress_store)))
    monkeypatch.setattr(DatabaseService, "create_tasks", staticmethod(lambda rows: True))
    monkeypatch.setattr(DatabaseService, "bulk_update_nodes_grounding", staticmethod(lambda *a, **k: 1))
    monkeypatch.setattr(roadmap_pipeline, "embed_batch", lambda texts: [[0.1] * 4 for _ in texts])
    monkeypatch.setattr(DatabaseService, "match_group_chunks", staticmethod(lambda *a, **k: []))

    reset_calls: list[tuple[str, list[str]]] = []
    monkeypatch.setattr(
        DatabaseService,
        "reset_tasks_progress",
        staticmethod(lambda uid, tids: reset_calls.append((uid, list(tids))) or True),
    )

    async def _fake_acall_json(sys_prompt, user_prompt, **_kwargs):
        if "Quiz" in sys_prompt:
            return {
                "title": "New Quiz",
                "questions": [
                    {
                        "question": "New Q?",
                        "options": [
                            {"id": "A", "text": "Yes", "isCorrect": True},
                            {"id": "B", "text": "No", "isCorrect": False},
                        ],
                        "explanation": "Because",
                    }
                ],
            }
        return {"title": "New Theory", "markdownContent": "## New", "keyTakeaways": ["A"]}

    monkeypatch.setattr(roadmap_pipeline, "acall_llm_json", _fake_acall_json)

    # 1) preserve_completed=True skips overwriting completed tasks
    res_preserved = roadmap_pipeline.generate_node_tasks(
        group_id, node_id, force=True, user_id="u-1", preserve_completed=True
    )
    assert reset_calls == []
    assert res_preserved["nodeId"] == node_id

    # 2) Explicit force regeneration without preserve_completed resets stale progress for overwritten tasks
    roadmap_pipeline.generate_node_tasks(
        group_id, node_id, force=True, user_id="u-1", preserve_completed=False
    )
    assert len(reset_calls) == 1
    assert reset_calls[0][0] == "u-1"
    assert set(reset_calls[0][1]) == {f"{node_id}-task-1", f"{node_id}-task-2"}



