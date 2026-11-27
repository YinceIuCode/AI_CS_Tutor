"use client"

import * as React from "react"
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Terminal,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { cn } from "@/lib/utils"

export interface VizVariable {
  name: string
  type: string
  value: string
  changed?: boolean
  isPointer?: boolean
}

export interface VizStackFrame {
  frameId: string
  functionName: string
  isActive?: boolean
  variables: VizVariable[]
}

export interface VizHeapField {
  key: string
  value: string
  pointsTo?: string
  changed?: boolean
}

export interface VizHeapObject {
  address: string
  typeLabel: string
  label: string
  highlighted?: boolean
  fields: VizHeapField[]
}

export interface VizTraceStep {
  step: number
  line: number
  event: string
  stdout?: string
  stackFrames: VizStackFrame[]
  heapObjects: VizHeapObject[]
}

export const DEFAULT_MOCK_TRACE_STEPS: VizTraceStep[] = [
  {
    step: 1,
    line: 4,
    event: "Enter function & inspect root pointer",
    stackFrames: [
      {
        frameId: "f-main",
        functionName: "main()",
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "target", type: "int", value: "25" },
        ],
      },
      {
        frameId: "f-op",
        functionName: "solve(Node* root)",
        isActive: true,
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true, changed: true },
          { name: "curr", type: "Node*", value: "nullptr", isPointer: true },
        ],
      },
    ],
    heapObjects: [
      {
        address: "0x7f10",
        typeLabel: "Node",
        label: "Node(30)",
        highlighted: true,
        fields: [
          { key: "val", value: "30" },
          { key: "left", value: "0x7f20", pointsTo: "0x7f20" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "2" },
        ],
      },
      {
        address: "0x7f20",
        typeLabel: "Node",
        label: "Node(20)",
        fields: [
          { key: "val", value: "20" },
          { key: "left", value: "0x7f30", pointsTo: "0x7f30" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "1" },
        ],
      },
    ],
  },
  {
    step: 2,
    line: 7,
    event: "Assign left child pointer x = root->left",
    stackFrames: [
      {
        frameId: "f-main",
        functionName: "main()",
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "target", type: "int", value: "25" },
        ],
      },
      {
        frameId: "f-op",
        functionName: "solve(Node* root)",
        isActive: true,
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "x", type: "Node*", value: "0x7f20", isPointer: true, changed: true },
          { name: "T2", type: "Node*", value: "nullptr", isPointer: true },
        ],
      },
    ],
    heapObjects: [
      {
        address: "0x7f10",
        typeLabel: "Node",
        label: "Node(30)",
        fields: [
          { key: "val", value: "30" },
          { key: "left", value: "0x7f20", pointsTo: "0x7f20" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "2" },
        ],
      },
      {
        address: "0x7f20",
        typeLabel: "Node",
        label: "Node(20)",
        highlighted: true,
        fields: [
          { key: "val", value: "20" },
          { key: "left", value: "0x7f30", pointsTo: "0x7f30" },
          { key: "right", value: "0x7f40", pointsTo: "0x7f40" },
          { key: "height", value: "1" },
        ],
      },
      {
        address: "0x7f40",
        typeLabel: "Node",
        label: "Node(25) [T2]",
        fields: [
          { key: "val", value: "25" },
          { key: "left", value: "nullptr" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "0" },
        ],
      },
    ],
  },
  {
    step: 3,
    line: 10,
    event: "Capture subtree T2 = x->right before rotation",
    stackFrames: [
      {
        frameId: "f-main",
        functionName: "main()",
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "target", type: "int", value: "25" },
        ],
      },
      {
        frameId: "f-op",
        functionName: "solve(Node* root)",
        isActive: true,
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "x", type: "Node*", value: "0x7f20", isPointer: true },
          { name: "T2", type: "Node*", value: "0x7f40", isPointer: true, changed: true },
        ],
      },
    ],
    heapObjects: [
      {
        address: "0x7f10",
        typeLabel: "Node",
        label: "Node(30)",
        fields: [
          { key: "val", value: "30" },
          { key: "left", value: "0x7f20", pointsTo: "0x7f20" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "2" },
        ],
      },
      {
        address: "0x7f20",
        typeLabel: "Node",
        label: "Node(20)",
        fields: [
          { key: "val", value: "20" },
          { key: "left", value: "0x7f30", pointsTo: "0x7f30" },
          { key: "right", value: "0x7f40", pointsTo: "0x7f40" },
          { key: "height", value: "1" },
        ],
      },
      {
        address: "0x7f40",
        typeLabel: "Node",
        label: "Node(25) [T2]",
        highlighted: true,
        fields: [
          { key: "val", value: "25" },
          { key: "left", value: "nullptr" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "0" },
        ],
      },
    ],
  },
  {
    step: 4,
    line: 13,
    event: "Rewire pointers: x->right = root; root->left = T2",
    stackFrames: [
      {
        frameId: "f-main",
        functionName: "main()",
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "target", type: "int", value: "25" },
        ],
      },
      {
        frameId: "f-op",
        functionName: "solve(Node* root)",
        isActive: true,
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "x", type: "Node*", value: "0x7f20", isPointer: true },
          { name: "T2", type: "Node*", value: "0x7f40", isPointer: true },
        ],
      },
    ],
    heapObjects: [
      {
        address: "0x7f20",
        typeLabel: "Node",
        label: "Node(20) [New Root]",
        highlighted: true,
        fields: [
          { key: "val", value: "20" },
          { key: "left", value: "0x7f30", pointsTo: "0x7f30" },
          { key: "right", value: "0x7f10", pointsTo: "0x7f10", changed: true },
          { key: "height", value: "1" },
        ],
      },
      {
        address: "0x7f10",
        typeLabel: "Node",
        label: "Node(30)",
        highlighted: true,
        fields: [
          { key: "val", value: "30" },
          { key: "left", value: "0x7f40", pointsTo: "0x7f40", changed: true },
          { key: "right", value: "nullptr" },
          { key: "height", value: "2" },
        ],
      },
      {
        address: "0x7f40",
        typeLabel: "Node",
        label: "Node(25) [T2]",
        fields: [
          { key: "val", value: "25" },
          { key: "left", value: "nullptr" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "0" },
        ],
      },
    ],
  },
  {
    step: 5,
    line: 16,
    event: "Recompute node heights bottom-up (root first, then x)",
    stdout: "Rotated subtree rooted at 30 -> new root 20",
    stackFrames: [
      {
        frameId: "f-main",
        functionName: "main()",
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "target", type: "int", value: "25" },
        ],
      },
      {
        frameId: "f-op",
        functionName: "solve(Node* root)",
        isActive: true,
        variables: [
          { name: "root", type: "Node*", value: "0x7f10", isPointer: true },
          { name: "x", type: "Node*", value: "0x7f20", isPointer: true },
          { name: "balance", type: "int", value: "0", changed: true },
        ],
      },
    ],
    heapObjects: [
      {
        address: "0x7f20",
        typeLabel: "Node",
        label: "Node(20) [Balanced]",
        highlighted: true,
        fields: [
          { key: "val", value: "20" },
          { key: "left", value: "0x7f30", pointsTo: "0x7f30" },
          { key: "right", value: "0x7f10", pointsTo: "0x7f10" },
          { key: "height", value: "2", changed: true },
        ],
      },
      {
        address: "0x7f10",
        typeLabel: "Node",
        label: "Node(30)",
        fields: [
          { key: "val", value: "30" },
          { key: "left", value: "0x7f40", pointsTo: "0x7f40" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "1", changed: true },
        ],
      },
    ],
  },
  {
    step: 6,
    line: 19,
    event: "Return new balanced root pointer (0x7f20) to caller",
    stdout: "Rotated subtree rooted at 30 -> new root 20\nHeight invariant verified: |BF| <= 1",
    stackFrames: [
      {
        frameId: "f-main",
        functionName: "main()",
        isActive: true,
        variables: [
          { name: "root", type: "Node*", value: "0x7f20", isPointer: true, changed: true },
          { name: "target", type: "int", value: "25" },
        ],
      },
    ],
    heapObjects: [
      {
        address: "0x7f20",
        typeLabel: "Node",
        label: "Node(20) [Returned]",
        highlighted: true,
        fields: [
          { key: "val", value: "20" },
          { key: "left", value: "0x7f30", pointsTo: "0x7f30" },
          { key: "right", value: "0x7f10", pointsTo: "0x7f10" },
          { key: "height", value: "2" },
        ],
      },
      {
        address: "0x7f10",
        typeLabel: "Node",
        label: "Node(30)",
        fields: [
          { key: "val", value: "30" },
          { key: "left", value: "0x7f40", pointsTo: "0x7f40" },
          { key: "right", value: "nullptr" },
          { key: "height", value: "1" },
        ],
      },
    ],
  },
]

