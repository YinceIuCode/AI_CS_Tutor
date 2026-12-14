import { Position, type Edge, type Node } from "@xyflow/react"

const NODE_WIDTH = 188
const NODE_HEIGHT = 172

interface TrackSlot {
  col: number
  row: number
}

const PLANAR_TRACK_SLOTS: Record<string, TrackSlot> = {
  "dsa-foundations": { col: 0, row: 1 },
  "linked-list": { col: 1, row: 0 },
  "arrays-strings": { col: 1, row: 1 },
  "complexity-analysis": { col: 1, row: 2 },
  trees: { col: 2, row: 0 },
  "stack-queue": { col: 2, row: 1 },
  "sorting-algorithms": { col: 2, row: 2 },
  "binary-search-tree": { col: 3, row: 0 },
  "graph-algorithms": { col: 3, row: 1 },
  "avl-tree": { col: 4, row: 0 },
}

const PLANAR_OOP_TRACK_SLOTS: Record<string, TrackSlot> = {
  "oop-classes-encapsulation": { col: 0, row: 1 },
  "oop-constructors-raii": { col: 1, row: 1 },
  "oop-operator-overloading": { col: 2, row: 1 },
  "oop-inheritance-polymorphism": { col: 3, row: 1 },
  "oop-templates-smart-pointers": { col: 4, row: 1 },
}

const COLUMN_STEP_X = 252
const ROW_STEP_Y = 236

type EdgeVisualState = "completed" | "active" | "locked"

export interface LayoutRoadmapOptions {
  direction?: "LR" | "TB"
  selectedNodeId?: string | null
}

export function isCapstoneRoadmapNode(node: any): boolean {
  if (!node || typeof node !== "object") return false
  const profile = node.socratic_profile || node.socraticProfile || {}
  if (Boolean(node.is_capstone || node.isCapstone || profile.is_capstone || profile.isCapstone)) {
    return true
  }
  const nodeType = String(
    node.node_type || node.nodeType || profile.node_type || profile.nodeType || ""
  ).toLowerCase()
  return nodeType === "capstone"
}

function resolveEdgeState(sourceStatus?: string, targetStatus?: string): EdgeVisualState {
  if (sourceStatus === "completed" && targetStatus === "completed") {
    return "completed"
  }
  if (
    (sourceStatus === "completed" && targetStatus === "current") ||
    (sourceStatus === "current" && targetStatus === "current")
  ) {
    return "active"
  }
  return "locked"
}

function computeHierarchicalTreeLayout(
  roadmapNodes: any[],
  isHorizontal: boolean
): {
  positions: Map<string, { x: number; y: number }>
  displayShortCodeById: Map<string, string>
} {
  const positions = new Map<string, { x: number; y: number }>()
  const displayShortCodeById = new Map<string, string>()
  if (!roadmapNodes.length) {
    return { positions, displayShortCodeById }
  }

  const nodeIds = new Set<string>(roadmapNodes.map((n) => n.id))
  const indexById = new Map<string, number>()
  roadmapNodes.forEach((n, i) => indexById.set(n.id, i))

  const getNodeOrder = (n: any): number => {
    const sc = parseInt(String(n?.shortCode || ""), 10)
    if (!Number.isNaN(sc)) return sc
    if (typeof n?.sequenceOrder === "number" && Number.isFinite(n.sequenceOrder)) {
      return n.sequenceOrder
    }
    return indexById.get(n?.id) ?? 0
  }

  const regularNodes = roadmapNodes.filter((n) => !isCapstoneRoadmapNode(n))
  const capstoneNodes = roadmapNodes.filter((n) => isCapstoneRoadmapNode(n))
  const regularIds = new Set<string>(regularNodes.map((n) => n.id))

  const primaryRoot =
    regularNodes.find((n) => {
      const prereqs: string[] = Array.isArray(n.prerequisites) ? n.prerequisites : []
      return prereqs.filter((p) => p !== n.id && regularIds.has(p)).length === 0
    }) ||
    regularNodes[0] ||
    roadmapNodes[0]

  const childrenMap = new Map<string, any[]>()
  regularNodes.forEach((n) => childrenMap.set(n.id, []))

  const parentOf = new Map<string, string | null>()
  parentOf.set(primaryRoot.id, null)

  regularNodes.forEach((n) => {
    if (n.id === primaryRoot.id) return
    const prereqs: string[] = Array.isArray(n.prerequisites) ? n.prerequisites : []
    const valid = prereqs.filter((p) => p !== n.id && regularIds.has(p))
    const chosenParent = valid.length > 0 ? valid[0] : primaryRoot.id
    parentOf.set(n.id, chosenParent)
    const siblings = childrenMap.get(chosenParent) || []
    siblings.push(n)
    childrenMap.set(chosenParent, siblings)
  })

  childrenMap.forEach((children) => {
    children.sort((a, b) => getNodeOrder(a) - getNodeOrder(b))
  })

  const colById = new Map<string, number>()
  const rowById = new Map<string, number>()
  const visited = new Set<string>()
  let leafCursor = 0

  const assignSubtree = (nodeId: string, depth: number): number => {
    visited.add(nodeId)
    colById.set(nodeId, depth)
    const children = (childrenMap.get(nodeId) || []).filter((c) => !visited.has(c.id))
    if (children.length === 0) {
      const row = leafCursor
      leafCursor += 1
      rowById.set(nodeId, row)
      return row
    }
    const childRows = children.map((c) => assignSubtree(c.id, depth + 1))
    const midRow = (childRows[0] + childRows[childRows.length - 1]) / 2
    rowById.set(nodeId, midRow)
    return midRow
  }

  assignSubtree(primaryRoot.id, 0)

  regularNodes.forEach((n) => {
    if (!visited.has(n.id)) {
      assignSubtree(n.id, 0)
    }
  })

  if (capstoneNodes.length > 0) {
    const maxRegularCol = regularNodes.reduce(
      (maxCol, n) => Math.max(maxCol, colById.get(n.id) ?? 0),
      0
    )
    const capstoneCol = regularNodes.length > 0 ? maxRegularCol + 1 : 0
    const allRegularRows = regularNodes
      .map((n) => rowById.get(n.id))
      .filter((r): r is number => typeof r === "number")
    const fallbackMidRow =
      allRegularRows.length > 0
        ? (Math.min(...allRegularRows) + Math.max(...allRegularRows)) / 2
        : 0

    capstoneNodes.forEach((cap, capIdx) => {
      const prereqs: string[] = Array.isArray(cap.prerequisites) ? cap.prerequisites : []
      const parentRows = prereqs
        .map((pid) => rowById.get(pid))
        .filter((r): r is number => typeof r === "number")
      const centeredRow =
        parentRows.length > 0
          ? (Math.min(...parentRows) + Math.max(...parentRows)) / 2
          : fallbackMidRow
      colById.set(cap.id, capstoneCol)
      rowById.set(cap.id, centeredRow + capIdx * 1.2)
    })
  }

  const byCol = new Map<number, any[]>()
  roadmapNodes.forEach((n) => {
    const col = colById.get(n.id) ?? 0
    const row = rowById.get(n.id) ?? 0
    positions.set(
      n.id,
      isHorizontal
        ? { x: col * COLUMN_STEP_X, y: row * ROW_STEP_Y }
        : { x: row * COLUMN_STEP_X, y: col * ROW_STEP_Y }
    )
    const bucket = byCol.get(col) || []
    bucket.push(n)
    byCol.set(col, bucket)
  })

  const sortedCols = Array.from(byCol.keys()).sort((a, b) => a - b)
  let seq = 1
  sortedCols.forEach((col) => {
    const bucket = byCol.get(col) || []
    bucket.sort((a, b) => (rowById.get(a.id) ?? 0) - (rowById.get(b.id) ?? 0))
    bucket.forEach((n) => {
      displayShortCodeById.set(n.id, String(seq).padStart(2, "0"))
      seq += 1
    })
  })

  return { positions, displayShortCodeById }
}

