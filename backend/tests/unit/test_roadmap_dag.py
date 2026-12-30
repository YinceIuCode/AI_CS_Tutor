from unittest.mock import patch

from services.rag.roadmap_pipeline import (
    _PREFETCHING_NODES,
    _normalize_generated_nodes,
    bump_group_generation_epoch,
    compute_bfs_prefetch_order,
    evaluate_group_grounding,
    evaluate_roadmap_completion,
    generate_node_tasks,
    get_group_generation_epoch,
    postprocess_tiered_dag,
    schedule_node_prefetch,
)


def test_postprocess_enforces_strict_tree_and_removes_reverse_edges():
    nodes = [
        {"id": "n4", "label": "x86", "prerequisites": ["n3"], "socratic_profile": {"tier": 4}},
        {"id": "n1", "label": "Phần cứng", "prerequisites": ["n4"], "socratic_profile": {"tier": 1}},
        {"id": "n2a", "label": "Số nguyên", "prerequisites": ["n2b"], "socratic_profile": {"tier": 2}},
        {"id": "n2b", "label": "Mạch số", "prerequisites": ["n1"], "socratic_profile": {"tier": 2}},
        {"id": "n3", "label": "Bộ xử lý", "prerequisites": ["n2a", "n2b"], "socratic_profile": {"tier": 3}},
    ]

    result = postprocess_tiered_dag(nodes)
    by_id = {n["id"]: n for n in result}

    assert [n["id"] for n in result] == ["n1", "n2a", "n2b", "n3", "n4"]
    assert by_id["n1"]["prerequisites"] == []
    assert by_id["n2a"]["prerequisites"] == ["n1"]
    assert by_id["n2b"]["prerequisites"] == ["n1"]
    assert len(by_id["n3"]["prerequisites"]) == 1
    assert by_id["n3"]["prerequisites"] == ["n2b"]
    assert by_id["n4"]["prerequisites"] == ["n3"]
    assert set(compute_bfs_prefetch_order(result, "n1")) == {"n2a", "n2b", "n3", "n4"}


def test_postprocess_keeps_single_nearest_parent_and_zero_cycles():
    nodes = [
        {"id": "A", "label": "Root", "prerequisites": [], "socratic_profile": {"tier": 1}},
        {"id": "B", "label": "Tier2", "prerequisites": ["A"], "socratic_profile": {"tier": 2}},
        {"id": "C", "label": "Tier3", "prerequisites": ["A", "B"], "socratic_profile": {"tier": 3}},
        {"id": "D", "label": "Tier4", "prerequisites": ["A", "B", "C"], "socratic_profile": {"tier": 4}},
    ]

    result = postprocess_tiered_dag(nodes)
    by_id = {n["id"]: n for n in result}

    assert by_id["A"]["prerequisites"] == []
    assert by_id["B"]["prerequisites"] == ["A"]
    assert by_id["C"]["prerequisites"] == ["B"]
    assert by_id["D"]["prerequisites"] == ["C"]


def test_postprocess_reduces_multi_parents_to_single_highest_tier_parent():
    nodes = [
        {"id": "t1", "label": "Root", "prerequisites": [], "socratic_profile": {"tier": 1}},
        {"id": "t2a", "label": "Num", "prerequisites": ["t1"], "socratic_profile": {"tier": 2}},
        {"id": "t2b", "label": "Logic", "prerequisites": ["t1"], "socratic_profile": {"tier": 2}},
        {"id": "t2c", "label": "Mem", "prerequisites": ["t1"], "socratic_profile": {"tier": 2}},
        {
            "id": "t3",
            "label": "CPU",
            "prerequisites": ["t2a", "t2b", "t2c"],
            "socratic_profile": {"tier": 3},
        },
    ]

    result = postprocess_tiered_dag(nodes)
    by_id = {n["id"]: n for n in result}

    assert by_id["t3"]["prerequisites"] == ["t2c"]
    assert all(
        (n["id"] == "t1" and len(n["prerequisites"]) == 0)
        or (n["id"] != "t1" and len(n["prerequisites"]) == 1)
        for n in result
    )


