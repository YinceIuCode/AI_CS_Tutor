"use client"

import * as React from "react"
import { Lock, Sparkles, Trophy, X } from "lucide-react"
import type { GamificationSummary } from "@/services/gamificationService"
import { AchievementIcon } from "./AchievementIcon"

interface TrophyDrawerProps {
  open: boolean
  summary: GamificationSummary
  onClose: () => void
}

function formatUnlockDate(iso?: string | null): string {
  if (!iso) return ""
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ""
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })
}

export function TrophyDrawer({ open, summary, onClose }: TrophyDrawerProps) {
  React.useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const levelSpan = Math.max(1, summary.nextLevelXp - summary.currentLevelXp)
  const levelEarned = Math.max(0, summary.totalXp - summary.currentLevelXp)
  const pct = Math.min(100, Math.round((levelEarned / levelSpan) * 100))

  return (
    <div className="fixed inset-0 z-[125] flex justify-end">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Achievements and XP"
        className="relative z-10 flex h-full w-full max-w-sm flex-col border-l border-slate-800 bg-[#0d101b] text-slate-200 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800/90 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg border border-indigo-500/40 bg-indigo-500/15 text-indigo-300">
              <Trophy className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">
                Achievements &amp; Rank
              </h2>
              <p className="font-mono text-[11px] text-slate-400">
                {summary.unlockedCount}/{summary.totalCount} Unlocked
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trophy drawer"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="border-b border-slate-800/80 bg-[#111524] px-5 py-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-300">
                Lv.{summary.level}
              </span>
              <span className="ml-2 text-sm font-bold text-slate-100">
                {summary.rankName}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-violet-300">
              <Sparkles className="size-3.5" />
              {summary.totalXp} XP
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-blue-400 to-violet-500 transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between font-mono text-[10.5px] text-slate-400">
            <span>{summary.totalXp} XP</span>
            <span>Next level: {summary.nextLevelXp} XP</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
          {summary.achievements.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl border p-3.5 transition-all ${
                item.unlocked
                  ? "border-indigo-500/35 bg-[#131829] shadow-[0_0_20px_rgba(99,102,241,0.08)]"
                  : "border-slate-800/80 bg-[#0f121d]/70 opacity-60"
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex size-9 shrink-0 items-center justify-center rounded-lg border ${
                    item.unlocked
                      ? "border-indigo-400/40 bg-indigo-500/15 text-indigo-300 shadow-[0_0_12px_rgba(99,102,241,0.35)]"
                      : "border-slate-800 bg-slate-900 text-slate-500"
                  }`}
                >
                  {item.unlocked ? (
                    <AchievementIcon icon={item.icon} className="size-4.5" />
                  ) : (
                    <Lock className="size-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`truncate text-xs font-bold ${
                        item.unlocked ? "text-slate-100" : "text-slate-400"
                      }`}
                    >
                      {item.title}
                    </p>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        item.unlocked
                          ? "bg-violet-500/15 text-violet-300"
                          : "bg-slate-800/90 text-slate-500"
                      }`}
                    >
                      +{item.xpReward} XP
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                  {item.unlocked && item.unlockedAt && (
                    <p className="mt-1.5 font-mono text-[10px] text-indigo-400/90">
                      Unlocked {formatUnlockDate(item.unlockedAt)}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}
