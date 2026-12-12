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
import { getNormalizedDifficulty } from "@/components/roadmap/ragTypes"
import { buildLayoutedRoadmapGraph } from "@/lib/graphLayout"

const nodeTypes = {
  roadmapNode: CustomRoadmapNode,
}

const NODE_CENTER_OFFSET_X = 92
const NODE_CENTER_OFFSET_Y = 82
const CAMERA_DURATION_MS = 450

function RoadmapFlowInner({
  roadmapNodes = [],
  activeGroupId = null,
  selectedNodeId = null,
  difficultyFilter = "all",
  onSelectNode,
  onDeselectNode,
}) {
  const { fitView, setCenter, zoomIn, zoomOut } = useReactFlow()
  const containerRef = React.useRef(null)
  const layoutedNodesRef = React.useRef([])
  const lastFittedKeyRef = React.useRef(null)
  const prevSelectedNodeIdRef = React.useRef(null)
  const activeTimerRef = React.useRef(null)

  const layouted = React.useMemo(
    () =>
      buildLayoutedRoadmapGraph(roadmapNodes, {
        direction: "LR",
        selectedNodeId,
      }),
    [roadmapNodes, selectedNodeId]
  )
  layoutedNodesRef.current = layouted.nodes

  const styledGraph = React.useMemo(() => {
    if (!difficultyFilter || difficultyFilter === "all") {
      return {
        nodes: layouted.nodes.map((n) => ({
          ...n,
          data: {
            ...n.data,
            isFilterMatch: false,
            isFilterDimmed: false,
          },
        })),
        edges: layouted.edges.map((e) => ({
          ...e,
          style: {
            ...(e.style || {}),
            opacity: 1,
            transition: "opacity 200ms ease",
          },
        })),
      }
    }

    const matchedIds = new Set(
      layouted.nodes
        .filter((n) => getNormalizedDifficulty(n.data) === difficultyFilter)
        .map((n) => n.id)
    )

    return {
      nodes: layouted.nodes.map((n) => {
        const matched = matchedIds.has(n.id)
        return {
          ...n,
          data: {
            ...n.data,
            isFilterMatch: matched,
            isFilterDimmed: !matched,
          },
        }
      }),
      edges: layouted.edges.map((e) => {
        const edgeMatched = matchedIds.has(e.source) && matchedIds.has(e.target)
        return {
          ...e,
          style: {
            ...(e.style || {}),
            opacity: edgeMatched ? 1 : 0.25,
            transition: "opacity 200ms ease",
          },
        }
      }),
    }
  }, [layouted, difficultyFilter])

  const [nodes, setNodes, onNodesChange] = useNodesState(styledGraph.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(styledGraph.edges)

  React.useEffect(() => {
    setNodes(styledGraph.nodes)
    setEdges(styledGraph.edges)
  }, [styledGraph, setNodes, setEdges])

  const cancelPendingCamera = React.useCallback(() => {
    if (activeTimerRef.current) {
      window.clearTimeout(activeTimerRef.current)
      activeTimerRef.current = null
    }
  }, [])

  React.useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const onUserInteract = () => cancelPendingCamera()
    container.addEventListener("pointerdown", onUserInteract, { passive: true })
    container.addEventListener("wheel", onUserInteract, { passive: true })
    container.addEventListener("touchstart", onUserInteract, { passive: true })
    return () => {
      container.removeEventListener("pointerdown", onUserInteract)
      container.removeEventListener("wheel", onUserInteract)
      container.removeEventListener("touchstart", onUserInteract)
      cancelPendingCamera()
    }
  }, [cancelPendingCamera])

  const nodeSignature = React.useMemo(
    () => roadmapNodes.map((n) => n.id).join(","),
    [roadmapNodes]
  )

  const fitKey = `${activeGroupId || "default"}::${nodeSignature}`

  React.useEffect(() => {
    if (!roadmapNodes.length) return
    if (lastFittedKeyRef.current === fitKey) return
    lastFittedKeyRef.current = fitKey
    prevSelectedNodeIdRef.current = selectedNodeId

    cancelPendingCamera()
    activeTimerRef.current = window.setTimeout(() => {
      activeTimerRef.current = null
      fitView({
        padding: 0.12,
        minZoom: 0.35,
        maxZoom: 1.05,
        duration: CAMERA_DURATION_MS,
      })
    }, 40)
  }, [fitKey, roadmapNodes.length, selectedNodeId, fitView, cancelPendingCamera])

  React.useEffect(() => {
    if (prevSelectedNodeIdRef.current === selectedNodeId) return
    prevSelectedNodeIdRef.current = selectedNodeId

    cancelPendingCamera()
    if (selectedNodeId) {
      const targetNode = layoutedNodesRef.current.find((n) => n.id === selectedNodeId)
      if (!targetNode) return
      activeTimerRef.current = window.setTimeout(() => {
        activeTimerRef.current = null
        setCenter(
          targetNode.position.x + NODE_CENTER_OFFSET_X,
          targetNode.position.y + NODE_CENTER_OFFSET_Y,
          { zoom: 1.12, duration: CAMERA_DURATION_MS }
        )
      }, 20)
    } else if (layoutedNodesRef.current.length > 0) {
      activeTimerRef.current = window.setTimeout(() => {
        activeTimerRef.current = null
        fitView({
          padding: 0.12,
          minZoom: 0.35,
          maxZoom: 1.05,
          duration: CAMERA_DURATION_MS,
        })
      }, 20)
    }
  }, [selectedNodeId, setCenter, fitView, cancelPendingCamera])

  const handleNodeClick = React.useCallback(
    (_event, node) => {
      onSelectNode?.(node.id)
    },
    [onSelectNode]
  )

  const handlePaneClick = React.useCallback(() => {
    if (selectedNodeId) {
      onDeselectNode?.()
    }
  }, [selectedNodeId, onDeselectNode])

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
        onPaneClick={handlePaneClick}
        onNodeMouseEnter={handleNodeMouseEnter}
        onNodeMouseLeave={handleNodeMouseLeave}
        minZoom={0.35}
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
              cancelPendingCamera()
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
              cancelPendingCamera()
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
              cancelPendingCamera()
              fitView({
                padding: 0.12,
                minZoom: 0.35,
                maxZoom: 1.05,
                duration: CAMERA_DURATION_MS,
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
