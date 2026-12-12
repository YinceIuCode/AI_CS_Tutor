"use client"

import * as React from "react"
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Code2,
  Cpu,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Terminal,
  XCircle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import type {
  JudgeVerdict,
  NodeProblemVersion,
  SubmissionRecord,
} from "@/services"

export function getVerdictBadgeMeta(verdict: JudgeVerdict | string) {
  const code = String(verdict || "WA").toUpperCase()
  switch (code) {
    case "AC":
      return {
        code: "AC",
        label: "Accepted",
        className:
          "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300",
        dotClass: "bg-emerald-500",
        Icon: CheckCircle2,
      }
    case "CE":
      return {
        code: "CE",
        label: "Compile Error",
        className:
          "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300",
        dotClass: "bg-amber-500",
        Icon: AlertTriangle,
      }
    case "TLE":
      return {
        code: "TLE",
        label: "Time Limit",
        className:
          "border-orange-500/35 bg-orange-500/12 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300",
        dotClass: "bg-orange-500",
        Icon: Clock,
      }
    case "MLE":
      return {
        code: "MLE",
        label: "Memory Limit",
        className:
          "border-orange-500/35 bg-orange-500/12 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300",
        dotClass: "bg-orange-500",
        Icon: Cpu,
      }
    case "CONSTRAINT_VIOLATION":
      return {
        code: "RULE",
        label: "Constraint Violation",
        className:
          "border-violet-500/35 bg-violet-500/12 text-violet-700 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-300",
        dotClass: "bg-violet-500",
        Icon: AlertTriangle,
      }
    case "RE":
      return {
        code: "RE",
        label: "Runtime Error",
        className:
          "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300",
        dotClass: "bg-rose-500",
        Icon: XCircle,
      }
    case "WA":
    default:
      return {
        code: "WA",
        label: "Wrong Answer",
        className:
          "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300",
        dotClass: "bg-rose-500",
        Icon: XCircle,
      }
  }
}

