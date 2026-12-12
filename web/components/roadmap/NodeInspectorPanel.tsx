"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CloudUpload,
  FileText,
  GitBranch,
  History,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  Trophy,
  X,
} from "lucide-react"
import { ActionButton } from "@/components/ui/action-button"
import { markRoadmapTourCompleteForWorkspace } from "@/components/OnboardingTour"
import { useAuth } from "@/hooks"
import { isCapstoneRoadmapNode } from "@/lib/graphLayout"
import { buildWorkspaceUrl } from "@/lib/workspaceUrl"
import { getNodeXpBreakdown } from "@/services/gamificationService"
import type { NodeTaskStreamStage } from "@/services"
import { formatNormalizedDifficulty, getNormalizedDifficulty } from "./ragTypes"

export interface InspectorPrerequisite {
  id: string
  shortCode?: string
  label: string
  status?: string
}

export interface NodeInspectorPanelProps {
  node: any
  prerequisiteNodes: InspectorPrerequisite[]
  matchedFileNames: string[]
  lectureFiles: { id: string; name: string }[]
  needsLazyGen: boolean
  isGenerating: boolean
  isEntering?: boolean
  nodeGenStage: NodeTaskStreamStage
  nodeGenRagDetail: string
  nodeGenChars: number
  nodeGenPercent: number
  nodeGenElapsedSec: number
  onClose: () => void
  onSelectNode: (nodeId: string) => void
  onEnterWorkspace: (node: any, querySuffix?: string) => void
  onCancelGeneration: () => void
  onRefreshNode: (nodeId: string) => void
  onTriggerUploadSlide: () => void
  onLinkExistingFile: (fileId: string, nodeId: string) => void
}

const NODE_TASK_PIPELINE_STEPS: {
  id: Exclude<NodeTaskStreamStage, "done" | "error">
  label: string
}[] = [
  { id: "retrieving", label: "Retrieving slide context (RAG)" },
  { id: "generating", label: "Synthesizing lesson & quiz" },
  { id: "saving", label: "Preparing Workspace" },
]

