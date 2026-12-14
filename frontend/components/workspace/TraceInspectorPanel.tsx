"use client"

import * as React from "react"
import { Box, Layers, Link2, Variable } from "lucide-react"
import type { HeapFieldValue, HeapObject, TraceStep } from "@/lib/visualizerTypes"
import { cn } from "@/lib/utils"

export interface TraceInspectorPanelProps {
  step: TraceStep | null
  prevStep?: TraceStep | null
  selectedObjectId: string | null
  onSelectObject: (objectId: string | null) => void
  className?: string
}

function renderValueCell(
  field: HeapFieldValue,
  heapMap: Map<string, HeapObject>,
  onSelectObject: (id: string) => void
) {
  if (field.refId) {
    const target = heapMap.get(field.refId)
    const label = target ? `<${target.type}> ${target.id}` : field.refId
    return (
      <button
        type="button"
        onClick={() => onSelectObject(field.refId!)}
        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#0284C7] hover:bg-cyan-500/20 dark:border-cyan-400/35 dark:bg-cyan-400/12 dark:text-cyan-300 dark:hover:bg-cyan-400/22 transition-colors"
      >
        <Link2 className="size-2.5 shrink-0" />
        <span>{label}</span>
      </button>
    )
  }

  if (field.value === "?") {
    return (
      <span
        title="Uninitialized value"
        className="rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.2 font-mono text-[10.5px] font-bold text-amber-600 dark:text-amber-300/85"
      >
        ?
      </span>
    )
  }

  const isNull =
    field.value === "nullptr" || field.value === "None" || field.value === "null"
  return (
    <span
      className={cn(
        "font-mono text-[11px]",
        isNull
          ? "italic text-[#94A3B8] dark:text-slate-500"
          : "font-semibold text-[#0F172A] dark:text-slate-100"
      )}
    >
      {field.value}
    </span>
  )
}

