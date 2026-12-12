"use client"

import * as React from "react"
import Editor from "@monaco-editor/react"
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  FileCode2,
  Lock,
  RotateCcw,
  Terminal,
  X,
  XCircle,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { normalizeTaskToProblemDetail } from "@/lib/problemDetail"
import { ProblemDescriptionPanel } from "@/components/workspace/ProblemDescriptionPanel"
import {
  formatSubmissionTime,
  getVerdictBadgeMeta,
} from "@/components/workspace/SubmissionsHistoryPanel"
import type { SubmissionRecord } from "@/services"

export interface SubmissionReviewModalProps {
  submission: SubmissionRecord | null
  monacoTheme: string
  onClose: () => void
  onLoadCodeIntoEditor: (submission: SubmissionRecord) => void
  onRedoProblemFresh: (submission: SubmissionRecord) => void
}

function resolveMonacoLanguage(lang?: string): string {
  const lower = String(lang || "").trim().toLowerCase()
  if (lower.includes("python") || lower === "py") return "python"
  if (lower === "c") return "c"
  return "cpp"
}

export function SubmissionReviewModal({
  submission,
  monacoTheme,
  onClose,
  onLoadCodeIntoEditor,
  onRedoProblemFresh,
}: SubmissionReviewModalProps) {
  const [copiedCode, setCopiedCode] = React.useState(false)
  const [showStdout, setShowStdout] = React.useState(false)

  React.useEffect(() => {
    setCopiedCode(false)
    setShowStdout(false)
  }, [submission?.id])

  React.useEffect(() => {
    if (!submission) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [submission, onClose])

  const normalizedProblem = React.useMemo(() => {
    if (!submission?.problem) return null
    return normalizeTaskToProblemDetail(submission.problem, submission.problemTitle)
  }, [submission])

  if (!submission) return null

  const meta = getVerdictBadgeMeta(submission.verdict)
  const VerdictIcon = meta.Icon
  const lineCount = submission.code ? submission.code.split("\n").length : 0

  const handleCopyCode = () => {
    if (!submission.code || !navigator?.clipboard) return
    navigator.clipboard.writeText(submission.code).catch(() => {})
    setCopiedCode(true)
    window.setTimeout(() => setCopiedCode(false), 1800)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Submission Review: ${submission.problemTitle}`}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 p-3 sm:p-5 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="flex h-[90vh] w-full max-w-[1360px] flex-col overflow-hidden rounded-2xl border border-[#D1D8E3] dark:border-slate-800 bg-[#EEF1F6] dark:bg-[#0b0d14] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#111420] px-4 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-bold",
                meta.className
              )}
            >
              <VerdictIcon className="size-3.5 shrink-0" />
              <span>{meta.label}</span>
            </span>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-bold text-[#111827] dark:text-slate-100">
                  {submission.problemTitle}
                </h2>
                <span
                  className={cn(
                    "shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase",
                    submission.isCurrentProblem
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                  )}
                >
                  {submission.isCurrentProblem ? "Current" : "Archived"}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                <span>
                  {submission.passedCount}/{submission.totalCount} tests passed
                </span>
                <span>•</span>
                <span>{submission.runtimeMs} ms</span>
                <span>•</span>
                <span>{submission.memoryMb}</span>
                <span>•</span>
                <span>{submission.language}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" />
                  {formatSubmissionTime(submission.submittedAt)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {submission.canRedo ? (
              <>
                <button
                  type="button"
                  onClick={() => onLoadCodeIntoEditor(submission)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-3 text-xs font-bold text-[#4F46E5] hover:bg-[#E0E7FF] dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:bg-indigo-500/25 transition-colors"
                >
                  <FileCode2 className="size-3.5" />
                  <span>Load Code into Editor</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRedoProblemFresh(submission)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-3 text-xs font-bold text-white shadow-sm transition-colors"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Redo Problem Fresh</span>
                </button>
              </>
            ) : (
              <span
                title="This older problem aged out of the node's 10-problem archive; code & snapshot remain viewable."
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#121520] px-2.5 py-1 font-mono text-[10.5px] text-[#6B7280] dark:text-slate-400"
              >
                <Archive className="size-3" />
                <span>Read-only snapshot</span>
              </span>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close submission review"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#121520] text-[#4B5563] dark:text-slate-300 hover:border-[#4F46E5] hover:text-[#4F46E5] transition-colors"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        {/* Side-by-Side Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-hidden">
          {/* Left Pane: Corresponding Problem Statement */}
          <div className="lg:col-span-5 min-h-0 flex flex-col overflow-hidden rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#111420] shadow-sm">
            {normalizedProblem ? (
              <ProblemDescriptionPanel
                problem={normalizedProblem}
                taskTitle={submission.problemTitle}
                className="h-full min-h-0 flex-1 w-full bg-transparent border-none rounded-none"
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-6 text-center space-y-2.5">
                <div className="flex size-10 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/10 text-amber-500">
                  <Archive className="size-5" />
                </div>
                <h3 className="text-sm font-bold text-[#111827] dark:text-slate-100">
                  Legacy Submission Snapshot
                </h3>
                <p className="max-w-sm text-xs leading-relaxed text-[#6B7280] dark:text-slate-400">
                  This submission was recorded before problem-version snapshots were enabled and the node&apos;s problem was since replaced. You can still review your submitted code and test results on the right.
                </p>
              </div>
            )}
          </div>

          {/* Right Pane: Submitted Code + Test Case Results */}
          <div className="lg:col-span-7 min-h-0 flex flex-col gap-3 overflow-hidden">
            {/* Read-only Monaco Code Card */}
            <div className="flex flex-col min-h-[260px] flex-[3] overflow-hidden rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#111420] shadow-sm">
              <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d0f17] px-3">
                <div className="flex items-center gap-2 font-mono text-xs">
                  <Code2 className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                  <span className="font-bold text-[#111827] dark:text-slate-200">
                    Submitted Code
                  </span>
                  <span className="rounded bg-[#E4E9F2] dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-[#4B5563] dark:text-slate-300">
                    {submission.language}
                  </span>
                  <span className="text-[10.5px] text-[#6B7280] dark:text-slate-400">
                    {lineCount} lines
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#121520] px-2.5 font-mono text-[10.5px] font-semibold text-[#4B5563] dark:text-slate-300 hover:border-[#4F46E5] hover:text-[#4F46E5] transition-colors"
                >
                  {copiedCode ? (
                    <>
                      <Check className="size-3 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex-1 min-h-0 bg-[#F8FAFC] dark:bg-[#0b0d14]">
                <Editor
                  height="100%"
                  language={resolveMonacoLanguage(submission.language)}
                  theme={monacoTheme}
                  value={submission.code}
                  options={{
                    readOnly: true,
                    domReadOnly: true,
                    minimap: { enabled: false },
                    fontSize: 12.5,
                    lineHeight: 19,
                    fontFamily:
                      "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                    scrollBeyondLastLine: false,
                    padding: { top: 10, bottom: 10 },
                    automaticLayout: true,
                    scrollbar: {
                      verticalScrollbarSize: 8,
                      horizontalScrollbarSize: 8,
                    },
                  }}
                />
              </div>
            </div>

            {/* Test Cases & Diagnostics Card */}
            <div className="flex flex-col min-h-[160px] flex-[2] overflow-hidden rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#111420] shadow-sm">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d0f17] px-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#111827] dark:text-slate-200">
                  <Terminal className="size-3.5 text-[#4F46E5] dark:text-[#7aa2f7]" />
                  <span>Judge Results</span>
                </div>
                <span className="font-mono text-[10.5px] font-semibold text-[#4B5563] dark:text-slate-400 tabular-nums">
                  {submission.passedCount}/{submission.totalCount} Passed
                </span>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 custom-description-scrollbar">
                {submission.errorMessage && (
                  <div className="rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-200 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      <span>Diagnostics</span>
                    </div>
                    <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed">
                      {submission.errorMessage}
                    </pre>
                  </div>
                )}

                {submission.testCases.length > 0 ? (
                  <div className="space-y-2">
                    {submission.testCases.map((tc, idx) => (
                      <div
                        key={`${tc.id}-${idx}`}
                        className={cn(
                          "rounded-lg border p-2.5 text-xs space-y-1.5",
                          tc.passed
                            ? "border-emerald-500/25 bg-emerald-500/5"
                            : "border-rose-500/30 bg-rose-500/5"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-[#111827] dark:text-slate-200">
                            {tc.passed ? (
                              <CheckCircle2 className="size-3.5 text-emerald-500" />
                            ) : (
                              <XCircle className="size-3.5 text-rose-500" />
                            )}
                            <span>{tc.label}</span>
                            {tc.hidden && (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-500/15 px-1.5 py-0.2 text-[9.5px] font-semibold text-[#6B7280] dark:text-slate-400">
                                <Lock className="size-2.5" />
                                Hidden
                              </span>
                            )}
                          </div>
                          <span
                            className={cn(
                              "font-mono text-[10px] font-bold uppercase",
                              tc.passed
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-600 dark:text-rose-400"
                            )}
                          >
                            {tc.passed ? "Passed" : tc.error || "Failed"}
                          </span>
                        </div>

                        {!tc.hidden && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[10.5px]">
                            <div>
                              <span className="block text-[9.5px] uppercase text-[#6B7280] dark:text-slate-400">
                                Input
                              </span>
                              <pre className="mt-0.5 rounded border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#0d0f17] p-1.5 text-[#111827] dark:text-slate-200 overflow-x-auto whitespace-pre-wrap">
                                {tc.input || "(empty)"}
                              </pre>
                            </div>
                            <div>
                              <span className="block text-[9.5px] uppercase text-[#6B7280] dark:text-slate-400">
                                Expected
                              </span>
                              <pre className="mt-0.5 rounded border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#0d0f17] p-1.5 text-emerald-700 dark:text-emerald-300 overflow-x-auto whitespace-pre-wrap">
                                {tc.expected || "(empty)"}
                              </pre>
                            </div>
                            <div>
                              <span className="block text-[9.5px] uppercase text-[#6B7280] dark:text-slate-400">
                                Actual
                              </span>
                              <pre
                                className={cn(
                                  "mt-0.5 rounded border p-1.5 overflow-x-auto whitespace-pre-wrap",
                                  tc.passed
                                    ? "border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#0d0f17] text-[#111827] dark:text-slate-200"
                                    : "border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                )}
                              >
                                {tc.actual || "(empty)"}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="font-mono text-[11px] text-[#6B7280] dark:text-slate-400">
                    No individual test case breakdown recorded for this submission.
                  </p>
                )}

                {submission.stdout && (
                  <div className="rounded-lg border border-[#D1D8E3] dark:border-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowStdout((prev) => !prev)}
                      className="flex w-full cursor-pointer items-center justify-between bg-[#F8FAFC] dark:bg-[#0d0f17] px-2.5 py-1.5 text-[11px] font-semibold text-[#4B5563] dark:text-slate-300"
                    >
                      <span>Program Output (stdout)</span>
                      {showStdout ? (
                        <ChevronUp className="size-3.5" />
                      ) : (
                        <ChevronDown className="size-3.5" />
                      )}
                    </button>
                    {showStdout && (
                      <pre className="border-t border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#0b0d14] p-2.5 font-mono text-[11px] text-[#111827] dark:text-slate-200 whitespace-pre-wrap">
                        {submission.stdout}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default SubmissionReviewModal
