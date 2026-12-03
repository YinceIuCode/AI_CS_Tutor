"use client"

import * as React from "react"
import { Maximize2, Minus, Move, Plus, RotateCcw } from "lucide-react"
import type { HeapFieldValue, HeapObject, StackFrame, TraceStep } from "@/lib/visualizerTypes"
import { cn } from "@/lib/utils"

export interface GridVisualizerCanvasProps {
  stack: StackFrame[]
  globals?: Record<string, HeapFieldValue>
  heap: HeapObject[]
  prevStep?: TraceStep | null
  selectedObjectId: string | null
  onSelectObject: (objectId: string | null) => void
  className?: string
}

const STACK_X = 28
const STACK_WIDTH = 252
const HEAP_X = 382
const HEAP_WIDTH = 248
const COL_HEADER_H = 34
const CARD_HEADER_H = 32
const ROW_H = 28
const CARD_PAD_Y = 8
const CARD_GAP_Y = 18

function getFrameHeight(entriesCount: number): number {
  return CARD_HEADER_H + Math.max(1, entriesCount) * ROW_H + CARD_PAD_Y
}

function getHeapCardHeight(obj: HeapObject): number {
  const count = Math.max(1, Object.keys(obj.fields || {}).length)
  return CARD_HEADER_H + count * ROW_H + CARD_PAD_Y
}

interface PositionedFrame {
  id: string
  name: string
  line: number
  isActive: boolean
  isGlobals?: boolean
  stackIndex: number
  entries: Array<[string, HeapFieldValue]>
  x: number
  y: number
  h: number
}

interface PositionedHeap {
  obj: HeapObject
  entries: Array<[string, HeapFieldValue]>
  x: number
  y: number
  h: number
}

interface PointerArrow {
  id: string
  kind: "stack" | "heap"
  sourceKey: string
  targetId: string
  isChanged?: boolean
  x1: number
  y1: number
  x2: number
  y2: number
  curveOffset: number
}

