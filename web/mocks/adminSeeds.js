import { MOCK_ROADMAP_NODES, MOCK_OOP_ROADMAP_NODES } from "@/mocks/roadmapData"
import { WORKSPACE_TASK_DETAILS } from "@/mocks/workspaceTasks"
import { DEMO_USERS } from "@/mocks/mockUsers"

export const DEMO_STUDENT_IDS = [
  "00000001-0000-4000-8000-000000000001",
  "user-demo-student-01",
]

export const DEMO_ADMIN_IDS = [
  "00000003-0000-4000-8000-000000000001",
  "00000001-0000-4000-8000-000000000003",
  "user-demo-admin-01",
]

export const LEGACY_TASK_ALIASES = {
  "sorting-algorithms": ["sorting-task-1", "sorting-task-2", "sorting-task-3"],
  "graph-algorithms": ["graph-task-1", "graph-task-2", "graph-task-3"],
  "binary-search-tree": ["bst-task-1", "bst-task-2", "bst-task-3"],
}

export const DEMO_SEED_DOC_UUIDS = {
  dsa: "00000005-0000-4000-8000-000000000001",
  oop: "00000005-0000-4000-8000-000000000002",
}

export function getInitialSeedForTable(tableName) {
  switch (tableName) {
    case "users":
      return DEMO_USERS.map((u) => ({
        id: u.id,
        email: u.email,
        full_name: u.fullName,
        password_hash: u.passwordHash,
        role: u.role,
        account_type: u.accountType,
        created_at: new Date(Date.now() - 86400000 * 7).toISOString(),
      }))

    case "knowledge_documents":
      return [
        {
          id: "doc-dsa-syllabus",
          course_code: "CS101",
          title: "CS101 - Data Structures & Algorithms (HCMUS)",
          file_name: "CS101_DSA_Syllabus_HCMUS.pdf",
          file_size: "2.4 MB",
          user_id: "user-demo-student-01",
          uploaded_by: "student@offbyone.demo",
          linked_nodes_count: 10,
          content: {
            totalPages: 48,
            primaryTopic: "Data Structures & Algorithms",
            status: "indexed",
          },
          created_at: new Date(Date.now() - 86400000 * 10).toISOString(),
        },
        {
          id: "doc-oop-syllabus",
          course_code: "CS102",
          title: "CS102 - Object-Oriented Programming with C++ (HCMUS)",
          file_name: "CS102_OOP_Cpp_Syllabus_HCMUS.pdf",
          file_size: "2.8 MB",
          user_id: "user-demo-student-01",
          uploaded_by: "student@offbyone.demo",
          linked_nodes_count: 5,
          content: {
            totalPages: 52,
            primaryTopic: "Object-Oriented Programming in Modern C++",
            status: "indexed",
          },
          created_at: new Date(Date.now() - 86400000 * 5).toISOString(),
        },
      ]

    case "roadmap_nodes": {
      const allNodes = []

      MOCK_ROADMAP_NODES.forEach((node, idx) => {
        allNodes.push({
          id: node.id,
          document_id: "doc-dsa-syllabus",
          short_code: node.shortCode,
          label: node.label,
          description: node.description,
          complexity: node.complexity || "O(1)",
          sequence_order: idx + 1,
          prerequisites: node.prerequisites || [],
          socratic_profile: node.socraticProfile || {
            conceptArchetype: node.label,
            difficulty: "intermediate",
          },
          created_at: new Date(Date.now() - 86400000 * (15 - idx)).toISOString(),
        })
      })

      MOCK_OOP_ROADMAP_NODES.forEach((node, idx) => {
        allNodes.push({
          id: node.id,
          document_id: "doc-oop-syllabus",
          short_code: node.shortCode,
          label: node.label,
          description: node.description,
          complexity: node.complexity || "O(1)",
          sequence_order: idx + 1,
          prerequisites: node.prerequisites || [],
          socratic_profile: {
            conceptArchetype: node.label,
            difficulty: idx === 0 ? "foundational" : idx < 3 ? "intermediate" : "advanced",
          },
          created_at: new Date(Date.now() - 86400000 * (8 - idx)).toISOString(),
        })
      })

      return allNodes
    }

    case "tasks": {
      const allTasks = []

      MOCK_ROADMAP_NODES.forEach((node) => {
        ;(node.tasks || []).forEach((t, tIdx) => {
          const detail = WORKSPACE_TASK_DETAILS[node.id]?.[t.id] || {}
          allTasks.push({
            id: t.id,
            node_id: node.id,
            document_id: "doc-dsa-syllabus",
            task_type: t.type || detail.type || "theory",
            title: t.title || detail.headerTitle || "Task",
            description: t.description || detail.summaryLead || "",
            sequence_order: tIdx + 1,
            content: detail,
            created_at: new Date(Date.now() - 86400000 * 5).toISOString(),
          })
        })
      })

      MOCK_OOP_ROADMAP_NODES.forEach((node) => {
        ;(node.tasks || []).forEach((t, tIdx) => {
          const detail = WORKSPACE_TASK_DETAILS[node.id]?.[t.id] || {}
          allTasks.push({
            id: t.id,
            node_id: node.id,
            document_id: "doc-oop-syllabus",
            task_type: t.type || detail.type || "theory",
            title: t.title || detail.headerTitle || "Task",
            description: t.description || detail.summaryLead || "",
            sequence_order: tIdx + 1,
            content: detail,
            created_at: new Date(Date.now() - 86400000 * 4).toISOString(),
          })
        })
      })

      return allTasks
    }

    case "user_progress":
      return [
        {
          id: "prog-student-01",
          user_id: "user-demo-student-01",
          completed_tasks: {
            "dsa-foundations-task-1": true,
            "dsa-foundations-task-2": true,
            "dsa-foundations-task-3": true,
            "complexity-analysis-task-1": true,
            "complexity-analysis-task-2": true,
            "avl-tree-task-1": true,
            "oop-classes-encapsulation-task-1": true,
            "oop-classes-encapsulation-task-2": true,
            "oop-classes-encapsulation-task-3": true,
            "oop-constructors-raii-task-1": true,
            "oop-constructors-raii-task-2": true,
          },
          quiz_answers: {
            "avl-tree-task-2": { selectedOption: "A" },
            "oop-classes-encapsulation-task-2": { selectedOption: "B", isSubmitted: true },
            "oop-constructors-raii-task-2": { selectedOption: "A", isSubmitted: true },
          },
          code_drafts: {
            "oop-constructors-raii-task-3": `#include <iostream>
#include <algorithm>
using namespace std;

class IntArray {
private:
    int* data;
    size_t size;
public:
    IntArray(size_t s) : size(s), data(new int[s]()) {}
    ~IntArray() { delete[] data; }

    IntArray(const IntArray& other) : size(other.size) {
        data = new int[other.size];
        std::copy(other.data, other.data + other.size, data);
    }

    IntArray& operator=(const IntArray& other) {
        if (this != &other) {
            delete[] data;
            size = other.size;
            data = new int[other.size];
            std::copy(other.data, other.data + other.size, data);
        }
        return *this;
    }
};

int main() {
    std::cout << "IntArray Rule of Three verification draft" << std::endl;
    return 0;
}`,
          },
          hints_remaining: 3,
          updated_at: new Date().toISOString(),
        },
        {
          id: "prog-tutor-01",
          user_id: "user-demo-tutor-01",
          completed_tasks: {
            "dsa-foundations-task-1": true,
            "dsa-foundations-task-2": true,
            "dsa-foundations-task-3": true,
            "complexity-analysis-task-1": true,
            "complexity-analysis-task-2": true,
            "complexity-analysis-task-3": true,
            "avl-tree-task-1": true,
            "avl-tree-task-2": true,
            "avl-tree-task-3": true,
            "oop-classes-encapsulation-task-1": true,
            "oop-classes-encapsulation-task-2": true,
            "oop-classes-encapsulation-task-3": true,
            "oop-constructors-raii-task-1": true,
            "oop-constructors-raii-task-2": true,
            "oop-constructors-raii-task-3": true,
            "oop-operator-overloading-task-1": true,
            "oop-operator-overloading-task-2": true,
            "oop-operator-overloading-task-3": true,
          },
          quiz_answers: {},
          code_drafts: {},
          hints_remaining: 10,
          updated_at: new Date().toISOString(),
        },
      ]

    case "code_submissions":
      return [
        {
          id: "sub-1001",
          user_id: "user-demo-student-01",
          task_id: "avl-tree-task-3",
          node_id: "avl-tree",
          document_id: "doc-dsa-syllabus",
          language: "C++",
          code: `#include <iostream>\n\nstruct Node {\n    int key;\n    Node *left, *right;\n    int height;\n};\n\nint getHeight(Node* N) {\n    return N ? N->height : 0;\n}\n\nint main() {\n    std::cout << "All AVL balance invariants passed!" << std::endl;\n    return 0;\n}`,
          status: "success",
          runtime_ms: 14,
          memory_mb: "3.2 MB",
          stdout: "Test 1 Passed: [10, 20, 30] -> Rotated Left (Root 20)\nTest 2 Passed: Height diff balanced (BF = 0)\nExecution complete.",
          stderr: "",
          test_results: [
            { id: 1, label: "Ascending sequence triggers Left Rotation", passed: true },
            { id: 2, label: "Height delta <= 1 across all subtrees", passed: true },
          ],
          created_at: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
        },
        {
          id: "sub-1002",
          user_id: "user-demo-student-01",
          task_id: "avl-tree-task-3",
          node_id: "avl-tree",
          document_id: "doc-dsa-syllabus",
          language: "C++",
          code: `#include <iostream>\n\nint main() {\n    int bf = 3;\n    if (bf > 1) return 1;\n    return 0;\n}`,
          status: "runtime_error",
          runtime_ms: 8,
          memory_mb: "2.1 MB",
          stdout: "Assertion failed: balance_factor <= 1",
          stderr: "SIGABRT: Program aborted at line 7 in main.cpp",
          test_results: [
            { id: 1, label: "Ascending sequence triggers Left Rotation", passed: false },
          ],
          created_at: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
        },
        {
          id: "sub-1003",
          user_id: "user-demo-tutor-01",
          task_id: "complexity-analysis-task-3",
          node_id: "complexity-analysis",
          document_id: "doc-dsa-syllabus",
          language: "C++",
          code: `#include <iostream>\n#include <vector>\n\nint maxSubArray(std::vector<int>& nums) {\n    int cur = 0, best = nums[0];\n    for (int x : nums) {\n        cur = std::max(x, cur + x);\n        best = std::max(best, cur);\n    }\n    return best;\n}\n\nint main() {\n    std::cout << "Kadane linear runtime verified!" << std::endl;\n    return 0;\n}`,
          status: "success",
          runtime_ms: 11,
          memory_mb: "2.8 MB",
          stdout: "All 5 test cases optimal O(N) verified.",
          stderr: "",
          test_results: [
            { id: 1, label: "Linear pass test", passed: true },
          ],
          created_at: new Date(Date.now() - 1000 * 60 * 300).toISOString(),
        },
      ]

    default:
      return []
  }
}

