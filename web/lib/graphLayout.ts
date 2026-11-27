import dagre from "@dagrejs/dagre"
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

export function buildLayoutedRoadmapGraph(
  roadmapNodes: any[] = [],
  options: LayoutRoadmapOptions = {}
): { nodes: Node[]; edges: Edge[] } {
  const { direction = "LR", selectedNodeId = null } = options
  const isHorizontal = direction === "LR"

  const dagreGraph = new dagre.graphlib.Graph()
  dagreGraph.setDefaultEdgeLabel(() => ({}))
  dagreGraph.setGraph({
    rankdir: direction,
    ranker: "longest-path",
    align: "UL",
    nodesep: isHorizontal ? 68 : 72,
    ranksep: isHorizontal ? 92 : 70,
    marginx: 28,
    marginy: 24,
  })

  const nodeMap = new Map<string, any>()
  roadmapNodes.forEach((node) => {
    nodeMap.set(node.id, node)
    dagreGraph.setNode(node.id, {
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    })
  })

  const rawEdges: Edge[] = []
  roadmapNodes.forEach((targetNode) => {
    const prereqs: string[] = Array.isArray(targetNode.prerequisites)
      ? targetNode.prerequisites
      : []

    prereqs.forEach((sourceId) => {
      if (!nodeMap.has(sourceId)) return

      dagreGraph.setEdge(sourceId, targetNode.id)

      const sourceNode = nodeMap.get(sourceId)
      const edgeState = resolveEdgeState(sourceNode?.status, targetNode?.status)

      const strokeColor =
        edgeState === "completed"
          ? "#10b981"
          : edgeState === "active"
            ? "#60a5fa"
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

  dagre.layout(dagreGraph)

  const isDsaPlanarTree =
    roadmapNodes.length > 0 &&
    roadmapNodes.every((n) => PLANAR_TRACK_SLOTS[n.id] !== undefined)

  const isOopPlanarTree =
    roadmapNodes.length > 0 &&
    roadmapNodes.every((n) => PLANAR_OOP_TRACK_SLOTS[n.id] !== undefined)

  const layoutedNodes: Node[] = roadmapNodes.map((node) => {
    let planarSlot: TrackSlot | null = null
    if (isHorizontal) {
      if (isDsaPlanarTree) {
        planarSlot = PLANAR_TRACK_SLOTS[node.id]
      } else if (isOopPlanarTree) {
        planarSlot = PLANAR_OOP_TRACK_SLOTS[node.id]
      }
    }
    const dagreNode = dagreGraph.node(node.id)

    const position = planarSlot
      ? {
          x: planarSlot.col * COLUMN_STEP_X,
          y: planarSlot.row * ROW_STEP_Y,
        }
      : dagreNode
        ? {
            x: dagreNode.x - NODE_WIDTH / 2,
            y: dagreNode.y - NODE_HEIGHT / 2,
          }
        : { x: 0, y: 0 }

    return {
      id: node.id,
      type: "roadmapNode",
      position,
      sourcePosition: isHorizontal ? Position.Right : Position.Bottom,
      targetPosition: isHorizontal ? Position.Left : Position.Top,
      data: {
        ...node,
        isSelected: node.id === selectedNodeId,
      },
    }
  })

  return {
    nodes: layoutedNodes,
    edges: rawEdges,
  }
}
