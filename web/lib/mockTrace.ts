import type { ExecutionTrace } from "./visualizerTypes"

export const MOCK_TRACE: ExecutionTrace = {
  totalSteps: 9,
  durationMs: 14,
  steps: [
    {
      stepIndex: 0,
      line: 1,
      event: "call",
      funcName: "main",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 1,
          isActive: true,
          locals: {
            root: { value: "nullptr", refId: null },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "0" },
      },
      heap: [],
      stdout: "",
      stderr: "",
    },
    {
      stepIndex: 1,
      line: 4,
      event: "call",
      funcName: "TreeNode::__init__",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 12,
          isActive: false,
          locals: {
            root: { value: "nullptr", refId: null },
          },
        },
        {
          id: "f-init-1",
          name: "TreeNode::__init__",
          line: 4,
          isActive: true,
          locals: {
            self: { value: "o1", refId: "o1" },
            val: { value: "10" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "1" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          changed: true,
          fields: {
            val: { value: "10" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout: "Alloc TreeNode(10) -> o1\n",
      stderr: "",
    },
    {
      stepIndex: 2,
      line: 12,
      event: "return",
      funcName: "main",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 12,
          isActive: true,
          locals: {
            root: { value: "o1", refId: "o1" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "1" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          fields: {
            val: { value: "10" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout: "Alloc TreeNode(10) -> o1\n",
      stderr: "",
    },
    {
      stepIndex: 3,
      line: 14,
      event: "call",
      funcName: "insert",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 14,
          isActive: false,
          locals: {
            root: { value: "o1", refId: "o1" },
          },
        },
        {
          id: "f-ins-1",
          name: "insert",
          line: 7,
          isActive: true,
          locals: {
            node: { value: "o1", refId: "o1" },
            key: { value: "5" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "1" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          fields: {
            val: { value: "10" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout: "Alloc TreeNode(10) -> o1\nInsert(5): 5 < 10 -> go left\n",
      stderr: "",
    },
    {
      stepIndex: 4,
      line: 8,
      event: "line",
      funcName: "insert",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 14,
          isActive: false,
          locals: {
            root: { value: "o1", refId: "o1" },
          },
        },
        {
          id: "f-ins-1",
          name: "insert",
          line: 8,
          isActive: true,
          locals: {
            node: { value: "o1", refId: "o1" },
            key: { value: "5" },
            created: { value: "o2", refId: "o2" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "2" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          changed: true,
          fields: {
            val: { value: "10" },
            left: { value: "o2", refId: "o2" },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o2",
          type: "TreeNode",
          changed: true,
          fields: {
            val: { value: "5" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout:
        "Alloc TreeNode(10) -> o1\nInsert(5): 5 < 10 -> go left\nLinked o1.left = o2 (val=5)\n",
      stderr: "",
    },
    {
      stepIndex: 5,
      line: 15,
      event: "call",
      funcName: "insert",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 15,
          isActive: false,
          locals: {
            root: { value: "o1", refId: "o1" },
          },
        },
        {
          id: "f-ins-2",
          name: "insert",
          line: 9,
          isActive: true,
          locals: {
            node: { value: "o1", refId: "o1" },
            key: { value: "18" },
            created: { value: "o3", refId: "o3" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "3" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          changed: true,
          fields: {
            val: { value: "10" },
            left: { value: "o2", refId: "o2" },
            right: { value: "o3", refId: "o3" },
          },
        },
        {
          id: "o2",
          type: "TreeNode",
          fields: {
            val: { value: "5" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o3",
          type: "TreeNode",
          changed: true,
          fields: {
            val: { value: "18" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout:
        "Alloc TreeNode(10) -> o1\nInsert(5): 5 < 10 -> go left\nLinked o1.left = o2 (val=5)\nLinked o1.right = o3 (val=18)\n",
      stderr: "",
    },
    {
      stepIndex: 6,
      line: 16,
      event: "call",
      funcName: "insert",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 16,
          isActive: false,
          locals: {
            root: { value: "o1", refId: "o1" },
          },
        },
        {
          id: "f-ins-3",
          name: "insert",
          line: 7,
          isActive: false,
          locals: {
            node: { value: "o1", refId: "o1" },
            key: { value: "14" },
          },
        },
        {
          id: "f-ins-4",
          name: "insert",
          line: 8,
          isActive: true,
          locals: {
            node: { value: "o3", refId: "o3" },
            key: { value: "14" },
            created: { value: "o4", refId: "o4" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "4" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          fields: {
            val: { value: "10" },
            left: { value: "o2", refId: "o2" },
            right: { value: "o3", refId: "o3" },
          },
        },
        {
          id: "o2",
          type: "TreeNode",
          fields: {
            val: { value: "5" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o3",
          type: "TreeNode",
          changed: true,
          fields: {
            val: { value: "18" },
            left: { value: "o4", refId: "o4" },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o4",
          type: "TreeNode",
          changed: true,
          fields: {
            val: { value: "14" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout:
        "Alloc TreeNode(10) -> o1\nInsert(5): 5 < 10 -> go left\nLinked o1.left = o2 (val=5)\nLinked o1.right = o3 (val=18)\nLinked o3.left = o4 (val=14)\n",
      stderr: "",
    },
    {
      stepIndex: 7,
      line: 18,
      event: "line",
      funcName: "inorder",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 18,
          isActive: false,
          locals: {
            root: { value: "o1", refId: "o1" },
          },
        },
        {
          id: "f-in-1",
          name: "inorder",
          line: 18,
          isActive: true,
          locals: {
            cur: { value: "o2", refId: "o2" },
            visited: { value: "[5, 10, 14, 18]" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "4" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          fields: {
            val: { value: "10" },
            left: { value: "o2", refId: "o2" },
            right: { value: "o3", refId: "o3" },
          },
        },
        {
          id: "o2",
          type: "TreeNode",
          changed: true,
          fields: {
            val: { value: "5" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o3",
          type: "TreeNode",
          fields: {
            val: { value: "18" },
            left: { value: "o4", refId: "o4" },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o4",
          type: "TreeNode",
          fields: {
            val: { value: "14" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout:
        "Alloc TreeNode(10) -> o1\nInsert(5): 5 < 10 -> go left\nLinked o1.left = o2 (val=5)\nLinked o1.right = o3 (val=18)\nLinked o3.left = o4 (val=14)\nInorder: 5 10 14 18\n",
      stderr: "",
    },
    {
      stepIndex: 8,
      line: 20,
      event: "return",
      funcName: "main",
      stack: [
        {
          id: "f-main",
          name: "main",
          line: 20,
          isActive: true,
          locals: {
            root: { value: "o1", refId: "o1" },
            exitCode: { value: "0" },
          },
        },
      ],
      globals: {
        NODE_COUNT: { value: "4" },
      },
      heap: [
        {
          id: "o1",
          type: "TreeNode",
          label: "root",
          fields: {
            val: { value: "10" },
            left: { value: "o2", refId: "o2" },
            right: { value: "o3", refId: "o3" },
          },
        },
        {
          id: "o2",
          type: "TreeNode",
          fields: {
            val: { value: "5" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o3",
          type: "TreeNode",
          fields: {
            val: { value: "18" },
            left: { value: "o4", refId: "o4" },
            right: { value: "nullptr", refId: null },
          },
        },
        {
          id: "o4",
          type: "TreeNode",
          fields: {
            val: { value: "14" },
            left: { value: "nullptr", refId: null },
            right: { value: "nullptr", refId: null },
          },
        },
      ],
      stdout:
        "Alloc TreeNode(10) -> o1\nInsert(5): 5 < 10 -> go left\nLinked o1.left = o2 (val=5)\nLinked o1.right = o3 (val=18)\nLinked o3.left = o4 (val=14)\nInorder: 5 10 14 18\nDone (4 nodes allocated)\n",
      stderr: "",
    },
  ],
}