export function GridVisualizerCanvas({
  stack,
  globals = {},
  heap,
  prevStep = null,
  selectedObjectId,
  onSelectObject,
  className,
}: GridVisualizerCanvasProps) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const [camera, setCamera] = React.useState({ x: 24, y: 20, scale: 1 })
  const [isAnimating, setIsAnimating] = React.useState(false)
  const [hoveredKey, setHoveredKey] = React.useState<string | null>(null)
  const dragStateRef = React.useRef({
    active: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  })

  const { heapDiff, stackDiff, globalsDiff } = React.useMemo(() => {
    const hDiff = new Map<string, { isNew: boolean; changedFields: Map<string, string | null> }>()
    const sDiff = new Map<string, Map<string, string | null>>()
    const gDiff = new Map<string, string | null>()

    const prevHeapMap = new Map((prevStep?.heap || []).map((o) => [o.id, o]))
    for (const obj of heap || []) {
      const prevObj = prevHeapMap.get(obj.id)
      const isNew = Boolean(prevStep && !prevObj)
      const changedFields = new Map<string, string | null>()
      if (!isNew && prevObj) {
        for (const [fieldName, field] of Object.entries(obj.fields || {})) {
          const prevField = prevObj.fields?.[fieldName]
          if (
            !prevField ||
            prevField.value !== field.value ||
            (prevField.refId ?? null) !== (field.refId ?? null)
          ) {
            changedFields.set(fieldName, prevField ? prevField.value : null)
          }
        }
      }
      hDiff.set(obj.id, { isNew, changedFields })
    }

    if (prevStep) {
      ;(stack || []).forEach((frame, depthIdx) => {
        const prevFrame = prevStep.stack?.[depthIdx]
        if (!prevFrame || prevFrame.name !== frame.name) return
        const changedVars = new Map<string, string | null>()
        for (const [varName, fval] of Object.entries(frame.locals || {})) {
          const prevVal = prevFrame.locals?.[varName]
          if (
            !prevVal ||
            prevVal.value !== fval.value ||
            (prevVal.refId ?? null) !== (fval.refId ?? null)
          ) {
            changedVars.set(varName, prevVal ? prevVal.value : null)
          }
        }
        sDiff.set(`${depthIdx}:${frame.name}`, changedVars)
      })

      for (const [varName, fval] of Object.entries(globals || {})) {
        const prevVal = prevStep.globals?.[varName]
        if (
          !prevVal ||
          prevVal.value !== fval.value ||
          (prevVal.refId ?? null) !== (fval.refId ?? null)
        ) {
          gDiff.set(varName, prevVal ? prevVal.value : null)
        }
      }
    }

    return { heapDiff: hDiff, stackDiff: sDiff, globalsDiff: gDiff }
  }, [stack, globals, heap, prevStep])

  const { positionedFrames, positionedHeap, heapPosMap, arrows, bounds } = React.useMemo(() => {
    const frames: PositionedFrame[] = []
    let stackCursorY = COL_HEADER_H + 10

    const globalEntries = Object.entries(globals || {})
    if (globalEntries.length > 0) {
      const h = getFrameHeight(globalEntries.length)
      frames.push({
        id: "__globals__",
        name: "Global Frame",
        line: 0,
        isActive: false,
        isGlobals: true,
        stackIndex: -1,
        entries: globalEntries,
        x: STACK_X,
        y: stackCursorY,
        h,
      })
      stackCursorY += h + CARD_GAP_Y
    }

    ;(stack || []).forEach((frame, stackIndex) => {
      const entries = Object.entries(frame.locals || {})
      const h = getFrameHeight(entries.length)
      frames.push({
        id: frame.id,
        name: frame.name,
        line: frame.line,
        isActive: frame.isActive,
        stackIndex,
        entries,
        x: STACK_X,
        y: stackCursorY,
        h,
      })
      stackCursorY += h + CARD_GAP_Y
    })

    const heapItems: PositionedHeap[] = []
    const posMap = new Map<string, PositionedHeap>()
    let heapCursorY = COL_HEADER_H + 10

    for (const obj of heap || []) {
      const entries = Object.entries(obj.fields || {})
      const h = getHeapCardHeight(obj)
      const item: PositionedHeap = {
        obj,
        entries,
        x: HEAP_X,
        y: heapCursorY,
        h,
      }
      heapItems.push(item)
      posMap.set(obj.id, item)
      heapCursorY += h + CARD_GAP_Y
    }

    const arrowList: PointerArrow[] = []
    let heapArcIdx = 0

    for (const frame of frames) {
      const changedMap = frame.isGlobals
        ? globalsDiff
        : stackDiff.get(`${frame.stackIndex}:${frame.name}`)
      frame.entries.forEach(([varName, fval], rIdx) => {
        if (!fval.refId) return
        const target = posMap.get(fval.refId)
        if (!target) return
        const y1 = frame.y + CARD_HEADER_H + CARD_PAD_Y / 2 + rIdx * ROW_H + ROW_H / 2
        const x1 = frame.x + STACK_WIDTH - 14
        const x2 = target.x - 4
        const y2 = target.y + 18
        arrowList.push({
          id: `s-${frame.id}-${varName}-${fval.refId}`,
          kind: "stack",
          sourceKey: `${frame.id}:${varName}`,
          targetId: fval.refId,
          isChanged: changedMap?.has(varName) ?? false,
          x1,
          y1,
          x2,
          y2,
          curveOffset: 0,
        })
      })
    }

    for (const item of heapItems) {
      const objDiff = heapDiff.get(item.obj.id)
      item.entries.forEach(([fieldName, fval], rIdx) => {
        if (!fval.refId) return
        const target = posMap.get(fval.refId)
        if (!target) return
        const y1 = item.y + CARD_HEADER_H + CARD_PAD_Y / 2 + rIdx * ROW_H + ROW_H / 2
        const x1 = item.x + HEAP_WIDTH - 14
        const x2 = target.x + HEAP_WIDTH + 4
        const y2 = target.y + 18 + (heapArcIdx % 3) * 7
        const curveOffset = 38 + (heapArcIdx % 4) * 20
        heapArcIdx += 1
        arrowList.push({
          id: `h-${item.obj.id}-${fieldName}-${fval.refId}`,
          kind: "heap",
          sourceKey: item.obj.id,
          targetId: fval.refId,
          isChanged: objDiff?.changedFields.has(fieldName) ?? false,
          x1,
          y1,
          x2,
          y2,
          curveOffset,
        })
      })
    }

    const maxY = Math.max(stackCursorY, heapCursorY, 220)
    const maxX = heapItems.length > 0 ? HEAP_X + HEAP_WIDTH + 96 : STACK_X + STACK_WIDTH + 48

    return {
      positionedFrames: frames,
      positionedHeap: heapItems,
      heapPosMap: posMap,
      arrows: arrowList,
      bounds: { minX: 12, minY: 8, maxX, maxY },
    }
  }, [stack, globals, heap, heapDiff, stackDiff, globalsDiff])

  const prevSelectedRef = React.useRef<string | null>(null)
  const prevLayoutSigRef = React.useRef<string>("")

  const fitToView = React.useCallback(
    (animate: boolean = true) => {
      const el = containerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return

      const contentW = Math.max(1, bounds.maxX - bounds.minX)
      const contentH = Math.max(1, bounds.maxY - bounds.minY)
      const pad = 24
      const scale = Math.min(
        1.02,
        Math.max(0.45, Math.min((rect.width - pad * 2) / contentW, (rect.height - pad * 2) / contentH))
      )
      const centerX = (bounds.minX + bounds.maxX) / 2
      const centerY = (bounds.minY + bounds.maxY) / 2

      setIsAnimating(animate)
      setCamera({
        x: rect.width / 2 - centerX * scale,
        y: Math.max(14, rect.height / 2 - centerY * scale),
        scale,
      })
    },
    [bounds]
  )

  const focusObject = React.useCallback(
    (objectId: string) => {
      const el = containerRef.current
      const target = heapPosMap.get(objectId)
      if (!el || !target) return
      const rect = el.getBoundingClientRect()
      const scale = 1.08
      const centerX = target.x + HEAP_WIDTH / 2
      const centerY = target.y + target.h / 2
      setIsAnimating(true)
      setCamera({
        x: rect.width / 2 - centerX * scale,
        y: rect.height / 2 - centerY * scale,
        scale,
      })
    },
    [heapPosMap]
  )

  const layoutSig = `${positionedFrames.length}:${positionedHeap.map((h) => h.obj.id).join(",")}`

  React.useEffect(() => {
    if (prevLayoutSigRef.current === layoutSig) return
    prevLayoutSigRef.current = layoutSig
    if (!selectedObjectId) {
      const timer = window.setTimeout(() => fitToView(true), 30)
      return () => window.clearTimeout(timer)
    }
  }, [layoutSig, selectedObjectId, fitToView])

  React.useEffect(() => {
    if (prevSelectedRef.current === selectedObjectId) return
    prevSelectedRef.current = selectedObjectId
    if (selectedObjectId) {
      focusObject(selectedObjectId)
    } else {
      fitToView(true)
    }
  }, [selectedObjectId, focusObject, fitToView])

  React.useEffect(() => {
    if (!selectedObjectId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSelectObject(null)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [selectedObjectId, onSelectObject])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-viz-interactive='true']")) return
    if ((e.target as HTMLElement).closest("[data-canvas-control='true']")) return
    setIsAnimating(false)
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: camera.x,
      originY: camera.y,
      moved: false,
    }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return
    const dx = e.clientX - dragStateRef.current.startX
    const dy = e.clientY - dragStateRef.current.startY
    if (Math.hypot(dx, dy) > 4) dragStateRef.current.moved = true
    setCamera((prev) => ({
      ...prev,
      x: dragStateRef.current.originX + dx,
      y: dragStateRef.current.originY + dy,
    }))
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return
    const wasDrag = dragStateRef.current.moved
    dragStateRef.current.active = false
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    if (!wasDrag && selectedObjectId) {
      onSelectObject(null)
    }
  }

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsAnimating(false)
    const el = containerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const pointerX = e.clientX - rect.left
    const pointerY = e.clientY - rect.top
    const factor = e.deltaY < 0 ? 1.1 : 0.9
    setCamera((prev) => {
      const nextScale = Math.min(2, Math.max(0.4, prev.scale * factor))
      const ratio = nextScale / prev.scale
      return {
        scale: nextScale,
        x: pointerX - (pointerX - prev.x) * ratio,
        y: pointerY - (pointerY - prev.y) * ratio,
      }
    })
  }

  const zoomBy = (delta: number) => {
    const el = containerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const cx = rect.width / 2
    const cy = rect.height / 2
    setIsAnimating(true)
    setCamera((prev) => {
      const nextScale = Math.min(2, Math.max(0.4, prev.scale + delta))
      const ratio = nextScale / prev.scale
      return {
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      }
    })
  }

  const activeFocusKey = hoveredKey || selectedObjectId

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      className={cn(
        "relative h-full w-full overflow-hidden bg-[#EEF1F6] dark:bg-[#0E1320] cursor-grab active:cursor-grabbing select-none",
        className
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(var(--dot-grid-color, #B4C0D0) 1.25px, transparent 1.25px)",
          backgroundSize: `${22 * camera.scale}px ${22 * camera.scale}px`,
          backgroundPosition: `${camera.x}px ${camera.y}px`,
        }}
      />

      <div
        style={{
          transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.scale})`,
          transformOrigin: "0 0",
          transition: isAnimating
            ? "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)"
            : "none",
        }}
        className="absolute top-0 left-0 will-change-transform"
      >
        <div
          style={{ left: STACK_X, top: 8, width: STACK_WIDTH }}
          className="absolute flex items-center justify-between border-b border-[#CBD5E1] dark:border-slate-800 pb-1.5 font-mono text-[10.5px] font-bold uppercase tracking-widest text-[#475569] dark:text-slate-400"
        >
          <span>Stack</span>
          <span className="text-[9.5px] font-medium opacity-75">
            {stack.length} {stack.length === 1 ? "frame" : "frames"}
          </span>
        </div>

        <div
          style={{ left: HEAP_X, top: 8, width: HEAP_WIDTH }}
          className="absolute flex items-center justify-between border-b border-[#CBD5E1] dark:border-slate-800 pb-1.5 font-mono text-[10.5px] font-bold uppercase tracking-widest text-[#0284C7] dark:text-cyan-400"
        >
          <span>Heap</span>
          <span className="text-[9.5px] font-medium opacity-75">
            {heap.length} {heap.length === 1 ? "object" : "objects"}
          </span>
        </div>

        {positionedFrames.map((frame) => (
          <div
            key={frame.id}
            data-viz-interactive="true"
            style={{
              left: frame.x,
              top: frame.y,
              width: STACK_WIDTH,
            }}
            className={cn(
              "absolute overflow-hidden rounded-xl border bg-[#FFFFFF] dark:bg-[#141a2b] transition-all duration-200",
              frame.isActive
                ? "border-[#4F46E5] dark:border-indigo-400/80 ring-2 ring-[#4F46E5]/20 dark:ring-indigo-400/20 shadow-[0_0_20px_rgba(99,102,241,0.22)]"
                : "border-[#CBD5E1] dark:border-slate-800 shadow-sm opacity-90"
            )}
          >
            <div
              className={cn(
                "flex h-[32px] items-center justify-between px-3 border-b font-mono text-[11px]",
                frame.isActive
                  ? "border-[#C7D2FE] bg-[#EEF2FF] text-[#4338CA] dark:border-indigo-500/35 dark:bg-indigo-500/18 dark:text-indigo-200 font-bold"
                  : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-slate-800 dark:bg-[#101524] dark:text-slate-300 font-semibold"
              )}
            >
              <span className="truncate">{frame.name}</span>
              {!frame.isGlobals && frame.line > 0 && (
                <span className="shrink-0 rounded bg-black/5 dark:bg-white/5 px-1.5 py-0.5 text-[9.5px] tabular-nums">
                  ln {frame.line}
                </span>
              )}
            </div>

            <div className="divide-y divide-[#F1F5F9] dark:divide-slate-800/75 py-1">
              {frame.entries.length === 0 ? (
                <div className="flex h-[28px] items-center px-3 font-mono text-[10.5px] italic text-[#94A3B8] dark:text-slate-500">
                  empty frame
                </div>
              ) : (
                frame.entries.map(([varName, fval]) => {
                  const isReturn = varName === "Return value"
                  const varKey = `${frame.id}:${varName}`
                  const isUninit = fval.value === "?"
                  const isNull =
                    fval.value === "nullptr" || fval.value === "None" || fval.value === "null"
                  const frameChangedMap = frame.isGlobals
                    ? globalsDiff
                    : stackDiff.get(`${frame.stackIndex}:${frame.name}`)
                  const isVarChanged = frameChangedMap?.has(varName) ?? false
                  const prevVarVal = frameChangedMap?.get(varName) ?? null
                  const changeTooltip = isVarChanged
                    ? prevVarVal !== null
                      ? `${prevVarVal} → ${fval.value}`
                      : `New: ${fval.value}`
                    : undefined
                  return (
                    <div
                      key={varName}
                      title={changeTooltip}
                      onMouseEnter={() =>
                        fval.refId && setHoveredKey(varKey)
                      }
                      onMouseLeave={() =>
                        hoveredKey === varKey && setHoveredKey(null)
                      }
                      onClick={(e) => {
                        if (fval.refId) {
                          e.stopPropagation()
                          onSelectObject(fval.refId)
                        }
                      }}
                      className={cn(
                        "flex h-[28px] items-center justify-between gap-2 px-3 font-mono text-[11px] transition-colors",
                        fval.refId && "cursor-pointer hover:bg-cyan-500/8",
                        isReturn && "bg-emerald-500/8 dark:bg-emerald-500/10",
                        isVarChanged && !isReturn && "bg-amber-500/15 border-l-2 border-amber-400 pl-2.5"
                      )}
                    >
                      <span
                        className={cn(
                          "truncate",
                          isReturn
                            ? "font-bold text-[#059669] dark:text-emerald-300"
                            : isVarChanged
                            ? "font-semibold text-amber-800 dark:text-amber-200"
                            : "text-[#475569] dark:text-slate-300"
                        )}
                      >
                        {varName}
                      </span>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {fval.type && !isNull && !isUninit && (
                          <span className="rounded bg-slate-200/80 dark:bg-slate-800 px-1 py-0.2 text-[9px] text-[#64748B] dark:text-slate-400">
                            {fval.type}
                          </span>
                        )}
                        {fval.refId ? (
                          <span
                            className={cn(
                              "inline-flex size-2.5 rounded-full ring-2",
                              isVarChanged
                                ? "bg-amber-400 ring-amber-400/40"
                                : "bg-[#0284C7] dark:bg-cyan-400 ring-cyan-400/30"
                            )}
                          />
                        ) : isUninit ? (
                          <span
                            title="Uninitialized value"
                            className="rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.2 font-mono text-[10.5px] font-bold text-amber-600 dark:text-amber-300/85"
                          >
                            ?
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "max-w-[100px] truncate",
                              isNull
                                ? "italic text-[#94A3B8] dark:text-slate-500"
                                : isVarChanged
                                ? "font-bold text-amber-700 dark:text-amber-300"
                                : "font-bold text-[#0F172A] dark:text-slate-100"
                            )}
                          >
                            {fval.value}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        ))}

        {positionedHeap.length === 0 ? (
          <div
            style={{ left: HEAP_X, top: COL_HEADER_H + 14, width: HEAP_WIDTH }}
            className="absolute rounded-xl border border-dashed border-[#CBD5E1] dark:border-slate-800 bg-[#FFFFFF]/60 dark:bg-[#131B2E]/50 px-4 py-6 text-center font-mono text-[11px] text-[#94A3B8] dark:text-slate-500"
          >
            No heap objects allocated yet
          </div>
        ) : (
          positionedHeap.map(({ obj, entries, x, y }) => {
            const isSelected = obj.id === selectedObjectId
            const isHovered = hoveredKey === obj.id
            const objDiff = heapDiff.get(obj.id)
            const isNewObject = objDiff?.isNew ?? false
            const changedFields = objDiff?.changedFields
            return (
              <div
                key={obj.id}
                data-viz-interactive="true"
                onMouseEnter={() => setHoveredKey(obj.id)}
                onMouseLeave={() => hoveredKey === obj.id && setHoveredKey(null)}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectObject(obj.id)
                }}
                style={{ left: x, top: y, width: HEAP_WIDTH }}
                className={cn(
                  "absolute cursor-pointer overflow-hidden rounded-xl border bg-[#FFFFFF] dark:bg-[#161c2e] transition-all duration-200",
                  isSelected
                    ? "border-[#4F46E5] dark:border-[#7aa2f7] ring-2 ring-[#4F46E5]/35 dark:ring-[#7aa2f7]/40 shadow-[0_0_24px_rgba(79,70,229,0.35)] dark:shadow-[0_0_26px_rgba(122,162,247,0.42)]"
                    : isNewObject
                    ? "border-emerald-400/75 dark:border-emerald-400/70 ring-1 ring-emerald-400/20 shadow-[0_0_16px_rgba(16,185,129,0.18)]"
                    : isHovered
                    ? "border-[#0284C7] dark:border-cyan-400/70 shadow-lg"
                    : "border-[#CBD5E1] dark:border-slate-800 shadow-md"
                )}
              >
                <div
                  className={cn(
                    "flex h-[32px] items-center justify-between gap-2 px-3 border-b font-mono text-[11px]",
                    isSelected
                      ? "border-[#C7D2FE] bg-[#EEF2FF] dark:border-indigo-500/35 dark:bg-indigo-500/18"
                      : isNewObject
                      ? "border-emerald-300/60 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                      : "border-[#E2E8F0] bg-[#F8FAFC] dark:border-slate-800 dark:bg-[#101524]"
                  )}
                >
                  <span className="font-bold text-[#0F172A] dark:text-slate-100 truncate">
                    {obj.type}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isNewObject && (
                      <span className="rounded border border-emerald-400/45 bg-emerald-500/15 px-1 py-0.2 text-[8.5px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-300">
                        NEW
                      </span>
                    )}
                    <span className="rounded bg-[#E0F2FE] dark:bg-cyan-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-[#0284C7] dark:text-cyan-300">
                      {obj.id}
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-[#F1F5F9] dark:divide-slate-800/75 py-1">
                  {entries.map(([fieldName, fval]) => {
                    const isUninit = fval.value === "?"
                    const isNull =
                      fval.value === "nullptr" || fval.value === "None" || fval.value === "null"
                    const isFieldChanged = !isNewObject && (changedFields?.has(fieldName) ?? false)
                    const prevFieldVal = changedFields?.get(fieldName) ?? null
                    const fieldTooltip = isFieldChanged
                      ? prevFieldVal !== null
                        ? `${prevFieldVal} → ${fval.value}`
                        : `New: ${fval.value}`
                      : undefined
                    return (
                      <div
                        key={fieldName}
                        title={fieldTooltip}
                        className={cn(
                          "flex h-[28px] items-center justify-between gap-2 px-3 font-mono text-[11px] transition-colors",
                          isFieldChanged && "bg-amber-500/15 border-l-2 border-amber-400 pl-2.5"
                        )}
                      >
                        <span
                          className={cn(
                            "truncate",
                            isFieldChanged
                              ? "font-semibold text-amber-800 dark:text-amber-200"
                              : "text-[#64748B] dark:text-slate-400"
                          )}
                        >
                          {fieldName}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {fval.type && !isNull && !isUninit && (
                            <span className="rounded bg-slate-200/80 dark:bg-slate-800 px-1 py-0.2 text-[9px] text-[#64748B] dark:text-slate-400">
                              {fval.type}
                            </span>
                          )}
                          {fval.refId ? (
                            <span
                              className={cn(
                                "inline-flex size-2.5 rounded-full ring-2",
                                isFieldChanged
                                  ? "bg-amber-400 ring-amber-400/40"
                                  : "bg-[#0284C7] dark:bg-cyan-400 ring-cyan-400/30"
                              )}
                            />
                          ) : isUninit ? (
                            <span
                              title="Uninitialized value"
                              className="rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.2 font-mono text-[10.5px] font-bold text-amber-600 dark:text-amber-300/85"
                            >
                              ?
                            </span>
                          ) : (
                            <span
                              className={cn(
                                "max-w-[100px] truncate",
                                isNull
                                  ? isFieldChanged
                                    ? "italic font-semibold text-amber-600 dark:text-amber-300"
                                    : "italic text-[#94A3B8] dark:text-slate-500"
                                  : isFieldChanged
                                  ? "font-bold text-amber-700 dark:text-amber-300"
                                  : "font-bold text-[#0F172A] dark:text-slate-100"
                              )}
                            >
                              {fval.value}
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })
        )}

        <svg
          className="pointer-events-none absolute top-0 left-0 overflow-visible"
          width="1"
          height="1"
        >
          <defs>
            <marker
              id="viz-ptr-default"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#38bdf8" />
            </marker>
            <marker
              id="viz-ptr-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
            </marker>
            <marker
              id="viz-ptr-changed"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#fbbf24" />
            </marker>
          </defs>

          {arrows.map((arrow) => {
            const isRelated =
              !activeFocusKey ||
              arrow.sourceKey === activeFocusKey ||
              arrow.targetId === activeFocusKey
            const isHighlighted = Boolean(activeFocusKey && isRelated)
            const isChangedArrow = Boolean(arrow.isChanged)
            const opacity = activeFocusKey
              ? isHighlighted
                ? 1
                : isChangedArrow
                ? 0.35
                : 0.2
              : isChangedArrow
              ? 0.95
              : 0.65

            let pathD = ""
            if (arrow.kind === "stack") {
              const midX = (arrow.x1 + arrow.x2) / 2
              pathD = `M ${arrow.x1} ${arrow.y1} C ${midX} ${arrow.y1}, ${midX} ${arrow.y2}, ${arrow.x2} ${arrow.y2}`
            } else {
              const ctrlX = Math.max(arrow.x1, arrow.x2) + arrow.curveOffset
              pathD = `M ${arrow.x1} ${arrow.y1} C ${ctrlX} ${arrow.y1}, ${ctrlX} ${arrow.y2}, ${arrow.x2} ${arrow.y2}`
            }

            const strokeColor = isChangedArrow
              ? "#fbbf24"
              : isHighlighted
              ? "#818cf8"
              : "#38bdf8"
            const strokeWidth = isChangedArrow
              ? isHighlighted
                ? 2.8
                : 2.5
              : isHighlighted
              ? 2.6
              : 1.9
            const markerEnd = isChangedArrow
              ? "url(#viz-ptr-changed)"
              : isHighlighted
              ? "url(#viz-ptr-active)"
              : "url(#viz-ptr-default)"
            const filter = isChangedArrow
              ? "drop-shadow(0 0 5px rgba(251, 191, 36, 0.65))"
              : isHighlighted
              ? "drop-shadow(0 0 5px rgba(129, 140, 248, 0.7))"
              : undefined

            return (
              <path
                key={arrow.id}
                d={pathD}
                fill="none"
                stroke={strokeColor}
                strokeWidth={strokeWidth}
                strokeOpacity={opacity}
                style={{
                  filter,
                  transition: "stroke-opacity 160ms ease, stroke-width 160ms ease",
                }}
                markerEnd={markerEnd}
              />
            )
          })}
        </svg>
      </div>

      <div
        data-canvas-control="true"
        className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 z-20 flex items-center justify-between gap-2"
      >
        <div className="hidden items-center gap-1.5 rounded-md border border-border-subtle bg-surface/95 px-2 py-1 text-[10.5px] text-text-muted xl:inline-flex shadow-sm">
          <Move className="size-3 text-primary" />
          <span>Drag to pan • Scroll to zoom • Hover/Click to trace pointers</span>
        </div>

        <div className="pointer-events-auto ml-auto flex items-center gap-0.5 rounded-lg border border-border-subtle bg-surface/95 p-1 shadow-sm">
          <button
            type="button"
            onClick={() => zoomBy(-0.15)}
            title="Zoom Out"
            className="flex size-6 cursor-pointer items-center justify-center rounded text-text-secondary hover:bg-surface-secondary hover:text-text-primary transition-colors"
          >
            <Minus className="size-3" />
          </button>
          <span className="min-w-[38px] text-center font-mono text-[10px] font-semibold text-text-secondary tabular-nums">
            {Math.round(camera.scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(0.15)}
            title="Zoom In"
            className="flex size-6 cursor-pointer items-center justify-center rounded text-text-secondary hover:bg-surface-secondary hover:text-text-primary transition-colors"
          >
            <Plus className="size-3" />
          </button>
          <div className="mx-0.5 h-3.5 w-px bg-border-subtle" />
          <button
            type="button"
            onClick={() => fitToView(true)}
            title="Fit View"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 font-mono text-[10px] font-semibold text-primary hover:bg-surface-secondary transition-colors"
          >
            <Maximize2 className="size-3" />
            <span>Fit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectObject(null)
              fitToView(true)
            }}
            title="Reset Camera"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 font-mono text-[10px] font-semibold text-text-secondary hover:bg-surface-secondary hover:text-text-primary transition-colors"
          >
            <RotateCcw className="size-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </div>
  )
}
