"use client"

import * as React from "react"
import {
  AlertCircle,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Terminal,
} from "lucide-react"
import type { TraceStep } from "@/lib/visualizerTypes"
import type { ExecutionResult } from "@/services"
import { CodeAnalysisPanel } from "@/components/workspace/CodeAnalysisPanel"
import { cn } from "@/lib/utils"

export interface PlaybackConsolePanelProps {
  isVisualizing: boolean
  stepIndex: number
  totalSteps: number
  currentStep: TraceStep | null
  isPlaying: boolean
  playbackSpeed: 0.5 | 1 | 2
  onStepChange: (nextIdx: number) => void
  onTogglePlay: () => void
  onResetPlayback: () => void
  onSpeedChange: (speed: 0.5 | 1 | 2) => void
  executionStatus: "idle" | "running" | "success" | "failed"
  activeAction: "run" | "submit" | null
  executionResult: ExecutionResult | null
  sampleTestCases?: Array<{ input: string; output?: string; expected?: string }>
  isOutdated: boolean
  onRunCode: () => void
  onFocusFaultyLine?: (line?: number) => void
  runtimeError?: { message: string; line: number } | null
  className?: string
}

const SPEEDS: Array<0.5 | 1 | 2> = [0.5, 1, 2]

export function PlaybackConsolePanel({
  isVisualizing,
  stepIndex,
  totalSteps,
  currentStep,
  isPlaying,
  playbackSpeed,
  onStepChange,
  onTogglePlay,
  onResetPlayback,
  onSpeedChange,
  executionStatus,
  activeAction,
  executionResult,
  sampleTestCases,
  isOutdated,
  onRunCode,
  onFocusFaultyLine,
  runtimeError,
  className,
}: PlaybackConsolePanelProps) {
  const [consoleTab, setConsoleTab] = React.useState<"stdout" | "stderr" | "tests">("stdout")

  React.useEffect(() => {
    if (!isVisualizing) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          Boolean(target.closest(".monaco-editor")))
      ) {
        return
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        onStepChange(Math.max(0, stepIndex - 1))
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        onStepChange(Math.min(Math.max(0, totalSteps - 1), stepIndex + 1))
      } else if (e.key === " ") {
        e.preventDefault()
        onTogglePlay()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [isVisualizing, stepIndex, totalSteps, onStepChange, onTogglePlay])

  const activeStdout = isVisualizing
    ? currentStep?.stdout || ""
    : executionResult?.stdout || ""
  const activeStderr = isVisualizing
    ? currentStep?.stderr || runtimeError?.message || ""
    : executionResult?.status === "failed"
    ? executionResult?.errorMessage || ""
    : ""

  const maxIndex = Math.max(0, totalSteps - 1)

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col overflow-hidden bg-[#FFFFFF] dark:bg-[#111420]",
        className
      )}
    >
      <div className="shrink-0 border-b border-[#D1D8E3] dark:border-slate-800/90 bg-[#F8FAFC] dark:bg-[#0d0f17] px-3 py-2 space-y-2 select-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!isVisualizing || stepIndex === 0}
              onClick={onResetPlayback}
              title="Reset to Step 1"
              className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#141824] text-[#475569] dark:text-slate-300 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <RotateCcw className="size-3" />
            </button>
            <button
              type="button"
              disabled={!isVisualizing || stepIndex <= 0}
              onClick={() => onStepChange(Math.max(0, stepIndex - 1))}
              title="Previous Step (←)"
              className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#141824] text-[#475569] dark:text-slate-300 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <SkipBack className="size-3" />
            </button>
            <button
              type="button"
              disabled={!isVisualizing || totalSteps === 0}
              onClick={onTogglePlay}
              title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-[#4F46E5] px-2.5 text-[11px] font-bold text-white hover:bg-[#4338CA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {isPlaying ? <Pause className="size-3" /> : <Play className="size-3 fill-current" />}
              <span>{isPlaying ? "Pause" : "Play"}</span>
            </button>
            <button
              type="button"
              disabled={!isVisualizing || stepIndex >= maxIndex}
              onClick={() => onStepChange(Math.min(maxIndex, stepIndex + 1))}
              title="Next Step (→)"
              className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#141824] text-[#475569] dark:text-slate-300 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <SkipForward className="size-3" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {runtimeError && (
              <button
                type="button"
                onClick={() => setConsoleTab("stderr")}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-400/50 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="size-3" />
                <span>Crash · ln {runtimeError.line}</span>
              </button>
            )}
            {currentStep && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-50 dark:border-amber-400/35 dark:bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                line {currentStep.line} · {currentStep.funcName}
              </span>
            )}

            <div className="flex items-center rounded-md border border-[#D1D8E3] dark:border-slate-800 bg-[#E4E9F2] dark:bg-[#131622] p-0.5 font-mono text-[10px]">
              {SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onSpeedChange(spd)}
                  className={cn(
                    "cursor-pointer rounded px-1.5 py-0.5 font-semibold transition-colors",
                    playbackSpeed === spd
                      ? "bg-[#FFFFFF] text-[#4F46E5] shadow-xs dark:bg-indigo-500/25 dark:text-indigo-200"
                      : "text-[#64748B] hover:text-[#111827] dark:text-slate-400 dark:hover:text-slate-200"
                  )}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <input
            type="range"
            min={0}
            max={maxIndex}
            value={Math.min(stepIndex, maxIndex)}
            disabled={!isVisualizing || totalSteps <= 1}
            onChange={(e) => onStepChange(Number(e.target.value))}
            aria-label="Execution timeline"
            className="h-1.5 flex-1 cursor-pointer accent-[#4F46E5] disabled:opacity-40"
          />
          <span className="shrink-0 font-mono text-[10.5px] font-semibold text-[#475569] dark:text-slate-300 tabular-nums">
            {isVisualizing ? `step ${stepIndex + 1} / ${totalSteps}` : "step 0 / 0"}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/70 px-3 py-1.5 select-none">
        <div className="flex items-center gap-1">
          {(
            [
              { id: "stdout", label: "stdout" },
              { id: "stderr", label: "stderr" },
              { id: "tests", label: "Test Cases" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setConsoleTab(tab.id)}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[10.5px] font-semibold transition-colors",
                consoleTab === tab.id
                  ? "bg-[#FFFFFF] text-[#4F46E5] border border-[#C7D2FE] shadow-xs dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/40"
                  : "text-[#64748B] hover:text-[#111827] dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              <span>{tab.label}</span>
              {tab.id === "stderr" && activeStderr && (
                <AlertCircle className="size-3 text-rose-500" />
              )}
            </button>
          ))}
        </div>
        <span className="hidden font-mono text-[9.5px] text-[#64748B] dark:text-slate-500 sm:inline">
          ← / → step · Space play
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {consoleTab === "tests" ? (
          <CodeAnalysisPanel
            status={executionStatus}
            activeAction={activeAction}
            executionResult={executionResult}
            sampleTestCases={sampleTestCases}
            isOutdated={isOutdated}
            onRunCode={onRunCode}
            onFocusFaultyLine={onFocusFaultyLine}
            className="h-full w-full flex flex-col overflow-hidden bg-transparent border-none rounded-none p-2.5"
          />
        ) : consoleTab === "stdout" ? (
          <div className="h-full overflow-y-auto p-3 custom-description-scrollbar">
            {activeStdout ? (
              <pre className="whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-[#0F172A] dark:text-emerald-300">
                {activeStdout}
              </pre>
            ) : (
              <div className="flex h-full items-center justify-center gap-2 font-mono text-xs text-[#94A3B8] dark:text-slate-500">
                <Terminal className="size-3.5" />
                <span>No stdout output yet.</span>
              </div>
            )}
          </div>
        ) : (
          <div className="h-full overflow-y-auto p-3 custom-description-scrollbar">
            {activeStderr ? (
              <pre className="whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-rose-600 dark:text-rose-300">
                {activeStderr}
              </pre>
            ) : (
              <div className="flex h-full items-center justify-center gap-2 font-mono text-xs text-[#94A3B8] dark:text-slate-500">
                <Terminal className="size-3.5" />
                <span>No stderr errors.</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
