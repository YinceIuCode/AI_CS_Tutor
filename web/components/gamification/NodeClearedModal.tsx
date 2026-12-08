"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Target,
  Terminal,
  Trophy,
  X,
} from "lucide-react"
import type {
  AchievementItem,
  CompletedNodeInfo,
  NextLevelNode,
  NodeEvaluation,
} from "@/services/gamificationService"
import { useAuth, resetNodeVitalityStorage } from "@/hooks"
import { triggerNodeClearedCelebration } from "@/lib/celebration"
import { buildWorkspaceUrl } from "@/lib/workspaceUrl"
import { AchievementIcon } from "./AchievementIcon"

export interface NodeClearedModalData {
  completedNode: CompletedNodeInfo
  xpEarned: number
  newlyUnlocked: AchievementItem[]
  nextNodes: NextLevelNode[]
  nodeEvaluation?: NodeEvaluation | null
}

interface NodeClearedModalProps {
  data: NodeClearedModalData | null
  onClose: () => void
}

function getRankStyle(rank: "S" | "A" | "B" | "C") {
  switch (rank) {
    case "S":
      return {
        badge:
          "border-amber-400/50 bg-gradient-to-br from-amber-500/25 to-yellow-500/15 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.3)]",
        label: "Rank S",
      }
    case "A":
      return {
        badge:
          "border-indigo-400/50 bg-gradient-to-br from-indigo-500/25 to-violet-500/15 text-indigo-300 shadow-[0_0_24px_rgba(99,102,241,0.3)]",
        label: "Rank A",
      }
    case "B":
      return {
        badge:
          "border-cyan-400/50 bg-gradient-to-br from-cyan-500/25 to-sky-500/15 text-cyan-300 shadow-[0_0_20px_rgba(56,189,248,0.25)]",
        label: "Rank B",
      }
    case "C":
    default:
      return {
        badge:
          "border-rose-400/50 bg-gradient-to-br from-rose-500/25 to-orange-500/15 text-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.22)]",
        label: "Rank C",
      }
  }
}