export function formatSubmissionTime(isoString?: string | null): string {
  if (!isoString) return "Just now"
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return "Unknown"
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (diffSec < 60) return "Just now"
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export interface SubmissionsHistoryPanelProps {
  submissions: SubmissionRecord[]
  problems: NodeProblemVersion[]
  isLoading: boolean
  error: string | null
  selectedProblemFilter: string
  activeProblemId?: string | null
  onChangeProblemFilter: (problemId: string) => void
  onRefresh: () => void
  onSelectSubmission: (submission: SubmissionRecord) => void
  onRedoProblem: (problemId: string, mode: "fresh" | "code", code?: string) => void
  className?: string
}

export function SubmissionsHistoryPanel({
  submissions,
  problems,
  isLoading,
  error,
  selectedProblemFilter,
  activeProblemId,
  onChangeProblemFilter,
  onRefresh,
  onSelectSubmission,
  onRedoProblem,
  className,
}: SubmissionsHistoryPanelProps) {
  const filteredSubmissions = React.useMemo(() => {
    if (selectedProblemFilter === "all") return submissions
    return submissions.filter((s) => s.problemId === selectedProblemFilter)
  }, [submissions, selectedProblemFilter])

  const selectedProblemObj = React.useMemo(
    () =>
      selectedProblemFilter === "all"
        ? null
        : problems.find((p) => p.problemId === selectedProblemFilter) || null,
    [problems, selectedProblemFilter]
  )

  return (
    <div
      aria-label="Submission History"
      className={cn(
        "flex h-full min-h-0 flex-col bg-[#FFFFFF] dark:bg-surface-secondary text-[#111827] dark:text-text-primary",
        className
      )}
    >
      {/* Filter & Actions Bar */}
      <div className="shrink-0 space-y-2 border-b border-[#D1D8E3] dark:border-border-subtle bg-[#F8FAFC] dark:bg-surface px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <History className="size-3.5 shrink-0 text-[#4F46E5] dark:text-[#7aa2f7]" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#111827] dark:text-slate-200 truncate">
              Submissions ({filteredSubmissions.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            title="Refresh submissions"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#121520] px-2 font-mono text-[10px] font-semibold text-[#4B5563] dark:text-slate-300 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={cn("size-2.5", isLoading && "animate-spin")} />
            <span>Refresh</span>
          </button>
        </div>

        {problems.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeProblemFilter("all")}
              className={cn(
                "cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors",
                selectedProblemFilter === "all"
                  ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500/60 dark:bg-indigo-500/20 dark:text-indigo-200"
                  : "border-[#D1D8E3] bg-[#FFFFFF] text-[#4B5563] hover:border-[#4F46E5]/50 dark:border-slate-800 dark:bg-[#121520] dark:text-slate-400"
              )}
            >
              All ({submissions.length})
            </button>
            {problems.map((prob, idx) => {
              const isSelected = selectedProblemFilter === prob.problemId
              const isPracticingThis = activeProblemId === prob.problemId
              return (
                <button
                  key={prob.problemId}
                  type="button"
                  onClick={() => onChangeProblemFilter(prob.problemId)}
                  title={prob.title}
                  className={cn(
                    "inline-flex max-w-[190px] cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors",
                    isSelected
                      ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500/60 dark:bg-indigo-500/20 dark:text-indigo-200"
                      : "border-[#D1D8E3] bg-[#FFFFFF] text-[#4B5563] hover:border-[#4F46E5]/50 dark:border-slate-800 dark:bg-[#121520] dark:text-slate-400"
                  )}
                >
                  {prob.isCurrent ? (
                    <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                  ) : (
                    <Archive className="size-2.5 shrink-0 text-amber-500" />
                  )}
                  <span className="truncate">
                    {prob.isCurrent ? "Current" : `v${problems.length - idx}`}: {prob.title}
                  </span>
                  {isPracticingThis && (
                    <span className="shrink-0 text-[9px] text-[#4F46E5] dark:text-indigo-300">
                      •
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {selectedProblemObj && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] px-2.5 py-1.5">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold text-[#111827] dark:text-slate-100">
                {selectedProblemObj.title}
              </p>
              <p className="font-mono text-[10px] text-[#6B7280] dark:text-slate-400">
                {selectedProblemObj.isCurrent ? "Current active problem" : "Archived problem"} •{" "}
                {selectedProblemObj.submissionCount} attempts
              </p>
            </div>
            <button
              type="button"
              onClick={() => onRedoProblem(selectedProblemObj.problemId, "fresh")}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[#4F46E5] hover:bg-[#4338CA] px-2.5 py-1 font-mono text-[10px] font-bold text-white transition-colors"
            >
              <RotateCcw className="size-2.5" />
              <span>Redo</span>
            </button>
          </div>
        )}
      </div>

      {/* Submission List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 custom-description-scrollbar">
        {isLoading && submissions.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-[#6B7280] dark:text-slate-400">
            <Loader2 className="size-5 animate-spin text-[#4F46E5] dark:text-[#7aa2f7]" />
            <span>Loading submissions...</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="size-4 shrink-0" />
              <span>Could not load submissions</span>
            </div>
            <p className="text-[11px] opacity-90">{error}</p>
            <button
              type="button"
              onClick={onRefresh}
              className="cursor-pointer rounded-md border border-rose-400/50 bg-white dark:bg-[#121520] px-2.5 py-1 text-[11px] font-semibold"
            >
              Try Again
            </button>
          </div>
        ) : filteredSubmissions.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d0f17]/50 px-4 py-10 text-center space-y-2">
            <div className="flex size-10 items-center justify-center rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] text-[#6B7280] dark:text-slate-400">
              <Terminal className="size-4" />
            </div>
            <p className="text-xs font-bold text-[#111827] dark:text-slate-200">
              No submissions yet
            </p>
            <p className="max-w-[240px] text-[11px] leading-relaxed text-[#6B7280] dark:text-slate-400">
              Click <span className="font-semibold text-[#4F46E5] dark:text-indigo-300">Submit</span> in the editor to grade your solution and record your submission history here.
            </p>
          </div>
        ) : (
          filteredSubmissions.map((sub) => {
            const meta = getVerdictBadgeMeta(sub.verdict)
            const VerdictIcon = meta.Icon
            return (
              <div
                key={sub.id}
                onClick={() => onSelectSubmission(sub)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    onSelectSubmission(sub)
                  }
                }}
                className="group cursor-pointer rounded-xl border border-[#D1D8E3] dark:border-slate-800/90 bg-[#F8FAFC] dark:bg-[#0d0f17]/70 p-3 transition-all hover:border-[#4F46E5]/70 hover:bg-[#FFFFFF] dark:hover:border-indigo-500/50 dark:hover:bg-[#141826] shadow-2xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-bold",
                      meta.className
                    )}
                  >
                    <VerdictIcon className="size-3 shrink-0" />
                    <span>{meta.label}</span>
                  </span>

                  <span className="font-mono text-[10px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                    {formatSubmissionTime(sub.submittedAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-[#111827] dark:text-slate-100">
                      {sub.problemTitle}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase",
                        sub.isCurrentProblem
                          ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                          : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                      )}
                    >
                      {sub.isCurrentProblem ? "Current" : "Archived"}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5 font-mono text-[10.5px] text-[#4B5563] dark:text-slate-400 tabular-nums">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#111827] dark:text-slate-200">
                      {sub.passedCount}/{sub.totalCount} tests
                    </span>
                    <span>•</span>
                    <span>{sub.runtimeMs} ms</span>
                    <span>•</span>
                    <span>{sub.memoryMb}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <Code2 className="size-2.5" />
                      {sub.language}
                    </span>
                  </div>

                  {sub.canRedo && sub.problemId && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onRedoProblem(sub.problemId!, "fresh")
                      }}
                      title="Redo this problem from starter code"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-bold text-[#4F46E5] opacity-90 group-hover:opacity-100 hover:bg-[#E0E7FF] dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25 transition-colors"
                    >
                      <RotateCcw className="size-2.5" />
                      <span>Redo</span>
                    </button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

export default SubmissionsHistoryPanel
