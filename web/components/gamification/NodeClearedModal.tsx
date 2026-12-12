"use client"

import * as React from "react"
import { usePathname, useRouter } from "next/navigation"
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Coins,
  Compass,
  Lightbulb,
  Loader2,
  RotateCcw,
  Sparkles,
  Target,
  Terminal,
  Trophy,
  X,
} from "lucide-react"
import { ActionButton } from "@/components/ui/action-button"
import type {
  AchievementItem,
  CapstoneProgressInfo,
  CompletedNodeInfo,
  NextLevelNode,
  NextTargetKind,
  NodeEvaluation,
} from "@/services/gamificationService"
import { useAuth, resetNodeVitalityStorage } from "@/hooks"
import { triggerNodeClearedCelebration } from "@/lib/celebration"
import { buildWorkspaceUrl } from "@/lib/workspaceUrl"
import { AchievementIcon } from "./AchievementIcon"
import { useGamification } from "./GamificationProvider"

export interface NodeClearedModalData {
  completedNode: CompletedNodeInfo
  xpEarned: number
  tokensEarned?: number
  levelUp?: boolean
  newLevel?: number
  newlyUnlocked: AchievementItem[]
  nextNodes: NextLevelNode[]
  nodeEvaluation?: NodeEvaluation | null
  courseCompleted?: boolean
  capstoneJustUnlocked?: boolean
  nextTargetKind?: NextTargetKind
  capstoneProgress?: CapstoneProgressInfo | null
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
  const pathname = usePathname()
  const { currentUser } = useAuth()
  const { summary, openDrawer } = useGamification()
  const [navigatingKey, setNavigatingKey] = React.useState<string | null>(null)
  const openedPathnameRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    setNavigatingKey(null)
    openedPathnameRef.current = data ? pathname : null
  }, [data?.completedNode.id, Boolean(data)])

  React.useEffect(() => {
    if (!data || !openedPathnameRef.current) return
    if (pathname !== openedPathnameRef.current) {
      setNavigatingKey(null)
      onClose()
    }
  }, [pathname, data, onClose])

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

  const {
    completedNode,
    xpEarned,
    tokensEarned = 0,
    levelUp = false,
    newLevel,
    newlyUnlocked,
    nextNodes,
    nodeEvaluation,
    courseCompleted = false,
    capstoneJustUnlocked = false,
    nextTargetKind = null,
    capstoneProgress = null,
  } = data
  const rank = nodeEvaluation?.rank || "A"
  const isRankC = nodeEvaluation?.rank === "C"
  const rankStyle = getRankStyle(rank)
  const isCourseComplete = Boolean(courseCompleted || nextTargetKind === "course_completed")
  const isOtherBranch = nextTargetKind === "other_branch"

  const handleClose = () => {
    setNavigatingKey(null)
    onClose()
  }

  const handleViewAchievements = () => {
    handleClose()
    openDrawer()
  }

  const handleNavigateToNode = (target: NextLevelNode) => {
    if (navigatingKey) return
    setNavigatingKey(target.id)
    try {
      const url = buildWorkspaceUrl(target.id, target.firstTaskType || "theory")
      router.push(url)
    } finally {
      setNavigatingKey(null)
      onClose()
    }
  }

  const handleRetryCurrentNode = () => {
    if (navigatingKey) return
    setNavigatingKey("retry")
    try {
      resetNodeVitalityStorage(currentUser?.id, completedNode.id)
      router.push(buildWorkspaceUrl(completedNode.id, "theory"))
    } finally {
      setNavigatingKey(null)
      onClose()
    }
  }

  const handleBackToRoadmap = () => {
    if (navigatingKey) return
    setNavigatingKey("roadmap")
    try {
      const targetGroupId =
        completedNode?.groupId ||
        nextNodes.find((n) => n?.groupId)?.groupId ||
        (typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("g")
          : null)
      router.push(
        targetGroupId
          ? `/roadmap?g=${encodeURIComponent(String(targetGroupId))}`
          : "/roadmap"
      )
    } finally {
      setNavigatingKey(null)
      onClose()
    }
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
          onClick={handleClose}
          aria-label="Close modal"
          className="absolute top-4 right-4 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-800/80 hover:text-slate-200 cursor-pointer"
        >
          <X className="size-4" />
        </button>

        <div className="p-6">
          {/* Header + Rank Badge */}
          <div className="flex items-start justify-between gap-4 pr-7">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-xl border ${
                  isCourseComplete || capstoneJustUnlocked
                    ? "border-amber-400/50 bg-amber-500/15 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.3)]"
                    : "border-indigo-500/40 bg-indigo-500/15 text-indigo-300 shadow-[0_0_24px_rgba(99,102,241,0.3)]"
                }`}
              >
                {isCourseComplete || capstoneJustUnlocked ? (
                  <Trophy className="size-6" />
                ) : (
                  <CheckCircle2 className="size-6" />
                )}
              </div>
              <div className="min-w-0">
                <p
                  className={`text-[11px] font-bold tracking-[0.14em] uppercase ${
                    isCourseComplete
                      ? "text-amber-300"
                      : "text-indigo-400"
                  }`}
                >
                  {isCourseComplete ? "Course Mastered!" : "Node Completed!"}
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

          {/* Level Up + Hint Tokens Reward Banner */}
          {tokensEarned > 0 && (
            <div className="mt-4 flex items-center justify-between gap-2.5 rounded-xl border border-amber-400/45 bg-gradient-to-r from-amber-500/18 via-yellow-500/12 to-indigo-500/10 px-3.5 py-2.5 shadow-[0_0_20px_rgba(245,158,11,0.16)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/40 bg-amber-500/20 text-amber-300">
                  <Coins className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-amber-200">
                    {levelUp && newLevel ? `Level Up! Reached Lv.${newLevel}` : "Level Up Reward!"}
                  </p>
                  <p className="text-[11px] text-amber-100/80">
                    Added to your Hint Tokens wallet for Quiz &amp; Coding challenges.
                  </p>
                </div>
              </div>
              <span className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-mono text-xs font-extrabold text-amber-200">
                <Coins className="size-3.5" />
                +{tokensEarned} Hint Tokens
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

          {/* Capstone Unlocked / Branch Progress Banner */}
          {capstoneJustUnlocked && !isCourseComplete && (
            <div className="mt-4 flex items-center justify-between gap-2.5 rounded-xl border border-amber-400/45 bg-gradient-to-r from-amber-500/18 via-violet-500/15 to-indigo-500/15 px-3.5 py-2.5 shadow-[0_0_20px_rgba(245,158,11,0.16)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300">
                  <Trophy className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-amber-200">
                    Capstone Unlocked!
                  </p>
                  <p className="text-[11px] text-slate-300">
                    All prerequisite branches are complete. Ready for your final review!
                  </p>
                </div>
              </div>
            </div>
          )}

          {!isCourseComplete &&
            !capstoneJustUnlocked &&
            capstoneProgress &&
            capstoneProgress.totalLeaves > 0 && (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-[#121626] px-3.5 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-300">
                  <Trophy className="size-3.5 shrink-0 text-amber-400" />
                  <span>
                    Capstone Progress: {capstoneProgress.completedLeaves}/
                    {capstoneProgress.totalLeaves} branches completed
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10.5px] font-bold text-amber-300 tabular-nums">
                  {Math.round(
                    (capstoneProgress.completedLeaves / capstoneProgress.totalLeaves) * 100
                  )}
                  %
                </span>
              </div>
            )}

          {/* Adaptive Action Area */}
          <div className="mt-5 space-y-2.5">
            {isCourseComplete ? (
              <>
                <div className="rounded-xl border border-amber-400/40 bg-gradient-to-br from-amber-500/15 via-violet-500/10 to-indigo-500/15 p-4 text-center">
                  <Trophy className="mx-auto size-7 text-amber-300" />
                  <p className="mt-1.5 text-sm font-bold text-slate-100">
                    Course Mastered!
                  </p>
                  <p className="mt-0.5 text-xs text-slate-300">
                    100% Roadmap Complete · Total XP: {summary.totalXp.toLocaleString()} XP
                  </p>
                </div>

                <ActionButton
                  isLoading={navigatingKey === "roadmap"}
                  disabled={Boolean(navigatingKey)}
                  loadingText="Opening..."
                  trailingIcon={<ArrowRight className="size-4 shrink-0" />}
                  spinnerClassName="size-4"
                  onClick={handleBackToRoadmap}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-sm font-bold text-white shadow-[0_8px_24px_rgba(99,102,241,0.35)] transition-all hover:from-indigo-500 hover:to-violet-500 disabled:opacity-70"
                >
                  <span>Back to Roadmap</span>
                </ActionButton>

                <button
                  type="button"
                  disabled={Boolean(navigatingKey)}
                  onClick={handleViewAchievements}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-700 bg-[#121626] px-4 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-400/50 hover:bg-[#171c31] hover:text-amber-200 disabled:opacity-60"
                >
                  <Trophy className="size-3.5 text-amber-400" />
                  <span>View Achievements</span>
                </button>
              </>
            ) : isRankC ? (
              <>
                <ActionButton
                  isLoading={navigatingKey === "retry"}
                  disabled={Boolean(navigatingKey)}
                  loadingText="Opening..."
                  icon={<RotateCcw className="size-4" />}
                  spinnerClassName="size-4"
                  onClick={handleRetryCurrentNode}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-sm font-bold text-slate-950 shadow-[0_8px_24px_rgba(245,158,11,0.3)] transition-all hover:from-amber-400 hover:to-orange-400 disabled:opacity-70"
                >
                  <span>Practice / Retry Node</span>
                </ActionButton>

                {nextNodes.length === 1 && (
                  <ActionButton
                    isLoading={navigatingKey === nextNodes[0].id}
                    disabled={Boolean(navigatingKey)}
                    loadingText="Opening..."
                    trailingIcon={<ArrowRight className="size-3.5 shrink-0 text-indigo-400" />}
                    onClick={() => handleNavigateToNode(nextNodes[0])}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#121626] px-4 py-2.5 text-left text-xs font-semibold text-slate-200 transition-colors hover:border-indigo-500/50 hover:bg-[#171c31] disabled:opacity-70"
                  >
                    <span className="truncate">
                      {capstoneJustUnlocked
                        ? "Start Final Capstone"
                        : isOtherBranch
                        ? `Next Branch: ${nextNodes[0].label}`
                        : `Continue to Next Level: ${nextNodes[0].shortCode ? `${nextNodes[0].shortCode} ` : ""}${nextNodes[0].label}`}
                    </span>
                  </ActionButton>
                )}

                {nextNodes.length > 1 && (
                  <div className="pt-1">
                    <p className="mb-1.5 text-[11px] font-semibold text-slate-400">
                      Or continue to an unlocked path:
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {nextNodes.map((target) => (
                        <ActionButton
                          key={target.id}
                          isLoading={navigatingKey === target.id}
                          disabled={Boolean(navigatingKey)}
                          loadingText="Opening..."
                          trailingIcon={<ArrowRight className="size-3.5 shrink-0 text-slate-500 group-hover:text-indigo-400" />}
                          onClick={() => handleNavigateToNode(target)}
                          className="group flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#121626] px-3 py-2 text-left text-xs font-semibold text-slate-300 hover:border-indigo-500/50 hover:text-white disabled:opacity-70"
                        >
                          <span className="truncate">
                            {target.shortCode} {target.label}
                          </span>
                        </ActionButton>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                {nextNodes.length === 1 && (
                  <ActionButton
                    isLoading={navigatingKey === nextNodes[0].id}
                    disabled={Boolean(navigatingKey)}
                    loadingText="Opening..."
                    icon={capstoneJustUnlocked ? <Trophy className="size-4 shrink-0" /> : undefined}
                    trailingIcon={<ArrowRight className="size-4 shrink-0" />}
                    spinnerClassName="size-4"
                    onClick={() => handleNavigateToNode(nextNodes[0])}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm font-bold text-white transition-all disabled:opacity-70 ${
                      capstoneJustUnlocked
                        ? "bg-gradient-to-r from-amber-500 via-orange-500 to-violet-600 shadow-[0_8px_24px_rgba(245,158,11,0.32)] hover:from-amber-400 hover:to-violet-500"
                        : "bg-gradient-to-r from-indigo-600 to-violet-600 shadow-[0_8px_24px_rgba(99,102,241,0.35)] hover:from-indigo-500 hover:to-violet-500"
                    }`}
                  >
                    <span className="truncate">
                      {capstoneJustUnlocked
                        ? "Start Final Capstone"
                        : isOtherBranch
                        ? `Next Branch: ${nextNodes[0].label}`
                        : `Next Level: ${nextNodes[0].shortCode ? `${nextNodes[0].shortCode} ` : ""}${nextNodes[0].label}`}
                    </span>
                  </ActionButton>
                )}

                {nextNodes.length > 1 && (
                  <div>
                    <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                      <Compass className="size-3.5 text-indigo-400" />
                      <span>Choose Your Next Path</span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {nextNodes.map((target) => {
                        const isTargetLoading = navigatingKey === target.id
                        return (
                          <button
                            key={target.id}
                            type="button"
                            disabled={Boolean(navigatingKey)}
                            onClick={() => handleNavigateToNode(target)}
                            className={`group flex cursor-pointer flex-col justify-between rounded-xl border border-slate-800 bg-[#121626] p-3 text-left transition-all hover:border-indigo-500/60 hover:bg-[#161b30] ${
                              isTargetLoading
                                ? "opacity-70 cursor-not-allowed pointer-events-none"
                                : "disabled:opacity-60 disabled:cursor-not-allowed"
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] font-bold text-indigo-400">
                                  {target.shortCode}
                                </span>
                                {isTargetLoading ? (
                                  <Loader2 className="size-3.5 animate-spin text-indigo-300" />
                                ) : (
                                  <ArrowRight className="size-3.5 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-300" />
                                )}
                              </div>
                              <p className="mt-1 line-clamp-2 text-xs font-bold text-slate-100">
                                {isTargetLoading ? "Opening..." : target.label}
                              </p>
                            </div>
                            {target.complexity && (
                              <span className="mt-2 inline-block font-mono text-[10px] text-slate-400">
                                {target.complexity}
                              </span>
                            )}
                          </button>
                        )
                      })}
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

          {!isCourseComplete && (
            <div className="mt-4 flex items-center justify-center">
              <ActionButton
                isLoading={navigatingKey === "roadmap"}
                disabled={Boolean(navigatingKey)}
                loadingText="Opening..."
                onClick={handleBackToRoadmap}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-slate-200 disabled:opacity-70"
              >
                <span>Back to Roadmap</span>
              </ActionButton>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
