"use client"

import * as React from "react"
import { Award, Trophy } from "lucide-react"
import { useAuth } from "@/hooks"
import { useGamification } from "./GamificationProvider"

export function HeaderXpBadge({ compact = false }: { compact?: boolean } = {}) {
  const { currentUser, isAuthenticated } = useAuth()
  const { summary, openDrawer } = useGamification()

  if (!isAuthenticated || !currentUser?.id || currentUser.role === "admin") {
    return null
  }

  const levelSpan = Math.max(1, summary.nextLevelXp - summary.currentLevelXp)
  const levelEarned = Math.max(0, summary.totalXp - summary.currentLevelXp)
  const pct = Math.min(100, Math.round((levelEarned / levelSpan) * 100))

  const tooltip = `${summary.rankTitle} · ${summary.totalXp} / ${summary.nextLevelXp} XP (${pct}%) · Achievements ${summary.unlockedCount}/${summary.totalCount}`

  if (compact) {
    return (
      <button
        type="button"
        onClick={openDrawer}
        title={tooltip}
        aria-label={`Open Achievements (${summary.rankTitle})`}
        className="group flex h-8 shrink-0 whitespace-nowrap cursor-pointer items-center gap-2 rounded-lg border border-[#D1D8E3] bg-[#FFFFFF] px-2.5 py-1 shadow-xs transition-all duration-200 hover:border-indigo-400/60 hover:bg-[#F8FAFC] dark:border-slate-800 dark:bg-[#121520] dark:hover:border-indigo-500/50 dark:hover:bg-[#161a2a]"
      >
        <div className="flex items-center gap-1.5">
          <Trophy className="size-3.5 shrink-0 text-indigo-500 transition-transform duration-200 group-hover:scale-110 dark:text-indigo-400" />
          <span className="font-mono text-[11px] font-bold tracking-tight text-[#111827] dark:text-slate-100">
            Lv.{summary.level}
          </span>
        </div>
        <div className="hidden sm:block h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-blue-500 to-violet-500 transition-all duration-500"
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </div>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={openDrawer}
      title={tooltip}
      aria-label={`Open Achievements (${summary.rankTitle})`}
      className="group flex h-9 shrink-0 whitespace-nowrap cursor-pointer items-center gap-3 rounded-xl border border-[#D1D8E3] bg-[#FFFFFF] px-3.5 py-1.5 shadow-sm transition-all duration-200 hover:border-indigo-400/60 hover:bg-[#F8FAFC] dark:border-slate-800 dark:bg-[#121520] dark:hover:border-indigo-500/50 dark:hover:bg-[#161a2a]"
    >
      <div className="flex items-center gap-1.5">
        <Trophy className="size-4 shrink-0 text-indigo-500 transition-transform duration-200 group-hover:scale-110 dark:text-indigo-400" />
        <span className="font-mono text-xs font-bold tracking-tight text-[#111827] dark:text-slate-100">
          Lv.{summary.level}
        </span>
      </div>

      <div className="hidden md:flex w-28 lg:w-32 flex-col gap-1">
        <div className="flex items-center justify-between font-mono text-[10px] leading-none tabular-nums">
          <span className="font-semibold text-[#4B5563] dark:text-slate-300">
            {summary.totalXp} / {summary.nextLevelXp} XP
          </span>
          <span className="text-[#6B7280] dark:text-slate-500">{pct}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-blue-500 to-violet-500 transition-all duration-500"
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </div>
      </div>

      {summary.totalCount > 0 ? (
        <>
          <div className="hidden xl:block h-4 w-px bg-[#D1D8E3] dark:bg-white/10" />
          <div className="hidden xl:inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#4B5563] dark:text-slate-300 tabular-nums">
            <Award className="size-3.5 shrink-0 text-violet-500 dark:text-violet-400" />
            <span>
              Achievements · {summary.unlockedCount}/{summary.totalCount}
            </span>
          </div>
        </>
      ) : null}
    </button>
  )
}