def test_normalize_maps_source_doc_indices_and_grounds_indexed_docs():
    gid = "12345678-1234-1234-1234-1234567890ab"
    docs = [
        {"name": "Bai00_Phan cung.pdf", "file_hash": "hash0", "chunks_count": 12, "status": "indexed"},
        {"name": "Bai02_So nguyen.pdf", "file_hash": "hash2", "chunks_count": 18, "status": "indexed"},
        {"name": "Bai05_LEGv8.pdf", "file_hash": "hash5", "chunks_count": 0, "status": "reading"},
    ]
    raw_nodes = [
        {
            "slug": "phan-cung",
            "label": "Phần cứng máy tính",
            "tier": 1,
            "source_doc_indices": [1],
            "prerequisites": [],
            "target_complexity": "O(N^2)",
        },
        {
            "slug": "so-nguyen",
            "label": "Biểu diễn số nguyên",
            "tier": 2,
            "source_doc_indices": [2],
            "prerequisites": ["phan-cung"],
            "target_complexity": "Nền tảng",
        },
        {
            "slug": "legv8",
            "label": "Kiến trúc LEGv8",
            "tier": 3,
            "source_doc_indices": [3],
            "prerequisites": ["phan-cung", "so-nguyen"],
            "target_complexity": "Trung bình",
        },
    ]

    normalized = _normalize_generated_nodes(raw_nodes, gid, "Hệ thống máy tính", docs, "Phần cứng")
    assert normalized[0]["target_complexity"] == "Beginner"
    assert normalized[1]["target_complexity"] == "Beginner"
    assert normalized[2]["target_complexity"] == "Intermediate"
    assert normalized[0]["socratic_profile"]["source_file_hashes"] == ["hash0"]
    assert normalized[2]["prerequisites"] == [normalized[1]["id"]]

    captured_updates: dict[str, str] = {}
    with (
        patch("services.rag.roadmap_pipeline.DatabaseService.get_roadmap_nodes_by_group", return_value=normalized),
        patch("services.rag.roadmap_pipeline.DatabaseService.get_documents_by_group", return_value=docs),
        patch("services.rag.roadmap_pipeline.embed_batch", return_value=[[0.1] * 4 for _ in normalized]),
        patch(
            "services.rag.roadmap_pipeline.DatabaseService.match_group_chunks",
            side_effect=lambda **kw: (
                [{"content": "Matched slide chunk", "similarity": 0.82}]
                if kw.get("node_id") in {normalized[0]["id"], normalized[1]["id"]}
                else []
            ),
        ),
        patch(
            "services.rag.roadmap_pipeline.DatabaseService.bulk_update_nodes_grounding",
            side_effect=lambda _gid, updates: captured_updates.update(updates),
        ),
    ):
        updates = evaluate_group_grounding(gid)

    assert updates[normalized[0]["id"]] == "grounded"
    assert updates[normalized[1]["id"]] == "grounded"
    assert updates[normalized[2]["id"]] == "ungrounded"


def test_postprocess_eliminates_isolated_nodes_and_enforces_single_root():
    nodes = [
        {"id": "n1", "label": "Phần cứng", "prerequisites": [], "socratic_profile": {"tier": 1}},
        {"id": "n2", "label": "Số nguyên", "prerequisites": [], "socratic_profile": {"tier": 1}},
        {"id": "n3", "label": "Bộ xử lý", "prerequisites": ["n1"], "socratic_profile": {"tier": 3}},
    ]

    result = postprocess_tiered_dag(nodes)
    by_id = {n["id"]: n for n in result}

    assert by_id["n1"]["prerequisites"] == []
    assert by_id["n2"]["prerequisites"] == ["n1"]
    assert by_id["n2"]["socratic_profile"]["tier"] == 2
    assert all(
        n["id"] == "n1" or len(n["prerequisites"]) >= 1
        for n in result
    )


def test_two_task_theory_node_completes_and_unlocks_child():
    nodes = [
        {
            "id": "n1",
            "prerequisites": [],
            "tasks": [
                {"id": "n1-task-1", "type": "theory"},
                {"id": "n1-task-2", "type": "quiz"},
            ],
        },
        {
            "id": "n2",
            "prerequisites": ["n1"],
            "tasks": [],
        },
    ]

    partial = evaluate_roadmap_completion(nodes, {"n1-task-1": True})
    assert partial[0]["status"] == "current"
    assert partial[0]["completedTasks"] == 1
    assert partial[0]["totalTasks"] == 2
    assert partial[1]["status"] == "locked"

    done = evaluate_roadmap_completion(nodes, {"n1-task-1": True, "n1-task-2": True})
    assert done[0]["status"] == "completed"
    assert done[0]["completedTasks"] == 2
    assert done[0]["totalTasks"] == 2
    assert done[1]["status"] == "current"
    assert done[1]["totalTasks"] == 0