export function buildLayoutedRoadmapGraph(
  roadmapNodes: any[] = [],
  options: LayoutRoadmapOptions = {}
): { nodes: Node[]; edges: Edge[] } {
  const { direction = "LR", selectedNodeId = null } = options
  const isHorizontal = direction === "LR"

  const nodeMap = new Map<string, any>()
  roadmapNodes.forEach((node) => {
    nodeMap.set(node.id, node)
  })

  const isDsaPlanarTree =
    roadmapNodes.length > 0 &&
    roadmapNodes.every((n) => PLANAR_TRACK_SLOTS[n.id] !== undefined)

  const isOopPlanarTree =
    roadmapNodes.length > 0 &&
    roadmapNodes.every((n) => PLANAR_OOP_TRACK_SLOTS[n.id] !== undefined)

  const rawEdges: Edge[] = []
  roadmapNodes.forEach((targetNode) => {
    const prereqs: string[] = Array.isArray(targetNode.prerequisites)
      ? targetNode.prerequisites
      : []

    prereqs.forEach((sourceId) => {
      if (!nodeMap.has(sourceId)) return

      const sourceNode = nodeMap.get(sourceId)
      const edgeState = resolveEdgeState(sourceNode?.status, targetNode?.status)
      const targetIsCapstone = isCapstoneRoadmapNode(targetNode)

      const strokeColor =
        edgeState === "completed"
          ? "#10b981"
          : edgeState === "active"
            ? targetIsCapstone
              ? "#f59e0b"
              : "#60a5fa"
            : targetIsCapstone
              ? "#645a46"
              : "#414868"

      const strokeOpacity =
        edgeState === "completed" ? 0.9 : edgeState === "active" ? 0.95 : 0.75

      rawEdges.push({
        id: `edge-${sourceId}-${targetNode.id}`,
        source: sourceId,
        target: targetNode.id,
        type: "default",
        animated: edgeState === "active",
        style: {
          stroke: strokeColor,
          strokeWidth: 2.25,
          opacity: strokeOpacity,
          strokeDasharray:
            edgeState === "locked" || edgeState === "active" ? "5 5" : undefined,
        },
      })
    })
  })

  const { positions: treePositions, displayShortCodeById } =
    computeHierarchicalTreeLayout(roadmapNodes, isHorizontal)

  const layoutedNodes: Node[] = roadmapNodes.map((node) => {
    let planarSlot: TrackSlot | null = null
    if (isHorizontal) {
      if (isDsaPlanarTree) {
        planarSlot = PLANAR_TRACK_SLOTS[node.id]
      } else if (isOopPlanarTree) {
        planarSlot = PLANAR_OOP_TRACK_SLOTS[node.id]
      }
    }

    const position = planarSlot
      ? {
          x: planarSlot.col * COLUMN_STEP_X,
          y: planarSlot.row * ROW_STEP_Y,
        }
      : treePositions.get(node.id) || { x: 0, y: 0 }

    const resolvedShortCode = planarSlot
      ? node.shortCode
      : displayShortCodeById.get(node.id) || node.shortCode

    return {
      id: node.id,
      type: "roadmapNode",
      position,
      sourcePosition: isHorizontal ? Position.Right : Position.Bottom,
      targetPosition: isHorizontal ? Position.Left : Position.Top,
      data: {
        ...node,
        shortCode: resolvedShortCode,
        isSelected: node.id === selectedNodeId,
      },
    }
  })

  return {
    nodes: layoutedNodes,
    edges: rawEdges,
  }
}
