"use client"

import * as React from "react"
import { Coins, Sparkles, TrendingUp } from "lucide-react"
import { cn } from "@/lib/utils"

interface HintTokenBadgeProps {
  hintTokens: number
  compact?: boolean
  isGuest?: boolean
  isLoaded?: boolean
  userId?: string
}

export function HintTokenBadge({
  hintTokens,
  compact = false,
  isGuest = false,
  isLoaded = false,
  userId,
}: HintTokenBadgeProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  const closeTimerRef = React.useRef<number | null>(null)
  const [tokenBurst, setTokenBurst] = React.useState<{ id: number; delta: number } | null>(null)
  const [isPulsing, setIsPulsing] = React.useState(false)
  const prevTokensRef = React.useRef<{ userId: string; tokens: number } | null>(null)

  React.useEffect(() => {
    if (!userId || !isLoaded) return
    const prev = prevTokensRef.current
    if (!prev || prev.userId !== userId) {
      prevTokensRef.current = { userId, tokens: hintTokens }
      return
    }
    if (hintTokens > prev.tokens) {
      setTokenBurst({ id: Date.now(), delta: hintTokens - prev.tokens })
      setIsPulsing(true)
    }
    prevTokensRef.current = { userId, tokens: hintTokens }
  }, [userId, isLoaded, hintTokens])

  React.useEffect(() => {
    if (!tokenBurst) return
    const timer = window.setTimeout(() => setTokenBurst(null), 2550)
    return () => window.clearTimeout(timer)
  }, [tokenBurst])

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

  return (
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
        aria-label={`${hintTokens} AI Hint Tokens`}
        className={cn(
          "group inline-flex shrink-0 whitespace-nowrap cursor-default select-none items-center font-mono font-bold tabular-nums transition-all duration-200",
          "border border-amber-400/45 bg-amber-50 text-amber-700 hover:border-amber-500/70 hover:bg-amber-100/80",
          "dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:border-amber-400/60 dark:hover:bg-amber-500/18",
          isPulsing && "animate-token-glow border-amber-400 dark:border-amber-300",
          compact
            ? "h-8 gap-1 rounded-lg px-2 text-[11px] shadow-xs"
            : "h-9 gap-1.5 rounded-xl px-2.5 text-xs shadow-sm"
        )}
      >
        <Coins className="size-3.5 shrink-0 text-amber-500 transition-transform duration-200 group-hover:scale-110 dark:text-amber-400" />
        <span>{hintTokens}</span>
      </div>

      {tokenBurst && (
        <div
          key={tokenBurst.id}
          aria-live="polite"
          className="pointer-events-none select-none absolute left-1/2 top-full z-[60] mt-1.5 whitespace-nowrap rounded-full border border-amber-300/80 bg-gradient-to-r from-amber-500 to-yellow-400 px-2 py-0.5 font-mono text-[10.5px] font-extrabold tracking-tight text-slate-950 shadow-lg shadow-amber-500/40 animate-reward-float"
        >
          +{tokenBurst.delta}
        </div>
      )}

      <div
        role="tooltip"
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
            "border-amber-300/70 bg-white text-[#111827] shadow-xl shadow-slate-900/10",
            "dark:border-amber-500/30 dark:bg-[#111424] dark:text-slate-100 dark:shadow-2xl dark:shadow-black/60"
          )}
        >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-amber-400/40 bg-amber-500/15 text-amber-500 dark:text-amber-400">
              <Coins className="size-3.5" />
            </span>
            <span className="text-xs font-bold tracking-tight text-[#111827] dark:text-slate-100">
              AI Hint Tokens
            </span>
          </div>
          <span className="shrink-0 rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
            {hintTokens} available
          </span>
        </div>

        {/* Bullets */}
        <div className="mt-2.5 space-y-2.5 text-[11px] leading-relaxed text-[#4B5563] dark:text-slate-300">
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-amber-500 dark:text-amber-400" />
            <p>
              <strong className="font-semibold text-[#111827] dark:text-slate-100">
                Extra AI Hints:
              </strong>{" "}
              Spent automatically (
              <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                1 token / hint
              </span>
              ) in <strong className="font-semibold text-[#111827] dark:text-slate-100">Quiz</strong>{" "}
              &amp;{" "}
              <strong className="font-semibold text-[#111827] dark:text-slate-100">Coding</strong>{" "}
              after your{" "}
              <strong className="font-semibold text-[#111827] dark:text-slate-100">
                3 free hints/task
              </strong>{" "}
              run out.
            </p>
          </div>

          <div className="flex items-start gap-2">
            <TrendingUp className="mt-0.5 size-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
            <p>
              <strong className="font-semibold text-[#111827] dark:text-slate-100">
                How to earn:
              </strong>{" "}
              Gain{" "}
              <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                +3 tokens
              </span>{" "}
              every time you{" "}
              <strong className="font-semibold text-[#111827] dark:text-slate-100">
                Level Up
              </strong>
              .
            </p>
          </div>
        </div>

        {isGuest && (
          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] font-medium text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/12 dark:text-amber-200">
            <Coins className="size-3.5 shrink-0 text-amber-500 dark:text-amber-400" />
            <span>Sign up for a free account to claim +5 Starter Tokens.</span>
          </div>
        )}

        {/* Footer note */}
        <div className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-white/10">
          <p className="text-[10px] font-medium text-[#6B7280] dark:text-slate-400">
            Chat in 01 Theory is always free &amp; unlimited.
          </p>
        </div>
        </div>
      </div>
    </div>
  )
}
