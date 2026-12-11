"use client"

import * as React from "react"
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Circle,
  FileText,
  Lightbulb,
  Loader2,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react"
import type { RagFile } from "@/components/roadmap/ragTypes"

export type RoadmapLoadingMode = "upload" | "generate"

interface TimedStage {
  id: string
  label: string
  startSec: number
  endSec: number
}

const GENERATE_STAGES: TimedStage[] = [
  {
    id: "analyze",
    label: "Analyzing uploaded documents & syllabus...",
    startSec: 0,
    endSec: 5,
  },
  {
    id: "map",
    label: "Mapping prerequisite graph (Skill Tree)...",
    startSec: 5,
    endSec: 15,
  },
  {
    id: "lessons",
    label: "Generating starter lessons & quizzes...",
    startSec: 15,
    endSec: 28,
  },
  {
    id: "finalize",
    label: "Generating Node 01 so you can start right away...",
    startSec: 28,
    endSec: Number.POSITIVE_INFINITY,
  },
]

const UPLOAD_STAGES: Array<{ id: string; label: string }> = [
  { id: "validate", label: "Validating academic PDF content..." },
  { id: "extract", label: "Extracting text & splitting into chunks..." },
  { id: "index", label: "Indexing knowledge base (RAG)..." },
]

const MICRO_TIPS: string[] = [
  "Tip: OffByOne checks your PDF against our academic guardrail to keep your roadmap focused.",
  "Tip: Stuck on a problem? Ask Zero AI Tutor for a Socratic hint instead of spoiling the answer.",
  "Tip: You can upload additional lecture slides anytime via the Sources button.",
  "Tip: Click any unlocked node on your Skill Tree to jump into Theory, Quiz, or Practice.",
  "Tip: Click the '?' button on the top bar anytime to replay the quick guide.",
]

export function SkeletonSkillTreeBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-60 dark:opacity-55"
    >
      <div className="relative h-[380px] w-[720px] max-w-[95%]">
        <svg
          viewBox="0 0 720 380"
          className="h-full w-full"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M 110 190 C 190 190, 210 95, 290 95"
            stroke="rgba(99, 102, 241, 0.35)"
            strokeWidth="2"
            strokeDasharray="6 6"
            className="animate-pulse"
          />
          <path
            d="M 110 190 C 190 190, 210 285, 290 285"
            stroke="rgba(99, 102, 241, 0.35)"
            strokeWidth="2"
            strokeDasharray="6 6"
            className="animate-pulse"
          />
          <path
            d="M 350 95 C 430 95, 450 140, 515 140"
            stroke="rgba(99, 102, 241, 0.3)"
            strokeWidth="2"
            strokeDasharray="6 6"
            className="animate-pulse"
          />
          <path
            d="M 350 285 C 430 285, 450 240, 515 240"
            stroke="rgba(99, 102, 241, 0.3)"
            strokeWidth="2"
            strokeDasharray="6 6"
            className="animate-pulse"
          />
          <path
            d="M 555 140 C 600 140, 610 190, 645 190"
            stroke="rgba(129, 140, 248, 0.28)"
            strokeWidth="2"
            strokeDasharray="6 6"
            className="animate-pulse"
          />
          <path
            d="M 555 240 C 600 240, 610 190, 645 190"
            stroke="rgba(129, 140, 248, 0.28)"
            strokeWidth="2"
            strokeDasharray="6 6"
            className="animate-pulse"
          />
        </svg>

        <div className="absolute top-[154px] left-[54px] flex flex-col items-center gap-2 animate-pulse">
          <div className="size-14 rounded-full border border-indigo-500/35 bg-indigo-500/10 shadow-[0_0_24px_rgba(99,102,241,0.2)]" />
          <div className="h-3 w-20 rounded-md border border-indigo-500/20 bg-slate-800/40" />
        </div>

        <div
          className="absolute top-[58px] left-[272px] flex flex-col items-center gap-2 animate-pulse"
          style={{ animationDelay: "180ms" }}
        >
          <div className="size-13 rounded-full border border-indigo-500/25 bg-indigo-500/10" />
          <div className="h-3 w-24 rounded-md border border-indigo-500/20 bg-slate-800/40" />
        </div>

        <div
          className="absolute top-[248px] left-[272px] flex flex-col items-center gap-2 animate-pulse"
          style={{ animationDelay: "320ms" }}
        >
          <div className="size-13 rounded-full border border-indigo-500/25 bg-indigo-500/10" />
          <div className="h-3 w-24 rounded-md border border-indigo-500/20 bg-slate-800/40" />
        </div>

        <div
          className="absolute top-[108px] left-[495px] flex flex-col items-center gap-2 animate-pulse"
          style={{ animationDelay: "460ms" }}
        >
          <div className="size-12 rounded-full border border-indigo-500/20 bg-indigo-500/10" />
          <div className="h-3 w-20 rounded-md border border-indigo-500/20 bg-slate-800/40" />
        </div>

        <div
          className="absolute top-[156px] left-[625px] flex flex-col items-center gap-2 animate-pulse"
          style={{ animationDelay: "600ms" }}
        >
          <div className="size-14 rounded-full border border-amber-400/25 bg-amber-500/10" />
          <div className="h-3 w-18 rounded-md border border-indigo-500/20 bg-slate-800/40" />
        </div>
      </div>
    </div>
  )
}

