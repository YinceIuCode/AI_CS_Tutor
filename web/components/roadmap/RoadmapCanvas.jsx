"use client"

import * as React from "react"
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { Maximize2, Minus, Move, Plus } from "lucide-react"
import CustomRoadmapNode from "@/components/roadmap/CustomRoadmapNode"
import { buildLayoutedRoadmapGraph } from "@/lib/graphLayout"

const nodeTypes = {
  roadmapNode: CustomRoadmapNode,
}

const NODE_CENTER_OFFSET_X = 92
const NODE_CENTER_OFFSET_Y = 82

function RoadmapFlowInner({
  roadmapNodes = [],
  selectedNodeId = null,
  onSelectNode,
  cameraDirective = null,
  onCameraDirectiveConsumed,
  dimLockedNodes = false,
}) {
  const { fitView, setCenter, zoomIn, zoomOut } = useReactFlow()
  const containerRef = React.useRef(null)
  const consumedDirectiveIdRef = React.useRef(null)
  const layoutedNodesRef = React.useRef([])
  const activeTimersRef = React.useRef([])
  const activeCancelRef = React.useRef(null)

  const [highlightedNodeId, setHighlightedNodeId] = React.useState(null)
  const [highlightMode, setHighlightMode] = React.useState(null)
  const [energizedEdgeIds, setEnergizedEdgeIds] = React.useState([])

  const layouted = React.useMemo(
    () =>
      buildLayoutedRoadmapGraph(roadmapNodes, {
        direction: "LR",
        selectedNodeId,
        highlightedNodeId,
        highlightMode,
        energizedEdgeIds,
        dimLockedNodes,
      }),
    [
      roadmapNodes,
      selectedNodeId,
      highlightedNodeId,
      highlightMode,
      energizedEdgeIds,
      dimLockedNodes,
    ]
  )
  layoutedNodesRef.current = layouted.nodes

  const [nodes, setNodes, onNodesChange] = useNodesState(layouted.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(layouted.edges)

  React.useEffect(() => {
    setNodes(layouted.nodes)
    setEdges(layouted.edges)
  }, [layouted, setNodes, setEdges])

  const clearScheduledTimers = React.useCallback(() => {
    activeTimersRef.current.forEach((t) => window.clearTimeout(t))
    activeTimersRef.current = []
  }, [])

  const cancelActiveCameraSequence = React.useCallback(() => {
    if (activeCancelRef.current) {
      activeCancelRef.current()
      activeCancelRef.current = null
    }
    clearScheduledTimers()
  }, [clearScheduledTimers])

  const nodeSignature = React.useMemo(
    () => roadmapNodes.map((n) => n.id).join(","),
    [roadmapNodes]
  )

  React.useEffect(() => {
    const directiveId = cameraDirective?.id
    if (!directiveId || !cameraDirective?.kind) return
    if (consumedDirectiveIdRef.current === directiveId) return
    if (!layoutedNodesRef.current.length) return

    const findNode = (id) => layoutedNodesRef.current.find((n) => n.id === id)
    const centerOnNode = (nodeObj, zoom, duration) => {
      if (!nodeObj) return
      setCenter(
        nodeObj.position.x + NODE_CENTER_OFFSET_X,
        nodeObj.position.y + NODE_CENTER_OFFSET_Y,
        { zoom, duration }
      )
    }

    if (
      (cameraDirective.kind === "first_reveal" ||
        cameraDirective.kind === "return" ||
        cameraDirective.kind === "smart_resume" ||
        cameraDirective.kind === "pan_to") &&
      cameraDirective.nodeId &&
      !findNode(cameraDirective.nodeId)
    ) {
      return
    }
    if (
      cameraDirective.kind === "completed" &&
      cameraDirective.fromNodeId &&
      !findNode(cameraDirective.fromNodeId)
    ) {
      return
    }

    cancelActiveCameraSequence()
    consumedDirectiveIdRef.current = directiveId
    onCameraDirectiveConsumed?.(directiveId)

    let cancelled = false
    const schedule = (fn, delayMs) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn()
      }, delayMs)
      activeTimersRef.current.push(id)
      return id
    }

    const handleUserOverride = () => {
      cancelled = true
      clearScheduledTimers()
    }
    activeCancelRef.current = handleUserOverride

    const container = containerRef.current
    if (container) {
      container.addEventListener("pointerdown", handleUserOverride, { passive: true })
      container.addEventListener("wheel", handleUserOverride, { passive: true })
      container.addEventListener("touchstart", handleUserOverride, { passive: true })
    }

    const cleanupListeners = () => {
      if (container) {
        container.removeEventListener("pointerdown", handleUserOverride)
        container.removeEventListener("wheel", handleUserOverride)
        container.removeEventListener("touchstart", handleUserOverride)
      }
    }

    if (cameraDirective.kind === "first_reveal") {
      const targetNode = findNode(cameraDirective.nodeId) || layoutedNodesRef.current[0]
      schedule(() => {
        fitView({
          padding: 0.12,
          minZoom: 0.35,
          maxZoom: 1.05,
          duration: 240,
        })
        schedule(() => {
          centerOnNode(targetNode, 1.08, 750)
          if (targetNode?.id) {
            setHighlightedNodeId(targetNode.id)
            setHighlightMode("pulse")
            schedule(() => {
              setHighlightedNodeId((cur) => (cur === targetNode.id ? null : cur))
              setHighlightMode(null)
              cleanupListeners()
            }, 1350)
          } else {
            cleanupListeners()
          }
        }, 1000)
      }, 40)
    } else if (cameraDirective.kind === "completed") {
      const fromNode = findNode(cameraDirective.fromNodeId)
      const nextNode = cameraDirective.nextNodeId ? findNode(cameraDirective.nextNodeId) : null
      const childIds = Array.isArray(cameraDirective.unlockedChildIds)
        ? cameraDirective.unlockedChildIds
        : []
      const edgeIds = childIds.map((cid) => `edge-${cameraDirective.fromNodeId}-${cid}`)

      schedule(() => {
        if (fromNode) {
          centerOnNode(fromNode, 1.06, 0)
        }
        schedule(() => {
          if (cameraDirective.isCourseMastered) {
            fitView({
              padding: 0.12,
              minZoom: 0.35,
              maxZoom: 1.05,
              duration: 850,
            })
            schedule(() => cleanupListeners(), 900)
          } else if (nextNode) {
            if (edgeIds.length > 0) {
              setEnergizedEdgeIds(edgeIds)
            }
            centerOnNode(nextNode, 1.06, 750)
            schedule(() => {
              setEnergizedEdgeIds([])
              cleanupListeners()
            }, 1600)
          } else {
            cleanupListeners()
          }
        }, 350)
      }, 30)
    } else if (cameraDirective.kind === "return") {
      const targetNode = findNode(cameraDirective.nodeId)
      schedule(() => {
        centerOnNode(targetNode, 1.05, 0)
        if (targetNode?.id) {
          setHighlightedNodeId(targetNode.id)
          setHighlightMode("return")
          schedule(() => {
            setHighlightedNodeId((cur) => (cur === targetNode.id ? null : cur))
            setHighlightMode(null)
            cleanupListeners()
          }, 1100)
        } else {
          cleanupListeners()
        }
      }, 30)
    } else if (cameraDirective.kind === "smart_resume") {
      const targetNode = findNode(cameraDirective.nodeId) || layoutedNodesRef.current[0]
      schedule(() => {
        centerOnNode(targetNode, 1.05, 0)
        cleanupListeners()
      }, 30)
    } else if (cameraDirective.kind === "pan_to") {
      const targetNode = findNode(cameraDirective.nodeId)
      if (targetNode) {
        centerOnNode(targetNode, 1.06, 550)
      }
      schedule(() => cleanupListeners(), 600)
    }

    return () => {
      handleUserOverride()
      cleanupListeners()
    }
  }, [
    cameraDirective,
    nodeSignature,
    fitView,
    setCenter,
    onCameraDirectiveConsumed,
    cancelActiveCameraSequence,
    clearScheduledTimers,
  ])

  const handleNodeClick = React.useCallback(
    (_event, node) => {
      cancelActiveCameraSequence()
      if (onSelectNode) {
        onSelectNode(node.id)
      }
    },
    [onSelectNode, cancelActiveCameraSequence]
  )

  const handleNodeMouseEnter = React.useCallback(
    (_event, hoveredNode) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === hoveredNode.id ? { ...n, zIndex: 1000 } : { ...n, zIndex: 0 }
        )
      )
    },
    [setNodes]
  )

  const handleNodeMouseLeave = React.useCallback(() => {
    setNodes((nds) =>
      nds.map((n) => (n.zIndex ? { ...n, zIndex: 0 } : n))
    )
  }, [setNodes])

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-[470px] w-full flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
      onContextMenu={(e) => e.preventDefault()}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onNodeMouseEnter={handleNodeMouseEnter}
        onNodeMouseLeave={handleNodeMouseLeave}
        minZoom={0.4}
        maxZoom={1.85}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={true}
        panOnDrag={[0, 1, 2]}
        zoomOnScroll={true}
        zoomOnPinch={true}
        proOptions={{ hideAttribution: true }}
        className="!bg-transparent"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.25}
          color="var(--dot-grid-color, #B4C0D0)"
        />
      </ReactFlow>

      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-20 flex items-center justify-between gap-2">
        <div className="hidden items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 py-1 text-[11px] text-text-muted sm:inline-flex shadow-sm">
          <Move className="size-3 text-primary" />
          <span>Hold Left or Right Click to drag map • Scroll to zoom</span>
        </div>

        <div className="pointer-events-auto ml-auto flex items-center gap-1 rounded-md border border-border-subtle bg-surface p-1 shadow-sm">
          <button
            type="button"
            onClick={() => {
              cancelActiveCameraSequence()
              zoomIn({ duration: 180 })
            }}
            title="Zoom In"
            aria-label="Zoom In"
            className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
          >
            <Plus className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              cancelActiveCameraSequence()
              zoomOut({ duration: 180 })
            }}
            title="Zoom Out"
            aria-label="Zoom Out"
            className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
          >
            <Minus className="size-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-border-subtle" />
          <button
            type="button"
            onClick={() => {
              cancelActiveCameraSequence()
              fitView({
                padding: 0.1,
                minZoom: 0.35,
                maxZoom: 1.05,
                duration: 240,
              })
            }}
            title="Fit View"
            aria-label="Fit View"
            className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-primary transition-colors hover:bg-surface hover:text-cyan"
          >
            <Maximize2 className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}

export function RoadmapCanvas(props) {
  return (
    <ReactFlowProvider>
      <RoadmapFlowInner {...props} />
    </ReactFlowProvider>
  )
}

export default RoadmapCanvas
