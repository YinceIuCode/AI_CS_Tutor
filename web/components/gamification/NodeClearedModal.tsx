"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, CheckCircle2, Compass, Sparkles, Trophy, X } from "lucide-react"
import type {
  AchievementItem,
  CompletedNodeInfo,
  NextLevelNode,
} from "@/services/gamificationService"
import { buildWorkspaceUrl } from "@/lib/workspaceUrl"
import { AchievementIcon } from "./AchievementIcon"

export interface NodeClearedModalData {
  completedNode: CompletedNodeInfo
  xpEarned: number
  newlyUnlocked: AchievementItem[]
  nextNodes: NextLevelNode[]
}

interface NodeClearedModalProps {
  data: NodeClearedModalData | null
  onClose: () => void
}

export function NodeClearedModal({ data, onClose }: NodeClearedModalProps) {
  const router = useRouter()

  React.useEffect(() => {
    if (!data) return
    let cancelled = false
    import("canvas-confetti")
      .then((mod) => {
        if (cancelled) return
        const confetti = mod.default
        if (typeof confetti !== "function") return
        const colors = ["#6366f1", "#7aa2f7", "#a855f7", "#38bdf8"]
        confetti({
          particleCount: 48,
          spread: 65,
          startVelocity: 32,
          origin: { y: 0.58 },
          colors,
          disableForReducedMotion: true,
        })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [data])

  React.useEffect(() => {
    if (!data) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [data, onClose])

  if (!data) return null

  const { completedNode, xpEarned, newlyUnlocked, nextNodes } = data

  const handleNavigateToNode = (target: NextLevelNode) => {
    onClose()
    const url = buildWorkspaceUrl(target.id, target.firstTaskType || "theory")
    router.push(url)
  }

  const handleBackToRoadmap = () => {
    onClose()
    router.push("/roadmap")
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="node-cleared-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-800 bg-[#0d101b] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-400/80 to-transparent" />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-4 right-4 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-800/80 hover:text-slate-200 cursor-pointer"
        >
          <X className="size-4" />
        </button>

        <div className="p-6">
          <div className="flex items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-indigo-500/40 bg-indigo-500/15 text-indigo-300 shadow-[0_0_24px_rgba(99,102,241,0.3)]">
              <CheckCircle2 className="size-6" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-indigo-400">
                Node Cleared
              </p>
              <h2
                id="node-cleared-title"
                className="truncate text-lg font-bold text-slate-100"
              >
                {completedNode.shortCode ? `${completedNode.shortCode} · ` : ""}
                {completedNode.label}
              </h2>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {xpEarned > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 font-mono text-xs font-bold text-indigo-300">
                <Sparkles className="size-3.5" />
                +{xpEarned} XP Earned
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300">
              100% Mastered
            </span>
          </div>

          {newlyUnlocked.length > 0 && (
            <div className="mt-4 rounded-xl border border-slate-800/90 bg-[#121626] p-3">
              <p className="mb-2 text-[10px] font-bold tracking-[0.12em] uppercase text-violet-400">
                New Achievements Unlocked
              </p>
              <div className="space-y-2">
                {newlyUnlocked.map((badge) => (
                  <div
                    key={badge.id}
                    className="flex items-center justify-between gap-2.5 rounded-lg border border-violet-500/25 bg-violet-500/10 px-2.5 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-violet-500/20 text-violet-300">
                        <AchievementIcon icon={badge.icon} className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-100">
                          {badge.title}
                        </p>
                        <p className="truncate text-[11px] text-slate-400">
                          {badge.description}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-violet-300">
                      +{badge.xpReward} XP
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5">
            {nextNodes.length === 1 && (
              <button
                type="button"
                onClick={() => handleNavigateToNode(nextNodes[0])}
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-left text-sm font-bold text-white shadow-[0_8px_24px_rgba(99,102,241,0.35)] transition-all hover:from-indigo-500 hover:to-violet-500"
              >
                <span className="truncate">
                  Next Level:{" "}
                  {nextNodes[0].shortCode ? `${nextNodes[0].shortCode} ` : ""}
                  {nextNodes[0].label}
                </span>
                <ArrowRight className="size-4 shrink-0" />
              </button>
            )}

            {nextNodes.length > 1 && (
              <div>
                <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <Compass className="size-3.5 text-indigo-400" />
                  <span>Choose Your Next Path</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {nextNodes.map((target) => (
                    <button
                      key={target.id}
                      type="button"
                      onClick={() => handleNavigateToNode(target)}
                      className="group flex cursor-pointer flex-col justify-between rounded-xl border border-slate-800 bg-[#121626] p-3 text-left transition-all hover:border-indigo-500/60 hover:bg-[#161b30]"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-bold text-indigo-400">
                            {target.shortCode}
                          </span>
                          <ArrowRight className="size-3.5 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-300" />
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs font-bold text-slate-100">
                          {target.label}
                        </p>
                      </div>
                      {target.complexity && (
                        <span className="mt-2 inline-block font-mono text-[10px] text-slate-400">
                          {target.complexity}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {nextNodes.length === 0 && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-center">
                <Trophy className="mx-auto size-6 text-indigo-300" />
                <p className="mt-1.5 text-sm font-bold text-slate-100">
                  Course Roadmap Complete!
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  You have cleared every unlocked milestone on this path.
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center justify-center">
            <button
              type="button"
              onClick={handleBackToRoadmap}
              className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-slate-200"
            >
              Back to Roadmap
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