def test_generate_node_tasks_reuses_two_existing_theory_quiz_tasks():
    gid = "12345678-1234-1234-1234-1234567890ab"
    existing_tasks = [
        {"id": "n1-task-1", "task_type": "theory", "title": "Theory"},
        {"id": "n1-task-2", "task_type": "quiz", "title": "Quiz"},
    ]
    with (
        patch(
            "services.rag.roadmap_pipeline.DatabaseService.get_roadmap_node_by_id",
            return_value={"id": "n1", "group_id": gid, "grounding_status": "grounded"},
        ),
        patch(
            "services.rag.roadmap_pipeline.DatabaseService.get_tasks_by_node_id",
            return_value=existing_tasks,
        ),
    ):
        res = generate_node_tasks(gid, "n1", force=False)

    assert res["source"] == "database"
    assert len(res["tasks"]) == 2


def test_schedule_node_prefetch_deduplicates_and_limits_to_two():
    gid = "12345678-1234-1234-1234-1234567890ab"
    _PREFETCHING_NODES.clear()
    enqueued: list[tuple[str, str]] = []

    with (
        patch(
            "services.rag.roadmap_pipeline.DatabaseService.get_tasks_by_node_id",
            side_effect=lambda nid: (
                [{"id": f"{nid}-task-1", "task_type": "theory"}, {"id": f"{nid}-task-2", "task_type": "quiz"}]
                if nid == "already-done"
                else []
            ),
        ),
        patch("services.rag.roadmap_pipeline._ensure_prefetch_worker"),
        patch(
            "services.rag.roadmap_pipeline._PREFETCH_QUEUE.put",
            side_effect=lambda item: enqueued.append(item),
        ),
    ):
        first = schedule_node_prefetch(gid, ["n1", "n1", "n2", "n3"])
        second = schedule_node_prefetch(gid, ["n1", "already-done"])

    assert first == ["n1", "n2"]
    assert second == []
    assert [item[:2] for item in enqueued] == [(gid, "n1"), (gid, "n2")]
    _PREFETCHING_NODES.clear()


def test_compute_bfs_prefetch_order_visits_children_level_by_level():
    nodes = [
        {"id": "n1", "prerequisites": []},
        {"id": "n2", "prerequisites": ["n1"]},
        {"id": "n3", "prerequisites": ["n1"]},
        {"id": "n4", "prerequisites": ["n2", "n3"]},
        {"id": "n5", "prerequisites": ["n4"]},
        {"id": "n6", "prerequisites": ["n4"]},
    ]
    assert compute_bfs_prefetch_order(nodes, "n1") == ["n2", "n3", "n4", "n5", "n6"]


def test_stale_group_epoch_cancels_background_prefetch_job():
    gid = "12345678-1234-1234-1234-1234567890ab"
    old_epoch = bump_group_generation_epoch(gid)
    new_epoch = bump_group_generation_epoch(gid)
    assert new_epoch == old_epoch + 1
    assert get_group_generation_epoch(gid) == new_epoch

    with patch("services.rag.roadmap_pipeline.DatabaseService.get_roadmap_node_by_id") as mock_get:
        res = generate_node_tasks(gid, "n2", force=False, expected_epoch=old_epoch)

    assert res["skipped"] is True
    assert res["source"] == "cancelled"
    mock_get.assert_not_called()


def test_get_task_detail_merges_conflicting_content_keys_safely():
    import json
    from modules.lecture.roadmap import get_task_detail

    fake_task = {
        "id": "063c43d7_node-task-2",
        "node_id": "063c43d7_node",
        "task_type": "quiz",
        "title": "DB Quiz Title",
        "description": "DB Quiz Description",
        "content": {
            "id": "inner-id",
            "title": "Inner LLM Title",
            "description": "Inner LLM Description",
            "type": "QUIZ",
            "questions": [
                {
                    "id": "q-1",
                    "question": "1 + 1 = ?",
                    "options": [
                        {"id": "A", "text": "2", "isCorrect": True},
                        {"id": "B", "text": "3", "isCorrect": False},
                    ],
                    "explanation": "Basic arithmetic",
                }
            ],
        },
    }

    with patch("modules.lecture.roadmap.DatabaseService.get_task_by_id", return_value=fake_task):
        response = get_task_detail(
            "063c43d7_node-task-2",
            current_user={"id": "user-1", "role": "student"},
        )

    assert response.status_code == 200
    body = json.loads(response.body.decode("utf-8"))
    payload = body.get("data") if isinstance(body.get("data"), dict) else body
    assert body["success"] is True
    assert payload["id"] == "063c43d7_node-task-2"
    assert payload["title"] == "DB Quiz Title"
    assert payload["description"] == "DB Quiz Description"
    assert payload["type"] == "quiz"
    assert "isCorrect" not in payload["questions"][0]["options"][0]