export function TraceInspectorPanel({
  step,
  prevStep = null,
  selectedObjectId,
  onSelectObject,
  className,
}: TraceInspectorPanelProps) {
  const heapMap = React.useMemo(() => {
    const map = new Map<string, HeapObject>()
    for (const obj of step?.heap || []) {
      map.set(obj.id, obj)
    }
    return map
  }, [step?.heap])

  const { changedLocals, changedGlobals, changedSelectedFields } = React.useMemo(() => {
    const cLocals = new Map<string, string | null>()
    const cGlobals = new Map<string, string | null>()
    const cFields = new Map<string, string | null>()

    if (!step || !prevStep) {
      return { changedLocals: cLocals, changedGlobals: cGlobals, changedSelectedFields: cFields }
    }

    const activeIdx = step.stack.findIndex((f) => f.isActive)
    const resolvedIdx = activeIdx >= 0 ? activeIdx : step.stack.length - 1
    const currFrame = resolvedIdx >= 0 ? step.stack[resolvedIdx] : null
    const prevFrame = resolvedIdx >= 0 ? prevStep.stack?.[resolvedIdx] : null
    if (currFrame && prevFrame && prevFrame.name === currFrame.name) {
      for (const [name, val] of Object.entries(currFrame.locals || {})) {
        const prevVal = prevFrame.locals?.[name]
        if (
          !prevVal ||
          prevVal.value !== val.value ||
          (prevVal.refId ?? null) !== (val.refId ?? null)
        ) {
          cLocals.set(name, prevVal ? prevVal.value : null)
        }
      }
    }

    for (const [name, val] of Object.entries(step.globals || {})) {
      const prevVal = prevStep.globals?.[name]
      if (
        !prevVal ||
        prevVal.value !== val.value ||
        (prevVal.refId ?? null) !== (val.refId ?? null)
      ) {
        cGlobals.set(name, prevVal ? prevVal.value : null)
      }
    }

    if (selectedObjectId) {
      const currObj = heapMap.get(selectedObjectId)
      const prevObj = prevStep.heap.find((o) => o.id === selectedObjectId)
      if (currObj && prevObj) {
        for (const [fieldName, fieldVal] of Object.entries(currObj.fields || {})) {
          const prevField = prevObj.fields?.[fieldName]
          if (
            !prevField ||
            prevField.value !== fieldVal.value ||
            (prevField.refId ?? null) !== (fieldVal.refId ?? null)
          ) {
            cFields.set(fieldName, prevField ? prevField.value : null)
          }
        }
      }
    }

    return { changedLocals: cLocals, changedGlobals: cGlobals, changedSelectedFields: cFields }
  }, [step, prevStep, selectedObjectId, heapMap])

  if (!step) {
    return (
      <div
        className={cn(
          "flex h-full flex-col items-center justify-center p-6 text-center text-xs text-[#64748B] dark:text-slate-400",
          className
        )}
      >
        No trace step loaded.
      </div>
    )
  }

  const activeFrame =
    step.stack.find((f) => f.isActive) || step.stack[step.stack.length - 1] || null
  const localEntries = Object.entries(activeFrame?.locals || {})
  const globalEntries = Object.entries(step.globals || {})
  const selectedObj = selectedObjectId ? heapMap.get(selectedObjectId) || null : null

  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-y-auto px-3.5 py-3.5 space-y-4 custom-description-scrollbar",
        className
      )}
    >
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            <Layers className="size-3 text-[#4F46E5] dark:text-indigo-400" />
            <span>Call Stack</span>
          </span>
          <span className="font-mono text-[10px] text-[#64748B] dark:text-slate-500">
            {step.stack.length} {step.stack.length === 1 ? "frame" : "frames"}
          </span>
        </div>

        <div className="space-y-1.5">
          {[...step.stack].reverse().map((frame) => (
            <div
              key={frame.id}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px]",
                frame.isActive
                  ? "border-amber-400/60 bg-amber-50 text-amber-900 dark:border-amber-400/45 dark:bg-amber-500/12 dark:text-amber-200 font-bold"
                  : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] dark:border-slate-800 dark:bg-[#0d101b] dark:text-slate-400"
              )}
            >
              <span className="truncate">{frame.name}()</span>
              <span className="shrink-0 rounded bg-black/5 dark:bg-white/5 px-1.5 py-0.5 text-[10px] tabular-nums">
                ln {frame.line}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
          <Variable className="size-3 text-[#0284C7] dark:text-cyan-400" />
          <span>Locals {activeFrame ? `· ${activeFrame.name}` : ""}</span>
        </span>
        {localEntries.length > 0 ? (
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d101b] divide-y divide-[#E2E8F0] dark:divide-slate-800/80">
            {localEntries.map(([name, val]) => {
              const isChanged = changedLocals.has(name)
              const prevVal = changedLocals.get(name) ?? null
              const tooltip = isChanged
                ? prevVal !== null
                  ? `${prevVal} → ${val.value}`
                  : `New: ${val.value}`
                : undefined
              return (
                <div
                  key={name}
                  title={tooltip}
                  className={cn(
                    "flex items-center justify-between gap-2 px-3 py-1.5 text-xs transition-colors",
                    isChanged && "bg-amber-500/12"
                  )}
                >
                  <span
                    className={cn(
                      "flex items-center gap-1.5 font-mono text-[11px] font-medium truncate",
                      isChanged
                        ? "text-amber-800 dark:text-amber-200 font-semibold"
                        : "text-[#475569] dark:text-slate-300"
                    )}
                  >
                    {isChanged && (
                      <span className="inline-block size-1.5 shrink-0 rounded-full bg-amber-400" />
                    )}
                    <span className="truncate">{name}</span>
                  </span>
                  <div className="shrink-0">
                    {renderValueCell(val, heapMap, onSelectObject)}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-[11px] italic text-[#94A3B8] dark:text-slate-500">
            No local variables in current frame.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
          <Variable className="size-3 text-[#7C3AED] dark:text-purple-400" />
          <span>Globals</span>
        </span>
        {globalEntries.length > 0 ? (
          <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d101b] divide-y divide-[#E2E8F0] dark:divide-slate-800/80">
            {globalEntries.map(([name, val]) => {
              const isChanged = changedGlobals.has(name)
              const prevVal = changedGlobals.get(name) ?? null
              const tooltip = isChanged
                ? prevVal !== null
                  ? `${prevVal} → ${val.value}`
                  : `New: ${val.value}`
                : undefined
              return (
                <div
                  key={name}
                  title={tooltip}
                  className={cn(
                    "flex items-center justify-between gap-2 px-3 py-1.5 text-xs transition-colors",
                    isChanged && "bg-amber-500/12"
                  )}
                >
                  <span
                    className={cn(
                      "flex items-center gap-1.5 font-mono text-[11px] font-medium truncate",
                      isChanged
                        ? "text-amber-800 dark:text-amber-200 font-semibold"
                        : "text-[#475569] dark:text-slate-300"
                    )}
                  >
                    {isChanged && (
                      <span className="inline-block size-1.5 shrink-0 rounded-full bg-amber-400" />
                    )}
                    <span className="truncate">{name}</span>
                  </span>
                  <div className="shrink-0">
                    {renderValueCell(val, heapMap, onSelectObject)}
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="text-[11px] italic text-[#94A3B8] dark:text-slate-500">
            No global variables.
          </p>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            <Box className="size-3 text-emerald-500" />
            <span>Selected Object</span>
          </span>
          {selectedObj && (
            <button
              type="button"
              onClick={() => onSelectObject(null)}
              className="cursor-pointer font-mono text-[10px] text-[#64748B] hover:text-[#111827] dark:text-slate-400 dark:hover:text-slate-200"
            >
              Clear
            </button>
          )}
        </div>

        {selectedObj ? (
          <div className="rounded-xl border border-[#4F46E5]/45 dark:border-indigo-500/45 bg-[#FFFFFF] dark:bg-[#131829] overflow-hidden shadow-xs">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 bg-[#EEF2FF]/70 dark:bg-indigo-500/12 px-3 py-2 font-mono text-[11px]">
              <span className="font-bold text-[#4F46E5] dark:text-indigo-300">
                {selectedObj.type}
              </span>
              <span className="rounded bg-white/80 dark:bg-[#0d101b] px-1.5 py-0.5 text-[10px] font-bold text-[#0284C7] dark:text-cyan-300">
                {selectedObj.id}
                {selectedObj.label ? ` · ${selectedObj.label}` : ""}
              </span>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800/80">
              {Object.entries(selectedObj.fields).map(([fieldName, fieldVal]) => {
                const isChanged = changedSelectedFields.has(fieldName)
                const prevVal = changedSelectedFields.get(fieldName) ?? null
                const tooltip = isChanged
                  ? prevVal !== null
                    ? `${prevVal} → ${fieldVal.value}`
                    : `New: ${fieldVal.value}`
                  : undefined
                return (
                  <div
                    key={fieldName}
                    title={tooltip}
                    className={cn(
                      "flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors",
                      isChanged && "bg-amber-500/12"
                    )}
                  >
                    <span
                      className={cn(
                        "flex items-center gap-1.5 font-mono text-[11px]",
                        isChanged
                          ? "text-amber-800 dark:text-amber-200 font-semibold"
                          : "text-[#475569] dark:text-slate-300"
                      )}
                    >
                      {isChanged && (
                        <span className="inline-block size-1.5 shrink-0 rounded-full bg-amber-400" />
                      )}
                      <span>.{fieldName}</span>
                    </span>
                    {renderValueCell(fieldVal, heapMap, onSelectObject)}
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] dark:border-slate-800 p-3 text-center text-[11px] text-[#64748B] dark:text-slate-500">
            Click any heap object on the grid canvas or a pointer chip above to inspect its fields.
          </div>
        )}
      </section>
    </div>
  )
}
