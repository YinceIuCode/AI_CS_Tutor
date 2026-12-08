"use client"

import * as React from "react"
import { Trophy } from "lucide-react"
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

  return (
    <button
      type="button"
      onClick={openDrawer}
      title={`${summary.rankTitle} · ${summary.totalXp}/${summary.nextLevelXp} XP (${summary.unlockedCount}/${summary.totalCount} Achievements)`}
      aria-label={`Open Achievements (${summary.rankTitle})`}
      className="group flex h-8 shrink-0 whitespace-nowrap cursor-pointer items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] px-2 transition-all hover:border-indigo-400/60 dark:hover:border-indigo-500/50 hover:bg-[#F8FAFC] dark:hover:bg-[#161a2a]"
    >
      <Trophy className="size-3.5 shrink-0 text-indigo-500 dark:text-indigo-400 transition-transform group-hover:scale-110" />
      <div className="flex flex-col items-start gap-0.5">
        <div className="flex items-center gap-1.5 leading-none">
          <span className="font-mono text-[10.5px] font-bold text-[#111827] dark:text-slate-100">
            Lv.{summary.level}
          </span>
          {!compact && (
            <span className="hidden xl:inline font-mono text-[9.5px] text-[#6B7280] dark:text-slate-400">
              {summary.totalXp} XP
            </span>
          )}
        </div>
        <div className="h-1 w-10 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </button>
  )
}
