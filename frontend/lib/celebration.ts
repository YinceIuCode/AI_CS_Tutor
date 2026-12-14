"use client"

const CELEBRATION_COLORS = ["#6366f1", "#38bdf8", "#34d399", "#a855f7"]

function shouldReduceMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function triggerTaskCelebration(): void {
  if (shouldReduceMotion()) return
  void import("canvas-confetti")
    .then((mod) => {
      const confetti = mod.default
      if (typeof confetti !== "function") return
      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.7 },
        scalar: 0.85,
        colors: CELEBRATION_COLORS,
        disableForReducedMotion: true,
      })
    })
    .catch(() => {})
}

export function triggerNodeClearedCelebration(): void {
  if (shouldReduceMotion()) return
  void import("canvas-confetti")
    .then((mod) => {
      const confetti = mod.default
      if (typeof confetti !== "function") return
      confetti({
        particleCount: 48,
        angle: 60,
        spread: 62,
        startVelocity: 38,
        origin: { x: 0.15, y: 0.65 },
        colors: CELEBRATION_COLORS,
        disableForReducedMotion: true,
      })
      confetti({
        particleCount: 48,
        angle: 120,
        spread: 62,
        startVelocity: 38,
        origin: { x: 0.85, y: 0.65 },
        colors: CELEBRATION_COLORS,
        disableForReducedMotion: true,
      })
    })
    .catch(() => {})
}
