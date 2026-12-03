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