export function NodeClearedModal({ data, onClose }: NodeClearedModalProps) {
  const router = useRouter()
  const { currentUser } = useAuth()

  React.useEffect(() => {
    if (!data) return
    if (data.nodeEvaluation?.rank === "C") return
    triggerNodeClearedCelebration()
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

  const { completedNode, xpEarned, newlyUnlocked, nextNodes, nodeEvaluation } = data
  const rank = nodeEvaluation?.rank || "A"
  const isRankC = nodeEvaluation?.rank === "C"
  const rankStyle = getRankStyle(rank)

  const handleNavigateToNode = (target: NextLevelNode) => {
    onClose()
    const url = buildWorkspaceUrl(target.id, target.firstTaskType || "theory")
    router.push(url)
  }

  const handleRetryCurrentNode = () => {
    resetNodeVitalityStorage(currentUser?.id, completedNode.id)
    onClose()
    router.push(buildWorkspaceUrl(completedNode.id, "theory"))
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
      <div className="relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-800 bg-[#0d101b] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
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
          {/* Header + Rank Badge */}
          <div className="flex items-start justify-between gap-4 pr-7">
            <div className="flex items-center gap-3 min-w-0">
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

            {nodeEvaluation && (
              <div
                className={`flex shrink-0 flex-col items-center justify-center rounded-xl border px-3.5 py-1.5 ${rankStyle.badge}`}
              >
                <span className="font-mono text-2xl font-black leading-none">
                  {nodeEvaluation.rank}
                </span>
                <span className="mt-0.5 font-mono text-[10px] font-bold opacity-90">
                  {nodeEvaluation.score}/100
                </span>
              </div>
            )}
          </div>

          {/* Feedback */}
          {nodeEvaluation?.feedback && (
            <div
              className={`mt-4 flex items-start gap-2.5 rounded-xl border p-3 text-xs leading-relaxed ${
                isRankC
                  ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
                  : "border-slate-800 bg-[#121626] text-slate-300"
              }`}
            >
              {isRankC ? (
                <AlertTriangle className="size-4 shrink-0 text-amber-400 mt-0.5" />
              ) : (
                <Sparkles className="size-4 shrink-0 text-indigo-400 mt-0.5" />
              )}
              <span>{nodeEvaluation.feedback}</span>
            </div>
          )}

          {/* Compact Metrics Grid */}
          {nodeEvaluation ? (
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-xl border border-slate-800/90 bg-[#121626] p-2.5 text-center">
                <Target className="mx-auto size-3.5 text-cyan-400" />
                <p className="mt-1 font-mono text-xs font-bold text-slate-100">
                  {nodeEvaluation.quizAccuracy}%
                </p>
                <p className="text-[10px] text-slate-400">Quiz Acc</p>
              </div>
              <div className="rounded-xl border border-slate-800/90 bg-[#121626] p-2.5 text-center">
                <RotateCcw className="mx-auto size-3.5 text-rose-400" />
                <p className="mt-1 font-mono text-xs font-bold text-slate-100">
                  {Math.max(0, nodeEvaluation.maxHearts - nodeEvaluation.heartsLeft)}/{nodeEvaluation.maxHearts}
                </p>
                <p className="text-[10px] text-slate-400">Failed Tries</p>
              </div>
              <div className="rounded-xl border border-slate-800/90 bg-[#121626] p-2.5 text-center">
                <Terminal className="mx-auto size-3.5 text-indigo-400" />
                <p className="mt-1 font-mono text-xs font-bold text-slate-100">
                  {nodeEvaluation.codingAttempts > 0
                    ? nodeEvaluation.codingAttempts
                    : "—"}
                </p>
                <p className="text-[10px] text-slate-400">Code Tries</p>
              </div>
              <div className="rounded-xl border border-slate-800/90 bg-[#121626] p-2.5 text-center">
                <Lightbulb className="mx-auto size-3.5 text-amber-400" />
                <p className="mt-1 font-mono text-xs font-bold text-slate-100">
                  {nodeEvaluation.hintsUsed}/{nodeEvaluation.maxHints}
                </p>
                <p className="text-[10px] text-slate-400">AI Hints</p>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-2.5 text-center">
                <Sparkles className="mx-auto size-3.5 text-violet-300" />
                <p className="mt-1 font-mono text-xs font-bold text-violet-200">
                  +{xpEarned}
                </p>
                <p className="text-[10px] text-indigo-300">XP Earned</p>
              </div>
            </div>
          ) : (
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
          )}

          {/* Newly Unlocked Achievements */}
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

          {/* Adaptive Action Area */}
          <div className="mt-5 space-y-2.5">
            {isRankC ? (
              <>
                <button
                  type="button"
                  onClick={handleRetryCurrentNode}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-sm font-bold text-slate-950 shadow-[0_8px_24px_rgba(245,158,11,0.3)] transition-all hover:from-amber-400 hover:to-orange-400"
                >
                  <RotateCcw className="size-4" />
                  <span>Practice / Retry Node</span>
                </button>

                {nextNodes.length === 1 && (
                  <button
                    type="button"
                    onClick={() => handleNavigateToNode(nextNodes[0])}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#121626] px-4 py-2.5 text-left text-xs font-semibold text-slate-200 transition-colors hover:border-indigo-500/50 hover:bg-[#171c31]"
                  >
                    <span className="truncate">
                      Continue to Next Level:{" "}
                      {nextNodes[0].shortCode ? `${nextNodes[0].shortCode} ` : ""}
                      {nextNodes[0].label}
                    </span>
                    <ArrowRight className="size-3.5 shrink-0 text-indigo-400" />
                  </button>
                )}

                {nextNodes.length > 1 && (
                  <div className="pt-1">
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-400">
                      Or continue to an unlocked path:
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {nextNodes.map((target) => (
                        <button
                          key={target.id}
                          type="button"
                          onClick={() => handleNavigateToNode(target)}
                          className="group flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#121626] px-3 py-2 text-left text-xs font-semibold text-slate-300 hover:border-indigo-500/50 hover:text-white"
                        >
                          <span className="truncate">
                            {target.shortCode} {target.label}
                          </span>
                          <ArrowRight className="size-3.5 shrink-0 text-slate-500 group-hover:text-indigo-400" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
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
              </>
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
