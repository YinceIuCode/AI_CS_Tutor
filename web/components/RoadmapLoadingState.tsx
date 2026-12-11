"use client"

import * as React from "react"
import { ArrowRight, CheckCircle2, Circle, Lightbulb, Loader2, Sparkles, X } from "lucide-react"

interface LoadingStage {
  id: string
  label: string
  startSec: number
  endSec: number
}

const LOADING_STAGES: LoadingStage[] = [
  {
    id: "validate",
    label: "Validating academic PDF content...",
    startSec: 0,
    endSec: 4,
  },
  {
    id: "extract",
    label: "Extracting key concepts & indexing slides (RAG)...",
    startSec: 4,
    endSec: 12,
  },
  {
    id: "map",
    label: "Mapping prerequisite graph (Skill Tree)...",
    startSec: 12,
    endSec: 24,
  },
  {
    id: "lessons",
    label: "Generating starter lessons & quizzes...",
    startSec: 24,
    endSec: Number.POSITIVE_INFINITY,
  },
]

const MICRO_TIPS: string[] = [
  "Tip: OffByOne checks your PDF against our academic guardrail to keep your roadmap focused.",
  "Tip: Stuck on a problem? Ask Zero AI Tutor for a Socratic hint instead of spoiling the answer.",
  "Tip: You can upload additional lecture slides anytime via the Sources button.",
  "Tip: Click any unlocked node on your Skill Tree to jump into Theory, Quiz, or Practice.",
  "Tip: Click the '?' button on the top bar anytime to replay the quick guide.",
]

export interface RoadmapLoadingStateProps {
  title?: string
  subtitle?: string
  statusText?: string
  isDone?: boolean
  externalProgress?: number | null
  onCancel?: () => void
  onConfirmReady?: () => void
}

export function RoadmapLoadingState({
  title,
  subtitle,
  statusText,
  isDone = false,
  externalProgress = null,
  onCancel,
  onConfirmReady,
}: RoadmapLoadingStateProps) {
  const [elapsedSec, setElapsedSec] = React.useState(0)
  const [tipIndex, setTipIndex] = React.useState(0)
  const [tipVisible, setTipVisible] = React.useState(true)

  React.useEffect(() => {
    if (isDone) return
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000)
    }, 200)
    return () => window.clearInterval(timer)
  }, [isDone])

  React.useEffect(() => {
    if (isDone) return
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
  }, [isDone])

  const asymptoticPct = React.useMemo(() => {
    if (isDone) return 100
    if (typeof externalProgress === "number" && Number.isFinite(externalProgress) && externalProgress > 0) {
      return Math.min(99, Math.max(4, Math.round(externalProgress)))
    }
    const raw = 92 * (1 - Math.exp(-elapsedSec / 13.5))
    return Math.min(92, Math.max(4, Math.round(raw)))
  }, [elapsedSec, externalProgress, isDone])

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-hidden bg-[#EEF1F6]/85 dark:bg-[#0E1320]/90 backdrop-blur-[2px]">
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

      <div className="relative z-10 w-[92%] max-w-[460px]">
        <div className="rounded-2xl border border-indigo-500/30 bg-[#141826]/95 p-5 text-[#c0caf5] shadow-2xl shadow-indigo-950/60 backdrop-blur-md">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-indigo-400/35 bg-indigo-500/15 text-indigo-300">
                {isDone ? (
                  <CheckCircle2 className="size-4.5 text-emerald-400" />
                ) : (
                  <Sparkles className="size-4.5 animate-spin" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white">
                  {title || (isDone ? "Roadmap Ready" : "Building Your Skill Tree")}
                </h2>
                <p className="truncate font-mono text-[10.5px] text-slate-400">
                  {subtitle || "Analyzing academic course materials"}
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
                {isDone
                  ? "Skill tree ready!"
                  : statusText || "Synthesizing interactive curriculum..."}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-indigo-300">
                {asymptoticPct}%
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
              <div
                className={`relative h-full overflow-hidden rounded-full transition-all duration-300 ease-out ${
                  isDone
                    ? "bg-emerald-400"
                    : "bg-gradient-to-r from-indigo-500 via-indigo-400 to-cyan-400"
                }`}
                style={{ width: `${asymptoticPct}%` }}
              >
                {!isDone && <span className="progress-bar-shimmer" />}
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              Building a full multi-node Skill Tree usually takes 20–45 seconds.
            </p>
          </div>

          <div className="mt-4 space-y-2 rounded-xl border border-white/8 bg-[#0e1220]/90 p-3">
            {LOADING_STAGES.map((stage) => {
              const stageDone = isDone || elapsedSec >= stage.endSec
              const stageActive =
                !isDone && elapsedSec >= stage.startSec && elapsedSec < stage.endSec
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