const BUGGY_AVL_STARTER_CODE = `#include <iostream>
#include <algorithm>

struct Node {
    int key;
    Node *left = nullptr;
    Node *right = nullptr;
    int height = 1;
};

int getHeight(Node *N) {
    return N->height;
}

int getBalanceFactor(Node *N) {
    return getHeight(N->left) - getHeight(N->right);
}

Node* rightRotate(Node *y) {
    Node *x = y->left;
    Node *T2 = x->right;
    x->right = y;
    y->left = T2;
    y->height = std::max(getHeight(y->left), getHeight(y->right)) + 1;
    x->height = std::max(getHeight(x->left), getHeight(x->right)) + 1;
    return x;
}

int main() {
    Node* root = nullptr;
    std::cout << "Testing AVL height with root: " << getHeight(root) << std::endl;
    return 0;
}`

export function buildDemoPresetData(presetId) {
  const completedTasks = {}
  const quizAnswers = {}
  const codeDrafts = {}
  let hintsRemainingNumber = 3
  let hintsRemainingMap = {}
  let roadmapFlowState = "ready"
  let fileName = "CS101_DSA_Syllabus_HCMUS.pdf"
  let message = ""

  if (presetId === "empty") {
    roadmapFlowState = "empty"
    fileName = ""
    message = "Preset 1 Applied: Empty State (0% - Ready for Syllabus Upload demo)."
  } else if (presetId === "mid_course") {
    const fullCompletedNodeIds = [
      "dsa-foundations",
      "arrays-strings",
      "linked-list",
      "trees",
      "binary-search-tree",
    ]
    fullCompletedNodeIds.forEach((nodeId) => {
      const nodeObj = MOCK_ROADMAP_NODES.find((n) => n.id === nodeId)
      if (nodeObj && Array.isArray(nodeObj.tasks)) {
        nodeObj.tasks.forEach((t) => {
          completedTasks[t.id] = true
          if (t.type === "quiz") {
            quizAnswers[t.id] = { selectedOption: "A", isSubmitted: true }
          }
        })
      }
      completedTasks[`${nodeId}-task-1`] = true
      completedTasks[`${nodeId}-task-2`] = true
      completedTasks[`${nodeId}-task-3`] = true
      quizAnswers[`${nodeId}-task-2`] = { selectedOption: "A", isSubmitted: true }
    })

    ;(LEGACY_TASK_ALIASES["binary-search-tree"] || []).forEach((id) => {
      completedTasks[id] = true
    })

    ;["complexity-analysis", "stack-queue", "avl-tree"].forEach((nodeId) => {
      completedTasks[`${nodeId}-task-1`] = true
      completedTasks[`${nodeId}-task-2`] = true
      quizAnswers[`${nodeId}-task-2`] = { selectedOption: "A", isSubmitted: true }
    })

    codeDrafts["avl-tree-task-3"] = {
      code: BUGGY_AVL_STARTER_CODE,
      language: "cpp",
      isSubmitted: false,
    }

    hintsRemainingNumber = 2
    hintsRemainingMap = { "avl-tree-task-3": 2 }
    message =
      "Preset 2 Applied: Mid-Course Demo (67% - 8/10 nodes reached, AVL Tree Nullptr Bug active, 2/3 Socratic hints remaining)."
  } else if (presetId === "mastery") {
    MOCK_ROADMAP_NODES.forEach((node) => {
      ;(node.tasks || []).forEach((t) => {
        completedTasks[t.id] = true
        if (t.type === "quiz") {
          quizAnswers[t.id] = { selectedOption: "A", isSubmitted: true }
        }
      })
      completedTasks[`${node.id}-task-1`] = true
      completedTasks[`${node.id}-task-2`] = true
      completedTasks[`${node.id}-task-3`] = true
      quizAnswers[`${node.id}-task-2`] = { selectedOption: "A", isSubmitted: true }
    })

    Object.entries(LEGACY_TASK_ALIASES).forEach(([nodeId, aliases]) => {
      const allIds = [
        ...aliases,
        `${nodeId}-task-1`,
        `${nodeId}-task-2`,
        `${nodeId}-task-3`,
      ]
      allIds.forEach((tId) => {
        completedTasks[tId] = true
        if (tId.endsWith("-2")) {
          quizAnswers[tId] = { selectedOption: "A", isSubmitted: true }
        }
      })
    })

    message = "Preset 3 Applied: Full Mastery (100% - 10/10 Nodes and 30/30 Tasks completed)."
  }

  return {
    completedTasks,
    quizAnswers,
    codeDrafts,
    hintsRemainingNumber,
    hintsRemainingMap,
    roadmapFlowState,
    fileName,
    fileSize: fileName ? "2.4 MB" : "",
    message,
  }
}