export interface VisualizerPanelProps {
  badgeLabel: string
  complexity?: string
  steps?: VizTraceStep[]
  currentStepIndex: number
  onStepChange: (nextIndex: number) => void
  onClose: () => void
  className?: string
}

export function VisualizerPanel({
  badgeLabel,
  complexity,
  steps = DEFAULT_MOCK_TRACE_STEPS,
  currentStepIndex,
  onStepChange,
  onClose,
  className,
}: VisualizerPanelProps) {
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [isFullscreen, setIsFullscreen] = React.useState(false)
  const [zoomPercent, setZoomPercent] = React.useState(100)

  const totalSteps = steps.length
  const safeIndex = Math.min(Math.max(0, currentStepIndex), Math.max(0, totalSteps - 1))
  const currentStep = steps[safeIndex] || DEFAULT_MOCK_TRACE_STEPS[0]

  // Playback timer
  React.useEffect(() => {
    if (!isPlaying) return
    if (safeIndex >= totalSteps - 1) {
      setIsPlaying(false)
      return
    }
    const timer = window.setTimeout(() => {
      onStepChange(safeIndex + 1)
    }, 900)
    return () => window.clearTimeout(timer)
  }, [isPlaying, safeIndex, totalSteps, onStepChange])

  // Escape key exits fullscreen
  React.useEffect(() => {
    if (!isFullscreen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false)
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isFullscreen])

  const handleFirst = () => {
    setIsPlaying(false)
    onStepChange(0)
  }

  const handlePrev = () => {
    setIsPlaying(false)
    onStepChange(Math.max(0, safeIndex - 1))
  }

  const handleNext = () => {
    setIsPlaying(false)
    onStepChange(Math.min(totalSteps - 1, safeIndex + 1))
  }

  const handleLast = () => {
    setIsPlaying(false)
    onStepChange(totalSteps - 1)
  }

  const handleTogglePlay = () => {
    if (safeIndex >= totalSteps - 1) {
      onStepChange(0)
      setIsPlaying(true)
    } else {
      setIsPlaying((prev) => !prev)
    }
  }

  const panelContent = (
    <div
      className={cn(
        "flex h-full w-full flex-col overflow-hidden bg-[#FFFFFF] dark:bg-[#0e111b] text-[#111827] dark:text-[#E2E8F0] select-none",
        isFullscreen && "fixed inset-4 z-50 rounded-xl border border-[#D1D8E3] dark:border-slate-700 shadow-2xl",
        className
      )}
    >
      {/* 1. HEADER */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex size-6 shrink-0 items-center justify-center rounded-md border border-[#4F46E5]/30 dark:border-indigo-500/40 bg-[#EEF2FF] dark:bg-indigo-500/15 text-[#4F46E5] dark:text-indigo-400">
            <Box className="size-3.5" />
          </div>
          <span className="text-xs font-bold tracking-tight text-[#111827] dark:text-slate-100">
            Visualization
          </span>
          <span className="truncate rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4F46E5] dark:text-indigo-300">
            {badgeLabel}
          </span>
          <span className="hidden sm:inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
            Ln {currentStep.line}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoomPercent((z) => Math.max(70, z - 10))}
            title="Zoom out"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-[#4B5563] dark:text-slate-400 hover:border-[#D1D8E3] dark:hover:border-slate-700 hover:bg-[#FFFFFF] dark:hover:bg-[#141824] hover:text-[#111827] dark:hover:text-slate-100 transition-colors"
          >
            <ZoomOut className="size-3.5" />
          </button>
          <span className="w-9 text-center font-mono text-[10px] text-[#4B5563] dark:text-slate-400 tabular-nums">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() => setZoomPercent((z) => Math.min(130, z + 10))}
            title="Zoom in"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-[#4B5563] dark:text-slate-400 hover:border-[#D1D8E3] dark:hover:border-slate-700 hover:bg-[#FFFFFF] dark:hover:bg-[#141824] hover:text-[#111827] dark:hover:text-slate-100 transition-colors"
          >
            <ZoomIn className="size-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-[#D1D8E3] dark:bg-slate-800" />

          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            title={isFullscreen ? "Exit Fullscreen (Esc)" : "Expand Fullscreen"}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-[#4B5563] dark:text-slate-400 hover:border-[#D1D8E3] dark:hover:border-slate-700 hover:bg-[#FFFFFF] dark:hover:bg-[#141824] hover:text-[#111827] dark:hover:text-slate-100 transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false)
              setIsFullscreen(false)
              onClose()
            }}
            aria-label="Close Visualization"
            title="Close Visualization"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-[#4B5563] dark:text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {/* STEP EVENT BANNER */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F1F5F9] dark:bg-[#111420] px-3 py-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded bg-[#4F46E5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
            STEP {safeIndex + 1}
          </span>
          <span className="truncate font-medium text-[#111827] dark:text-slate-200">
            {currentStep.event}
          </span>
        </div>
        {complexity && (
          <span className="hidden xl:inline-flex shrink-0 font-mono text-[10px] text-[#4B5563] dark:text-slate-400">
            Target: <strong className="ml-1 text-[#059669] dark:text-emerald-400">{complexity}</strong>
          </span>
        )}
      </div>

      {/* 2. BODY (SCROLLABLE & ZOOMABLE CANVAS — STACK FRAMES + HEAP & OBJECTS) */}
      <div className="flex-1 min-h-0 overflow-auto p-3 bg-[#F8FAFC] dark:bg-[#0b0d14] custom-description-scrollbar">
        <div
          style={{
            transform: `scale(${zoomPercent / 100})`,
            transformOrigin: "top left",
            width: `${100 / (zoomPercent / 100)}%`,
          }}
          className="grid grid-cols-1 xl:grid-cols-12 gap-3"
        >
          {/* REGION A: STACK FRAMES */}
          <div className="xl:col-span-5 flex flex-col rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#111420] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d0f17] px-3 py-1.5">
              <div className="flex items-center gap-1.5">
                <Layers className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#111827] dark:text-slate-200">
                  Stack Frames
                </span>
              </div>
              <span className="font-mono text-[10px] text-[#4B5563] dark:text-slate-500">
                {currentStep.stackFrames.length} active
              </span>
            </div>

            <div className="flex flex-col gap-2.5 p-2.5">
              {currentStep.stackFrames.map((frame) => (
                <div
                  key={frame.frameId}
                  className={cn(
                    "rounded-md border overflow-hidden",
                    frame.isActive
                      ? "border-[#4F46E5] dark:border-indigo-500/60 bg-[#EEF2FF]/40 dark:bg-indigo-500/5"
                      : "border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d1018]"
                  )}
                >
                  <div className="flex items-center justify-between border-b border-[#D1D8E3]/70 dark:border-slate-800/80 px-2.5 py-1">
                    <span className="font-mono text-[11px] font-bold text-[#111827] dark:text-slate-100">
                      {frame.functionName}
                    </span>
                    {frame.isActive && (
                      <span className="rounded bg-[#4F46E5] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-white">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800/60">
                    {frame.variables.map((v) => (
                      <div
                        key={v.name}
                        className={cn(
                          "flex items-center justify-between px-2.5 py-1 font-mono text-[11px]",
                          v.changed && "bg-amber-500/10 dark:bg-amber-500/15"
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-[#4B5563] dark:text-slate-400 text-[10px]">
                            {v.type}
                          </span>
                          <span className="font-semibold text-[#111827] dark:text-slate-200">
                            {v.name}
                          </span>
                        </div>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10.5px] font-semibold",
                            v.isPointer
                              ? "border border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300"
                              : "text-[#111827] dark:text-slate-200",
                            v.changed && "ring-1 ring-amber-500/60"
                          )}
                        >
                          {v.isPointer ? `→ ${v.value}` : v.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* REGION B: HEAP & OBJECTS */}
          <div className="xl:col-span-7 flex flex-col rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#111420] overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d0f17] px-3 py-1.5">
              <div className="flex items-center gap-1.5">
                <Cpu className="size-3.5 text-cyan-600 dark:text-cyan-400" />
                <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#111827] dark:text-slate-200">
                  Heap &amp; Objects
                </span>
              </div>
              <span className="font-mono text-[10px] text-[#4B5563] dark:text-slate-500">
                viz_sandbox trace ready
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5">
              {currentStep.heapObjects.map((obj) => (
                <div
                  key={obj.address}
                  className={cn(
                    "rounded-md border overflow-hidden transition-colors",
                    obj.highlighted
                      ? "border-cyan-500 dark:border-cyan-400/70 bg-cyan-500/5 dark:bg-cyan-500/10"
                      : "border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d1018]"
                  )}
                >
                  <div className="flex items-center justify-between border-b border-[#D1D8E3]/70 dark:border-slate-800/80 px-2.5 py-1">
                    <span className="font-mono text-[11px] font-bold text-[#111827] dark:text-slate-100">
                      {obj.label}
                    </span>
                    <span className="rounded border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] px-1.5 py-0.5 font-mono text-[9.5px] text-cyan-700 dark:text-cyan-300">
                      {obj.address}
                    </span>
                  </div>
                  <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800/60">
                    {obj.fields.map((field) => (
                      <div
                        key={field.key}
                        className={cn(
                          "flex items-center justify-between px-2.5 py-1 font-mono text-[10.5px]",
                          field.changed && "bg-emerald-500/10 dark:bg-emerald-500/15"
                        )}
                      >
                        <span className="text-[#4B5563] dark:text-slate-400">
                          {field.key}
                        </span>
                        <span
                          className={cn(
                            "font-semibold",
                            field.pointsTo
                              ? "text-cyan-700 dark:text-cyan-300"
                              : "text-[#111827] dark:text-slate-200",
                            field.changed && "text-emerald-700 dark:text-emerald-300"
                          )}
                        >
                          {field.pointsTo ? `→ ${field.value}` : field.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {currentStep.stdout && (
              <div className="mx-2.5 mb-2.5 rounded-md border border-[#D1D8E3] dark:border-slate-800 bg-[#0d0f17] p-2 font-mono text-[10.5px] text-emerald-400">
                <div className="mb-1 flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider text-slate-400">
                  <Terminal className="size-3" />
                  <span>Trace Stdout</span>
                </div>
                <pre className="whitespace-pre-wrap leading-relaxed">{currentStep.stdout}</pre>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. FOOTER (EXECUTION CONTROLS) */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/95 px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleFirst}
            disabled={safeIndex === 0}
            title="First Step (|<)"
            aria-label="First Step"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] text-[#111827] dark:text-slate-200 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
          >
            <SkipBack className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={handlePrev}
            disabled={safeIndex === 0}
            title="Previous Step (<)"
            aria-label="Previous Step"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] text-[#111827] dark:text-slate-200 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
          >
            <ChevronLeft className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            title={isPlaying ? "Pause" : "Play Trace"}
            aria-label={isPlaying ? "Pause" : "Play Trace"}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-[#4F46E5] hover:bg-[#4338CA] px-2.5 text-[11px] font-semibold text-white transition-colors"
          >
            {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            <span>{isPlaying ? "Pause" : "Play"}</span>
          </button>

          <button
            type="button"
            onClick={handleNext}
            disabled={safeIndex >= totalSteps - 1}
            title="Next Step (>)"
            aria-label="Next Step"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] text-[#111827] dark:text-slate-200 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
          >
            <ChevronRight className="size-3.5" />
          </button>

          <button
            type="button"
            onClick={handleLast}
            disabled={safeIndex >= totalSteps - 1}
            title="Last Step (>|)"
            aria-label="Last Step"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] text-[#111827] dark:text-slate-200 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
          >
            <SkipForward className="size-3.5" />
          </button>
        </div>

        {/* Step Slider */}
        <div className="flex flex-1 min-w-[120px] items-center gap-2.5 px-1">
          <input
            type="range"
            min={0}
            max={Math.max(0, totalSteps - 1)}
            value={safeIndex}
            onChange={(e) => {
              setIsPlaying(false)
              onStepChange(Number(e.target.value))
            }}
            aria-label="Execution step slider"
            className="h-1.5 flex-1 cursor-pointer accent-[#4F46E5]"
          />
          <span className="shrink-0 rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#111827] dark:text-slate-200 tabular-nums">
            Step {safeIndex + 1} / {totalSteps}
          </span>
        </div>
      </div>
    </div>
  )

  if (isFullscreen) {
    return (
      <>
        <div
          className="fixed inset-0 z-40 bg-black/60"
          onClick={() => setIsFullscreen(false)}
        />
        {panelContent}
      </>
    )
  }

  return panelContent
}
