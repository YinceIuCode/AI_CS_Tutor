"use client"

import * as React from "react"
import { X } from "lucide-react"
import type { AchievementItem } from "@/services/gamificationService"
import { AchievementIcon } from "./AchievementIcon"

interface AchievementToastProps {
  queue: AchievementItem[]
  onDismissCurrent: () => void
}

export function AchievementToast({
  queue,
  onDismissCurrent,
}: AchievementToastProps) {
  const current = queue[0] || null
  const [visible, setVisible] = React.useState(false)

  React.useEffect(() => {
    if (!current) {
      setVisible(false)
      return
    }
    const enterTimer = window.setTimeout(() => setVisible(true), 20)
    const exitTimer = window.setTimeout(() => setVisible(false), 3700)
    const dismissTimer = window.setTimeout(() => onDismissCurrent(), 4050)
    return () => {
      window.clearTimeout(enterTimer)
      window.clearTimeout(exitTimer)
      window.clearTimeout(dismissTimer)
    }
  }, [current, onDismissCurrent])

  if (!current) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-5 right-5 z-[130] w-[340px] max-w-[calc(100vw-2rem)] transition-all duration-300 ease-out ${
        visible
          ? "translate-x-0 opacity-100"
          : "translate-x-8 opacity-0 pointer-events-none"
      }`}
    >
      <div className="relative overflow-hidden rounded-xl border border-indigo-400/50 bg-slate-900/95 p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.85)] ring-1 ring-white/10 backdrop-blur-md">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-400/80 to-transparent" />
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-indigo-400/40 bg-indigo-500/15 text-indigo-300 shadow-[0_0_18px_rgba(99,102,241,0.45)]">
            <AchievementIcon icon={current.icon} className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold tracking-[0.14em] uppercase text-indigo-400">
                Achievement Unlocked
              </span>
              <span className="rounded-md border border-violet-500/30 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-violet-300">
                +{current.xpReward} XP
              </span>
            </div>
            <p className="mt-0.5 truncate text-sm font-bold text-slate-100">
              {current.title}
            </p>
            <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-400">
              {current.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onDismissCurrent}
            aria-label="Dismiss achievement notification"
            className="shrink-0 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
        {queue.length > 1 && (
          <div className="mt-2 flex items-center justify-end">
            <span className="font-mono text-[10px] text-slate-500">
              +{queue.length - 1} more in queue
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