export interface RoadmapLoadingStateProps {
  mode: RoadmapLoadingMode
  title?: string
  subtitle?: string
  statusText?: string
  isDone?: boolean
  isCompleting?: boolean
  externalProgress?: number | null
  processedCount?: number
  totalCount?: number
  activeUploadStage?: "validate" | "extract" | "index"
  files?: RagFile[]
  onCancel?: () => void
  onConfirmReady?: () => void
  onFinishComplete?: () => void
}

export function RoadmapLoadingState({
  mode,
  title,
  subtitle,
  statusText,
  isDone = false,
  isCompleting = false,
  externalProgress = null,
  processedCount = 0,
  totalCount = 0,
  activeUploadStage = "validate",
  files = [],
  onCancel,
  onConfirmReady,
  onFinishComplete,
}: RoadmapLoadingStateProps) {
  const [elapsedSec, setElapsedSec] = React.useState(0)
  const [tipIndex, setTipIndex] = React.useState(0)
  const [tipVisible, setTipVisible] = React.useState(true)
  const [showFilesList, setShowFilesList] = React.useState(false)
  const [displayProgress, setDisplayProgress] = React.useState(4)

  const displayProgressRef = React.useRef(2)
  const targetProgressRef = React.useRef(2)
  const stepStartedAtRef = React.useRef<number>(Date.now())
  const onFinishCompleteRef = React.useRef(onFinishComplete)
  onFinishCompleteRef.current = onFinishComplete
  const hasFiredCompleteRef = React.useRef(false)

  const allStagesDone = isDone || isCompleting

  const safeTotalFiles = Math.max(1, totalCount, files.length)
  const doneFilesCount = React.useMemo(() => {
    if (allStagesDone) return safeTotalFiles
    if (mode !== "upload") return processedCount
    if (files.length > 0) {
      return Math.min(
        safeTotalFiles,
        files.filter((f) => f.status === "indexed" || f.status === "cached").length
      )
    }
    return 0
  }, [allStagesDone, files, mode, processedCount, safeTotalFiles])

  const lastDoneCountRef = React.useRef<number>(doneFilesCount)
  if (lastDoneCountRef.current !== doneFilesCount) {
    lastDoneCountRef.current = doneFilesCount
    stepStartedAtRef.current = Date.now()
  }

  React.useEffect(() => {
    if (!isCompleting && !isDone) {
      hasFiredCompleteRef.current = false
    }
  }, [isCompleting, isDone])

  React.useEffect(() => {
    if (allStagesDone) return
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000)
    }, 200)
    return () => window.clearInterval(timer)
  }, [allStagesDone, mode])

  React.useEffect(() => {
    if (allStagesDone) return
    let fadeTimer: number | null = null
    const interval = window.setInterval(() => {
      setTipVisible(false)
      fadeTimer = window.setTimeout(() => {
        setTipIndex((prev) => (prev + 1) % MICRO_TIPS.length)
        setTipVisible(true)
      }, 220)
    }, 5000)

    return () => {
      window.clearInterval(interval)
      if (fadeTimer !== null) {
        window.clearTimeout(fadeTimer)
      }
    }
  }, [allStagesDone])

  const targetProgress = React.useMemo(() => {
    if (allStagesDone) return 100
    if (mode === "upload") {
      if (doneFilesCount >= safeTotalFiles) return 100
      const basePercent = (doneFilesCount / safeTotalFiles) * 100
      const fileCapPercent = Math.min(96, ((doneFilesCount + 0.8) / safeTotalFiles) * 100)
      const stepElapsed = Math.max(0, (Date.now() - stepStartedAtRef.current) / 1000)
      const inFileCreep = (fileCapPercent - basePercent) * (1 - Math.exp(-stepElapsed / 7.0))
      return Math.min(fileCapPercent, Math.max(2, basePercent + inFileCreep))
    }
    const asymptotic = 92 * (1 - Math.exp(-elapsedSec / 13.5))
    if (
      typeof externalProgress === "number" &&
      Number.isFinite(externalProgress) &&
      externalProgress > 0
    ) {
      return Math.min(95, Math.max(4, Math.max(asymptotic, externalProgress)))
    }
    return Math.min(92, Math.max(4, asymptotic))
  }, [allStagesDone, doneFilesCount, elapsedSec, externalProgress, mode, safeTotalFiles])

  if (mode === "upload" && !allStagesDone) {
    const strictUploadCap =
      doneFilesCount >= safeTotalFiles
        ? 100
        : Math.min(96, ((doneFilesCount + 0.8) / safeTotalFiles) * 100)
    targetProgressRef.current = Math.min(
      strictUploadCap,
      Math.max(targetProgressRef.current, targetProgress)
    )
  } else {
    targetProgressRef.current = Math.max(targetProgressRef.current, targetProgress)
  }

  React.useEffect(() => {
    if (!isCompleting) return

    let rafId = 0
    let dwellTimer: number | null = null
    const startPct = Math.min(99.5, displayProgressRef.current)

    const fireCompleteOnce = () => {
      if (hasFiredCompleteRef.current) return
      hasFiredCompleteRef.current = true
      onFinishCompleteRef.current?.()
    }

    if (mode === "upload") {
      const completeSpeedPerSec = 55
      const expectedMs = Math.ceil(((100 - startPct) / completeSpeedPerSec) * 1000)
      const failsafeTimer = window.setTimeout(fireCompleteOnce, Math.max(700, expectedMs + 450))
      let lastTime = performance.now()

      const stepUploadComplete = (now: number) => {
        const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000))
        lastTime = now
        const next = Math.min(100, displayProgressRef.current + completeSpeedPerSec * dt)

        if (next >= 99.5 || Math.abs(100 - next) < 0.5) {
          displayProgressRef.current = 100
          setDisplayProgress(100)
          dwellTimer = window.setTimeout(fireCompleteOnce, 200)
          return
        }

        displayProgressRef.current = next
        setDisplayProgress(next)
        rafId = window.requestAnimationFrame(stepUploadComplete)
      }

      rafId = window.requestAnimationFrame(stepUploadComplete)
      return () => {
        window.cancelAnimationFrame(rafId)
        window.clearTimeout(failsafeTimer)
        if (dwellTimer !== null) {
          window.clearTimeout(dwellTimer)
        }
      }
    }

    const rampStart = performance.now()
    const rampDurationMs = 300
    const failsafeTimer = window.setTimeout(fireCompleteOnce, 700)

    const stepRamp = (now: number) => {
      const t = Math.min(1, (now - rampStart) / rampDurationMs)
      const eased = 1 - Math.pow(1 - t, 3)
      const next = startPct + (100 - startPct) * eased

      if (t >= 1 || next >= 99.5 || Math.abs(100 - next) < 0.5) {
        displayProgressRef.current = 100
        setDisplayProgress(100)
        dwellTimer = window.setTimeout(fireCompleteOnce, 200)
        return
      }

      displayProgressRef.current = next
      setDisplayProgress(next)
      rafId = window.requestAnimationFrame(stepRamp)
    }

    rafId = window.requestAnimationFrame(stepRamp)
    return () => {
      window.cancelAnimationFrame(rafId)
      window.clearTimeout(failsafeTimer)
      if (dwellTimer !== null) {
        window.clearTimeout(dwellTimer)
      }
    }
  }, [isCompleting, mode])

  React.useEffect(() => {
    if (isCompleting) return
    if (isDone) {
      displayProgressRef.current = 100
      setDisplayProgress(100)
      return
    }

    let rafId = 0
    let lastTime = performance.now()
    const maxUploadSpeedPerSec = 22

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now
      const target = targetProgressRef.current
      const cur = displayProgressRef.current
      if (target > cur + 0.05) {
        const diff = target - cur
        const step =
          mode === "upload"
            ? Math.min(diff, maxUploadSpeedPerSec * dt, Math.max(diff * Math.min(1, dt * 4.5), dt * 4))
            : Math.min(diff, Math.max(diff * Math.min(1, dt * 6.5), dt * 6))
        const next = Math.min(target, cur + step)
        displayProgressRef.current = next
        setDisplayProgress(next)
      }
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [isCompleting, isDone, mode])

  const progressPct = Math.min(100, Math.max(0, Math.round(displayProgress)))

  const uploadStageIdx =
    activeUploadStage === "index" ? 2 : activeUploadStage === "extract" ? 1 : 0

  const resolvedTitle =
    title ||
    (mode === "upload"
      ? allStagesDone
        ? "Documents Indexed"
        : "Uploading & Indexing PDFs"
      : allStagesDone
      ? "Roadmap Ready"
      : "Generating Learning Roadmap")

  const displayTotalFiles = safeTotalFiles
  const displayProcessedFiles = Math.min(displayTotalFiles, doneFilesCount)

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-hidden bg-[#EEF1F6]/85 dark:bg-[#0E1320]/90 backdrop-blur-[2px]">
      <SkeletonSkillTreeBackdrop />

      <div className="relative z-10 w-[92%] max-w-[460px]">
        <div className="rounded-2xl border border-indigo-500/30 bg-[#141826]/95 p-5 text-[#c0caf5] shadow-2xl shadow-indigo-950/60 backdrop-blur-md">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-indigo-400/35 bg-indigo-500/15 text-indigo-300">
                {allStagesDone ? (
                  <CheckCircle2 className="size-4.5 text-emerald-400" />
                ) : mode === "upload" ? (
                  <UploadCloud className="size-4.5 animate-pulse" />
                ) : (
                  <Sparkles className="size-4.5 animate-spin" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white">{resolvedTitle}</h2>
                <p className="truncate font-mono text-[10.5px] text-slate-400">
                  {subtitle ||
                    (mode === "upload"
                      ? "Processing academic course PDFs"
                      : "Synthesizing your interactive curriculum")}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-md border border-white/10 bg-[#0d111d] px-2 py-1 font-mono text-[10.5px] tabular-nums text-indigo-200">
              {elapsedSec.toFixed(1)}s
            </span>
          </div>

          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between gap-2 font-mono text-xs">
              <span className="truncate text-slate-200">
                {allStagesDone
                  ? mode === "upload"
                    ? "All files indexed!"
                    : "Skill tree ready!"
                  : statusText ||
                    (mode === "upload" && displayTotalFiles > 0
                      ? `Validating PDF ${Math.min(displayProcessedFiles + 1, displayTotalFiles)}/${displayTotalFiles}...`
                      : "Synthesizing interactive curriculum...")}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-indigo-300">
                {progressPct}%
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
              <div
                className={`relative h-full overflow-hidden rounded-full ${
                  allStagesDone
                    ? "bg-emerald-400"
                    : "bg-gradient-to-r from-indigo-500 via-indigo-400 to-cyan-400"
                }`}
                style={{ width: `${Math.min(100, Math.max(0, displayProgress))}%` }}
              >
                {!allStagesDone && <span className="progress-bar-shimmer" />}
              </div>
            </div>

            {mode === "generate" && (
              <p className="text-[11px] text-slate-400">
                Preparing your Skill Tree and Node 01 (remaining lessons will generate in the background).
              </p>
            )}
          </div>

          {mode === "upload" && files.length > 0 && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setShowFilesList((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#0e1220] px-2.5 py-1 font-mono text-[11px] font-medium text-indigo-200 hover:border-indigo-400/40 hover:bg-indigo-500/10 transition-colors"
              >
                <FileText className="size-3 text-indigo-400" />
                <span>
                  View files ({displayProcessedFiles}/{displayTotalFiles})
                </span>
                <ChevronDown
                  className={`size-3 transition-transform duration-150 ${
                    showFilesList ? "rotate-180" : ""
                  }`}
                />
              </button>

              {showFilesList && (
                <div className="mt-2 max-h-[140px] space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-[#0b0f1b] p-2 pr-1.5 custom-description-scrollbar">
                  {files.map((item) => {
                    const isFileReady = item.status === "indexed" || item.status === "cached"
                    const isFileErr = item.status === "error"
                    const isFileQueued =
                      (item.status === "indexing" || item.status === "reading") &&
                      item.stage === "queued"
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-[#121728] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="min-w-0 truncate text-slate-200">{item.name}</span>
                        <span
                          className={`shrink-0 font-mono text-[10px] font-semibold ${
                            isFileReady
                              ? "text-emerald-400"
                              : isFileErr
                              ? "text-rose-400"
                              : isFileQueued
                              ? "text-slate-400"
                              : "text-indigo-300"
                          }`}
                        >
                          {isFileReady
                            ? "Done"
                            : isFileErr
                            ? "Error"
                            : isFileQueued
                            ? "Queued"
                            : "Processing"}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <div className="mt-3.5 space-y-2 rounded-xl border border-white/8 bg-[#0e1220]/90 p-3">
            {mode === "upload"
              ? UPLOAD_STAGES.map((stage, idx) => {
                  const stageDone = allStagesDone || idx < uploadStageIdx
                  const stageActive = !allStagesDone && idx === uploadStageIdx
                  return (
                    <div
                      key={stage.id}
                      className={`flex items-center gap-2.5 text-xs transition-colors ${
                        stageDone
                          ? "text-emerald-300"
                          : stageActive
                          ? "font-medium text-indigo-200"
                          : "text-slate-500"
                      }`}
                    >
                      {stageDone ? (
                        <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                      ) : stageActive ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-indigo-400" />
                      ) : (
                        <Circle className="size-3.5 shrink-0 text-slate-600" />
                      )}
                      <span className={stageActive ? "animate-pulse" : ""}>{stage.label}</span>
                    </div>
                  )
                })
              : GENERATE_STAGES.map((stage) => {
                  const stageDone = allStagesDone || elapsedSec >= stage.endSec
                  const stageActive =
                    !allStagesDone && elapsedSec >= stage.startSec && elapsedSec < stage.endSec
                  return (
                    <div
                      key={stage.id}
                      className={`flex items-center gap-2.5 text-xs transition-colors ${
                        stageDone
                          ? "text-emerald-300"
                          : stageActive
                          ? "font-medium text-indigo-200"
                          : "text-slate-500"
                      }`}
                    >
                      {stageDone ? (
                        <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                      ) : stageActive ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-indigo-400" />
                      ) : (
                        <Circle className="size-3.5 shrink-0 text-slate-600" />
                      )}
                      <span className={stageActive ? "animate-pulse" : ""}>{stage.label}</span>
                    </div>
                  )
                })}
          </div>

          <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3 py-2.5">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-300" />
            <p
              className={`min-h-[2.25rem] text-[11.5px] leading-relaxed text-indigo-100/90 transition-opacity duration-200 ${
                tipVisible ? "opacity-100" : "opacity-0"
              }`}
            >
              {MICRO_TIPS[tipIndex]}
            </p>
          </div>

          {(onCancel || (isDone && onConfirmReady)) && (
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-white/10 pt-3">
              {isDone && onConfirmReady ? (
                <button
                  type="button"
                  onClick={onConfirmReady}
                  className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-xs font-bold text-white shadow-md transition-all hover:from-indigo-500 hover:to-violet-500"
                >
                  <span>Next / Go to Roadmap</span>
                  <ArrowRight className="size-3.5" />
                </button>
              ) : (
                onCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#1a1f33] px-3 font-mono text-[11px] font-medium text-slate-300 transition-colors hover:border-rose-400/50 hover:bg-rose-500/10 hover:text-rose-200"
                  >
                    <X className="size-3.5" />
                    <span>Cancel</span>
                  </button>
                )
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