export function NodeInspectorPanel({
  node,
  prerequisiteNodes,
  matchedFileNames,
  lectureFiles,
  needsLazyGen,
  isGenerating,
  isEntering = false,
  nodeGenStage,
  nodeGenRagDetail,
  nodeGenChars,
  nodeGenPercent,
  nodeGenElapsedSec,
  onClose,
  onSelectNode,
  onEnterWorkspace,
  onCancelGeneration,
  onRefreshNode,
  onTriggerUploadSlide,
  onLinkExistingFile,
}: NodeInspectorPanelProps) {
  const router = useRouter()
  const { currentUser } = useAuth()
  const [showLinkList, setShowLinkList] = React.useState(false)
  const [openingTaskId, setOpeningTaskId] = React.useState<string | null>(null)

  React.useEffect(() => {
    setShowLinkList(false)
    setOpeningTaskId(null)
  }, [node?.id])

  if (!node) return null

  const tasks: any[] = Array.isArray(node.tasks) ? node.tasks : []
  const totalTasks = tasks.length || node.totalTasks || 0
  const completedTasks = node.completedTasks ?? 0
  const progress = node.progress ?? 0
  const isLocked = node.status === "locked"
  const isCompleted = node.status === "completed"
  const isCapstone = isCapstoneRoadmapNode(node)
  const isPrefetching = Boolean(node.isPrefetching) && tasks.length === 0
  const hasGeneratedContent = totalTasks > 0 || Boolean(node.hasGeneratedTasks)
  const isUngrounded = node.groundingStatus === "ungrounded"
  const hasUpdateAvailable =
    node.groundingStatus === "update_available" && !isLocked && hasGeneratedContent

  const taskTypeBadgeClass = (taskType?: string) => {
    const t = String(taskType || "").toLowerCase()
    if (t === "quiz") {
      return "bg-violet-500/12 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300"
    }
    if (t === "coding") {
      return "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
    }
    return "bg-sky-500/12 text-[#1D6FA5] dark:bg-[#7aa2f7]/15 dark:text-[#7dcfff]"
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-[#F8FBFE] dark:bg-transparent">
      <div className="flex shrink-0 items-center justify-between border-b border-[#C5DCEF]/80 dark:border-[#292e42]/80 bg-[#F5FAFE]/90 dark:bg-[#16161e]/80 px-3 py-1.5">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold text-[#1D6FA5] hover:bg-[#D8EEFA] dark:text-[#7aa2f7] dark:hover:bg-[#24283b] transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          <span>Overview</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Inspector"
          className="flex size-6 cursor-pointer items-center justify-center rounded-md border border-[#C5DCEF]/80 bg-[#FFFFFF] text-[#4B6B88] hover:text-[#0F2942] dark:border-[#292e42] dark:bg-[#16161e] dark:text-slate-400 dark:hover:text-[#c0caf5] transition-colors"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3.5 custom-description-scrollbar">
        <div className="space-y-2.5">
          <div className="flex items-start gap-2.5">
            <div
              className={`flex size-9 shrink-0 items-center justify-center rounded-xl border-2 font-mono text-xs font-extrabold ${
                isCapstone
                  ? "border-amber-500/70 bg-amber-50 text-amber-700 dark:border-amber-400/60 dark:bg-amber-500/15 dark:text-amber-300"
                  : isCompleted
                  ? "border-[#15803D] bg-[#DCFCE7] text-[#15803D] dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-400"
                  : !isLocked
                  ? "border-[#1D6FA5] bg-[#D8EEFA] text-[#0F4C75] dark:border-[#60a5fa]/60 dark:bg-[#60a5fa]/15 dark:text-[#60a5fa]"
                  : "border-[#C5DCEF] bg-[#F1F5F9] text-[#6B8DAA] dark:border-[#3b4261] dark:bg-[#24283b] dark:text-[#565f89]"
              }`}
            >
              {isCapstone ? (
                <Trophy className="size-4" />
              ) : isCompleted ? (
                <Check className="size-4 stroke-[2.75]" />
              ) : isLocked ? (
                <Lock className="size-3.5" />
              ) : (
                node.shortCode || "01"
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold leading-snug text-[#0F2942] dark:text-white">
                {node.label}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {isCapstone && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-300">
                    <Trophy className="size-2.5" />
                    Capstone
                  </span>
                )}
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                    isCompleted
                      ? "bg-emerald-500/15 text-[#15803D] dark:text-emerald-400"
                      : !isLocked
                      ? "bg-[#1D6FA5]/15 text-[#1D6FA5] dark:bg-[#60a5fa]/15 dark:text-[#60a5fa]"
                      : "bg-slate-500/15 text-[#6B8DAA] dark:text-[#787c99]"
                  }`}
                >
                  {isCompleted ? "Completed" : !isLocked ? "Current" : "Locked"}
                </span>
                {(node.target_complexity || node.complexity) && (
                  <span className="rounded-md border border-[#C5DCEF] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1D6FA5] dark:border-[#292e42] dark:bg-[#16161e] dark:text-[#7dcfff]">
                    {formatNormalizedDifficulty(getNormalizedDifficulty(node))}
                  </span>
                )}
              </div>
            </div>
          </div>

          {node.description && (
            <p className="text-xs leading-relaxed text-[#4B6B88] dark:text-slate-400">
              {node.description}
            </p>
          )}

          {matchedFileNames.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {matchedFileNames.map((fileName) => (
                <span
                  key={fileName}
                  title={fileName}
                  className="inline-flex items-center gap-1 rounded-md border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 px-2 py-0.5 text-xs font-medium text-[#1d4ed8] dark:text-[#7aa2f7]"
                >
                  <FileText className="size-3 shrink-0 opacity-80" />
                  <span className="truncate max-w-[220px]">{fileName}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {hasUpdateAvailable && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#bb9af7]/50 bg-[#bb9af7]/10 px-3 py-2 text-xs">
            <span className="font-medium text-[#7c3aed] dark:text-[#bb9af7]">
              New slide available
            </span>
            <button
              type="button"
              onClick={() => onRefreshNode(node.id)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[#bb9af7] px-2 py-1 font-mono text-[10px] font-bold text-[#16161e] hover:bg-[#bb9af7]/90"
            >
              <RefreshCw className="size-3" />
              <span>Refresh</span>
            </button>
          </div>
        )}

        {isUngrounded && !isLocked && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3 space-y-2">
            <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-200/85">
              No lecture slide is linked to this topic yet. Attach a PDF for grounded citations, or generate with base AI.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onTriggerUploadSlide}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#7aa2f7]/40 bg-[#7aa2f7]/15 px-2.5 py-1 text-[11px] font-semibold text-[#1d4ed8] dark:text-[#7aa2f7] hover:bg-[#7aa2f7]/25 transition-colors"
              >
                <CloudUpload className="size-3" />
                <span>Upload Slide</span>
              </button>
              {lectureFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowLinkList((prev) => !prev)}
                  className="cursor-pointer font-mono text-[10.5px] text-[#1D6FA5] dark:text-[#7aa2f7] hover:underline"
                >
                  {showLinkList ? "Hide PDFs" : "Link existing PDF"}
                </button>
              )}
            </div>
            {showLinkList && lectureFiles.length > 0 && (
              <div className="mt-1 space-y-1 rounded-lg border border-[#C5DCEF] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e] p-1.5">
                {lectureFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => {
                      onLinkExistingFile(file.id, node.id)
                      setShowLinkList(false)
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-left text-[11px] text-[#0F2942] dark:text-slate-200 hover:bg-[#E3F0FA] dark:hover:bg-[#24283b] transition-colors"
                  >
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-[#1D6FA5] dark:text-[#7aa2f7]">
                      Link
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="rounded-lg bg-[#F1F5F9]/80 dark:bg-[#16161e]/55 px-2.5 py-2">
          {prerequisiteNodes.length > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#475569] dark:text-slate-400">
                <GitBranch className="size-3.5 shrink-0 text-[#1D6FA5] dark:text-[#7aa2f7]" />
                <span>Prerequisites:</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {prerequisiteNodes.map((prereq) => (
                  <button
                    key={prereq.id}
                    type="button"
                    onClick={() => onSelectNode(prereq.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#C5DCEF]/90 bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#0F4C75] hover:border-[#1D6FA5] hover:bg-[#D8EEFA] dark:border-[#3b4261]/80 dark:bg-[#1a1b26] dark:text-[#7aa2f7] dark:hover:border-[#7aa2f7] dark:hover:bg-[#24283b] transition-colors"
                  >
                    {prereq.shortCode && (
                      <span className="opacity-70">{prereq.shortCode}</span>
                    )}
                    <span className="truncate max-w-[180px]">{prereq.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-[11px]">
              <GitBranch className="size-3.5 shrink-0 text-[#64748B] dark:text-slate-500" />
              <span className="font-medium text-[#475569] dark:text-slate-400">
                Prerequisites:
              </span>
              <span className="text-[#64748B] dark:text-slate-400">
                None · Foundation topic
              </span>
            </div>
          )}
        </div>

        {isGenerating ? (
          <div className="rounded-xl border border-[#292e42] bg-[#16161e] p-3.5 text-[#c0caf5] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="size-3.5 shrink-0 text-[#7aa2f7] animate-spin" />
                <span className="text-xs font-bold text-white truncate">
                  Building Lesson &amp; Quiz
                </span>
              </div>
              <span className="shrink-0 rounded border border-[#292e42] bg-[#1a1b26] px-1.5 py-0.5 font-mono text-[10px] text-[#a9b1d6]">
                {nodeGenElapsedSec}s
              </span>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#787c99]">
                <span className="truncate pr-2 text-[#a9b1d6]">
                  {nodeGenStage === "retrieving"
                    ? nodeGenRagDetail || "Searching slide chunks..."
                    : nodeGenStage === "generating"
                    ? nodeGenChars > 0
                      ? `Generating... ${nodeGenChars} chars`
                      : "Synthesizing Theory & Quiz..."
                    : nodeGenStage === "saving"
                    ? "Saving to workspace..."
                    : "Workspace ready!"}
                </span>
                <span className="shrink-0 font-semibold text-[#7aa2f7]">
                  {nodeGenPercent}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#24283b]">
                <div
                  className={`h-full rounded-full bg-gradient-to-r from-[#7aa2f7] to-[#7dcfff] transition-[width] duration-500 ${
                    nodeGenStage === "generating" ? "animate-pulse" : ""
                  }`}
                  style={{ width: `${Math.max(6, Math.min(100, nodeGenPercent))}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              {NODE_TASK_PIPELINE_STEPS.map((step, idx) => {
                const activeIdx =
                  nodeGenStage === "done"
                    ? NODE_TASK_PIPELINE_STEPS.length
                    : NODE_TASK_PIPELINE_STEPS.findIndex((s) => s.id === nodeGenStage)
                const isDone = activeIdx > idx
                const isActive = activeIdx === idx
                return (
                  <div
                    key={step.id}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[10.5px] ${
                      isDone
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : isActive
                        ? "border-[#7aa2f7]/50 bg-[#7aa2f7]/10 text-[#c0caf5]"
                        : "border-[#292e42] bg-[#1a1b26]/60 text-[#565f89]"
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                    ) : isActive ? (
                      <Loader2 className="size-3.5 shrink-0 animate-spin text-[#7aa2f7]" />
                    ) : (
                      <span className="size-3.5 shrink-0 rounded-full border border-[#3b4261]" />
                    )}
                    <span className="truncate">{step.label}</span>
                  </div>
                )
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onCancelGeneration}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[#3b4261] bg-[#1a1b26] px-2.5 font-mono text-[10.5px] text-[#a9b1d6] hover:border-red-400/50 hover:bg-red-500/10 hover:text-red-300 transition-colors"
              >
                <X className="size-3" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
        ) : isLocked ? (
          <div className="rounded-xl border border-[#C5DCEF] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e]/60 p-3.5 text-xs text-[#4B6B88] dark:text-slate-400 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-[#0F2942] dark:text-[#c0caf5]">
              <Lock className="size-3.5 text-[#6B8DAA] dark:text-[#565f89]" />
              <span>Node Locked</span>
            </div>
            <p className="leading-relaxed">
              Complete{" "}
              <span className="font-semibold text-[#1D6FA5] dark:text-[#7aa2f7]">
                {prerequisiteNodes.length > 0
                  ? prerequisiteNodes.map((p) => p.label).join(" & ")
                  : "Prerequisites"}
              </span>{" "}
              first to unlock this lesson.
            </p>
          </div>
        ) : isPrefetching ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#bb9af7]/35 bg-[#bb9af7]/10 px-3.5 py-3 text-xs text-[#7c3aed] dark:text-[#bb9af7]">
            <Loader2 className="size-4 shrink-0 animate-spin" />
            <span>Preparing lesson tasks in background...</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#4B6B88] dark:text-slate-400">
                    Tasks
                  </span>
                  {isCompleted ? (
                    <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-emerald-600 dark:text-emerald-300">
                      Mastered ✓
                    </span>
                  ) : (
                    (() => {
                      const xpInfo = getNodeXpBreakdown(node)
                      return (
                        <span
                          title={`Earn XP by completing Theory (+${xpInfo.theory}), Quiz (+${xpInfo.quiz}), and Coding (+${xpInfo.coding})`}
                          className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-amber-700 dark:text-amber-300"
                        >
                          +{xpInfo.total} XP
                        </span>
                      )
                    })()
                  )}
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#1D6FA5] dark:text-[#7aa2f7] tabular-nums">
                  {totalTasks > 0 ? `${completedTasks}/${totalTasks} · ${progress}%` : "Ready"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E3F0FA] dark:bg-[#24283b]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isCompleted ? "bg-emerald-500" : "bg-[#1D6FA5] dark:bg-[#7aa2f7]"
                  }`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {tasks.length > 0 && (
              <div className="space-y-2">
                {tasks.map((task: any, idx: number) => {
                  const taskLocked = task.status === "locked"
                  const taskDone = task.status === "completed"
                  const isCodingTask = String(task.type || "").toLowerCase() === "coding"
                  const isTaskOpening = openingTaskId === task.id
                  const taskHref = buildWorkspaceUrl(node.id, task)
                  const submissionsHref = buildWorkspaceUrl(node.id, task, {
                    tab: "submissions",
                  })
                  const rowClass = `group flex w-full text-left items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                    taskLocked
                      ? "border-[#C5DCEF]/70 bg-[#F1F5F9]/70 opacity-65 dark:border-[#292e42] dark:bg-[#16161e]/40 cursor-not-allowed"
                      : isTaskOpening
                      ? "border-[#1D6FA5] bg-[#F5FAFE] dark:border-[#7aa2f7]/60 dark:bg-[#24283b] opacity-70 cursor-not-allowed pointer-events-none"
                      : "border-[#C5DCEF] bg-[#FFFFFF] hover:border-[#1D6FA5] hover:bg-[#F5FAFE] dark:border-[#292e42] dark:bg-[#16161e]/80 dark:hover:border-[#7aa2f7]/60 dark:hover:bg-[#24283b] cursor-pointer"
                  }`

                  const inner = (
                    <>
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          className={`flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                            taskDone
                              ? "bg-emerald-500 text-white dark:text-[#0b0d14]"
                              : !taskLocked
                              ? "bg-[#1D6FA5] text-white dark:bg-[#7aa2f7] dark:text-[#16161e]"
                              : "border border-[#C5DCEF] bg-[#FFFFFF] text-[#6B8DAA] dark:border-[#3b4261] dark:bg-[#1a1b26] dark:text-[#565f89]"
                          }`}
                        >
                          {isTaskOpening ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : taskDone ? (
                            <Check className="size-3.5 stroke-[3]" />
                          ) : taskLocked ? (
                            <Lock className="size-3" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="truncate text-xs font-semibold leading-snug text-[#0F2942] dark:text-[#c0caf5]">
                            {isTaskOpening ? "Opening..." : task.title}
                          </div>
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${taskTypeBadgeClass(
                              task.type
                            )}`}
                          >
                            {task.type}
                          </span>
                        </div>
                      </div>
                      {!taskLocked && (
                        isTaskOpening ? (
                          <Loader2 className="size-3.5 shrink-0 animate-spin text-[#1D6FA5] dark:text-[#7aa2f7]" />
                        ) : (
                          <ArrowRight className="size-3.5 shrink-0 text-[#6B8DAA] group-hover:translate-x-0.5 group-hover:text-[#1D6FA5] dark:text-slate-500 dark:group-hover:text-[#7aa2f7] transition-all" />
                        )
                      )}
                    </>
                  )

                  return taskLocked ? (
                    <div key={task.id} className={rowClass}>
                      {inner}
                    </div>
                  ) : (
                    <div key={task.id} className="space-y-1">
                      <button
                        type="button"
                        disabled={Boolean(openingTaskId || isEntering)}
                        onClick={() => {
                          markRoadmapTourCompleteForWorkspace(currentUser?.id)
                          setOpeningTaskId(task.id)
                          router.push(taskHref)
                        }}
                        className={rowClass}
                      >
                        {inner}
                      </button>
                      {isCodingTask && (
                        <button
                          type="button"
                          disabled={Boolean(openingTaskId || isEntering)}
                          onClick={() => {
                            markRoadmapTourCompleteForWorkspace(currentUser?.id)
                            setOpeningTaskId(task.id)
                            router.push(submissionsHref)
                          }}
                          className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-dashed border-[#C5DCEF] dark:border-[#292e42] bg-[#F8FBFE] dark:bg-[#16161e]/50 px-3 py-1.5 text-[11px] font-medium text-[#1D6FA5] dark:text-[#7aa2f7] hover:border-[#1D6FA5] dark:hover:border-[#7aa2f7]/60 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <History className="size-3" />
                            <span>View Submissions &amp; Problem History</span>
                          </span>
                          <ArrowRight className="size-3" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0 p-3 border-t border-[#D1D8E3]/80 bg-[#F8FAFC] dark:border-[#292e42]/80 dark:bg-[#16161e]/95">
        {isLocked ? (
          <button
            type="button"
            disabled
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#E4E9F2] px-3 text-xs font-semibold text-[#94A3B8] opacity-70 cursor-not-allowed dark:bg-[#24283b] dark:text-[#565f89]"
          >
            <Lock className="size-3.5 shrink-0" />
            <span>Complete Prerequisites First</span>
          </button>
        ) : (
          <div data-tour="go-to-node-btn">
            <ActionButton
              isLoading={isGenerating || isEntering}
              loadingText={isGenerating ? "Generating Lesson..." : "Opening..."}
              icon={needsLazyGen ? <Sparkles className="size-3.5" /> : undefined}
              trailingIcon={
                needsLazyGen ? (
                  <ArrowRight className="size-3.5 stroke-[2.2]" />
                ) : (
                  <ArrowRight className="size-4 stroke-[2.2]" />
                )
              }
              onClick={() => {
                markRoadmapTourCompleteForWorkspace(currentUser?.id)
                onEnterWorkspace(node, isUngrounded ? "?unverified=1" : "")
              }}
              className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-3 text-xs font-bold text-white shadow-sm transition-all dark:bg-[#7aa2f7] dark:hover:bg-[#89b4fa] dark:text-[#16161e]"
            >
              <span>{needsLazyGen ? "Generate & Start Lesson" : "Enter Workspace"}</span>
            </ActionButton>
          </div>
        )}
      </div>
    </div>
  )
}
