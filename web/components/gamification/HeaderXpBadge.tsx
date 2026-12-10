"use client"

import * as React from "react"
import { Award, ChevronRight, Trophy } from "lucide-react"
import { useAuth } from "@/hooks"
import { cn } from "@/lib/utils"
import { useGamification } from "./GamificationProvider"
import { HintTokenBadge } from "./HintTokenBadge"

export function HeaderXpBadge({ compact = false }: { compact?: boolean } = {}) {
  const { currentUser, isAuthenticated } = useAuth()
  const { summary, isSummaryLoaded, openDrawer } = useGamification()
  const [isOpen, setIsOpen] = React.useState(false)
  const closeTimerRef = React.useRef<number | null>(null)
  const [xpBurst, setXpBurst] = React.useState<{
    id: number
    deltaXp: number
    leveledUp: boolean
  } | null>(null)
  const [isPulsing, setIsPulsing] = React.useState(false)
  const prevXpRef = React.useRef<{ userId: string; xp: number; level: number } | null>(null)

  React.useEffect(() => {
    const uid = currentUser?.id
    if (!uid || !isSummaryLoaded) return
    const prev = prevXpRef.current
    if (!prev || prev.userId !== uid) {
      prevXpRef.current = { userId: uid, xp: summary.totalXp, level: summary.level }
      return
    }
    if (summary.totalXp > prev.xp) {
      const deltaXp = summary.totalXp - prev.xp
      const leveledUp = summary.level > prev.level
      setXpBurst({ id: Date.now(), deltaXp, leveledUp })
      setIsPulsing(true)
    }
    prevXpRef.current = { userId: uid, xp: summary.totalXp, level: summary.level }
  }, [currentUser?.id, isSummaryLoaded, summary.totalXp, summary.level])

  React.useEffect(() => {
    if (!xpBurst) return
    const timer = window.setTimeout(() => setXpBurst(null), 2550)
    return () => window.clearTimeout(timer)
  }, [xpBurst])

  React.useEffect(() => {
    if (!isPulsing) return
    const timer = window.setTimeout(() => setIsPulsing(false), 650)
    return () => window.clearTimeout(timer)
  }, [isPulsing])

  const clearCloseTimer = React.useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const handleMouseEnter = React.useCallback(() => {
    clearCloseTimer()
    setIsOpen(true)
  }, [clearCloseTimer])

  const handleMouseLeave = React.useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      setIsOpen(false)
      closeTimerRef.current = null
    }, 120)
  }, [clearCloseTimer])

  React.useEffect(() => clearCloseTimer, [clearCloseTimer])

  if (!isAuthenticated || !currentUser?.id || currentUser.role === "admin") {
    return null
  }

  const levelSpan = Math.max(1, summary.nextLevelXp - summary.currentLevelXp)
  const levelEarned = Math.max(0, summary.totalXp - summary.currentLevelXp)
  const pct = Math.min(100, Math.round((levelEarned / levelSpan) * 100))
  const remainingXp = Math.max(0, summary.nextLevelXp - summary.totalXp)
  const hintTokens = Number(summary.hintTokens ?? 0)

  const handleOpenAchievements = () => {
    clearCloseTimer()
    setIsOpen(false)
    openDrawer()
  }

  return (
    <div className={cn("flex shrink-0 items-center", compact ? "gap-1.5" : "gap-2")}>
      <div
        className="relative shrink-0"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div
          role="button"
          tabIndex={0}
          onFocus={handleMouseEnter}
          onBlur={handleMouseLeave}
          aria-expanded={isOpen}
          aria-label={`Level ${summary.level} (${pct}% XP progress)`}
          className={cn(
            "group relative inline-flex shrink-0 whitespace-nowrap cursor-default select-none items-center overflow-hidden font-mono font-bold tracking-tight tabular-nums transition-all duration-200",
            "border border-[#D1D8E3] bg-[#FFFFFF] text-[#111827] hover:border-indigo-400/70 hover:bg-[#F8FAFC]",
            "dark:border-slate-800 dark:bg-[#121520] dark:text-slate-100 dark:hover:border-indigo-500/60 dark:hover:bg-[#161a2a]",
            isPulsing &&
              "animate-badge-glow border-emerald-400/80 dark:border-emerald-400/80",
            compact
              ? "h-8 gap-1.5 rounded-lg px-2.5 text-[11px] shadow-xs"
              : "h-9 gap-1.5 rounded-xl px-3 text-xs shadow-sm"
          )}
        >
          <Trophy className="size-3.5 shrink-0 text-indigo-500 transition-transform duration-200 group-hover:scale-110 dark:text-indigo-400" />
          <span>Lv.{summary.level}</span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-slate-200/80 dark:bg-slate-800/90"
          >
            <span
              className="block h-full bg-gradient-to-r from-indigo-500 via-blue-500 to-violet-500 transition-all duration-500"
              style={{ width: `${Math.max(6, pct)}%` }}
            />
          </span>
        </div>

        {xpBurst && (
          <div
            key={xpBurst.id}
            aria-live="polite"
            className={cn(
              "pointer-events-none select-none absolute left-1/2 top-full z-[60] mt-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-extrabold tracking-tight shadow-lg animate-reward-float",
              xpBurst.leveledUp
                ? "border-amber-300/80 bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 shadow-amber-500/40"
                : "border-emerald-300/70 bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 shadow-emerald-500/35"
            )}
          >
            {xpBurst.leveledUp
              ? `LEVEL UP! +${xpBurst.deltaXp} XP`
              : `+${xpBurst.deltaXp} XP`}
          </div>
        )}

        <div
          role="dialog"
          aria-label="Level and XP Progress"
          className={cn(
            "absolute right-0 top-full z-50 pt-2 w-72 origin-top-right transition-all duration-150",
            isOpen
              ? "pointer-events-auto translate-y-0 opacity-100"
              : "pointer-events-none -translate-y-1 opacity-0"
          )}
        >
          <div
            className={cn(
              "rounded-xl border p-3.5 text-left",
              "border-indigo-200 bg-white text-[#111827] shadow-xl shadow-slate-900/10",
              "dark:border-indigo-500/30 dark:bg-[#111424] dark:text-slate-100 dark:shadow-2xl dark:shadow-black/60"
            )}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-indigo-400/40 bg-indigo-500/15 text-indigo-500 dark:text-indigo-400">
                  <Trophy className="size-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold tracking-tight text-[#111827] dark:text-slate-100 leading-tight">
                    Level {summary.level}
                  </p>
                  <p className="truncate text-[10px] font-medium text-[#6B7280] dark:text-slate-400">
                    {summary.rankName}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-indigo-400/40 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {pct}%
              </span>
            </div>

            {/* XP Progress */}
            <div className="mt-2.5 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="font-bold text-[#111827] dark:text-slate-100">
                  {summary.totalXp} / {summary.nextLevelXp} XP
                </span>
                <span className="text-[10px] font-semibold text-[#6B7280] dark:text-slate-400">
                  Lv.{summary.level + 1}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-blue-500 to-violet-500 transition-all duration-500"
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>
              <p className="text-[11px] leading-snug text-[#4B5563] dark:text-slate-400">
                <span className="font-mono font-semibold text-[#111827] dark:text-slate-200">
                  {remainingXp} XP
                </span>{" "}
                to Lv.{summary.level + 1}{" "}
                <span className="font-semibold text-amber-600 dark:text-amber-300">
                  (+3 Hint Tokens)
                </span>
              </p>
              <p className="text-[10px] leading-relaxed text-[#6B7280] dark:text-slate-400/90">
                Complete Theory (+25), Quiz (+50), and Coding (+100) to earn XP and unlock Hint Tokens.
              </p>
            </div>

            {/* Achievements Link */}
            {summary.totalCount > 0 && (
              <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-white/10">
                <button
                  type="button"
                  onClick={handleOpenAchievements}
                  className="group/ach flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-2 text-left transition-colors hover:border-indigo-400/50 hover:bg-indigo-50 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10"
                >
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold text-[#374151] dark:text-slate-200 tabular-nums">
                    <Award className="size-3.5 shrink-0 text-violet-500 dark:text-violet-400" />
                    <span>
                      Achievements · {summary.unlockedCount}/{summary.totalCount}
                    </span>
                  </span>
                  <ChevronRight className="size-3.5 shrink-0 text-[#6B7280] transition-transform group-hover/ach:translate-x-0.5 dark:text-slate-400" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <HintTokenBadge
        hintTokens={hintTokens}
        compact={compact}
        isGuest={currentUser?.accountType === "guest"}
        isLoaded={isSummaryLoaded}
        userId={currentUser?.id}
      />
    </div>
  )
}
