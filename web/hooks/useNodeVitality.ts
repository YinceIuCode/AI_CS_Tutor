"use client"

import * as React from "react"

export const MAX_NODE_HEARTS = 5
export const MAX_CODING_HINTS = 3
export const MAX_QUIZ_HINTS = 3

export interface NodeVitalityState {
  hearts: number
  heartsLostTotal: number
  consecutiveFailures: number
  retryCount: number
  codingHintsUsed: number
  quizHintsUsed: number
}

const DEFAULT_VITALITY: NodeVitalityState = {
  hearts: MAX_NODE_HEARTS,
  heartsLostTotal: 0,
  consecutiveFailures: 0,
  retryCount: 0,
  codingHintsUsed: 0,
  quizHintsUsed: 0,
}

function storageKey(userId?: string, nodeId?: string): string | null {
  if (!nodeId) return null
  return `offbyone_vitality_${userId || "anon"}_${nodeId}`
}

function readVitality(key: string | null): NodeVitalityState {
  if (typeof window === "undefined" || !key) return DEFAULT_VITALITY
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return DEFAULT_VITALITY
    const parsed = JSON.parse(raw)
    return {
      hearts:
        typeof parsed.hearts === "number"
          ? Math.max(0, Math.min(MAX_NODE_HEARTS, parsed.hearts))
          : MAX_NODE_HEARTS,
      heartsLostTotal: Math.max(0, Number(parsed.heartsLostTotal) || 0),
      consecutiveFailures: Math.max(0, Number(parsed.consecutiveFailures) || 0),
      retryCount: Math.max(0, Number(parsed.retryCount) || 0),
      codingHintsUsed: Math.max(
        0,
        Math.min(MAX_CODING_HINTS, Number(parsed.codingHintsUsed) || 0)
      ),
      quizHintsUsed: Math.max(
        0,
        Math.min(MAX_QUIZ_HINTS, Number(parsed.quizHintsUsed) || 0)
      ),
    }
  } catch {
    return DEFAULT_VITALITY
  }
}

export function resetNodeVitalityStorage(userId?: string, nodeId?: string): void {
  if (typeof window === "undefined") return
  const key = storageKey(userId, nodeId)
  if (!key) return
  try {
    window.localStorage.setItem(key, JSON.stringify(DEFAULT_VITALITY))
  } catch {}
}

export function useNodeVitality(userId?: string, nodeId?: string) {
  const key = React.useMemo(() => storageKey(userId, nodeId), [userId, nodeId])
  const [state, setState] = React.useState<NodeVitalityState>(() => readVitality(key))
  const [shakeNonce, setShakeNonce] = React.useState<number>(0)

  React.useEffect(() => {
    setState(readVitality(key))
  }, [key])

  const persist = React.useCallback(
    (updater: (prev: NodeVitalityState) => NodeVitalityState) => {
      setState((prev) => {
        const next = updater(prev)
        if (typeof window !== "undefined" && key) {
          try {
            window.localStorage.setItem(key, JSON.stringify(next))
          } catch {}
        }
        return next
      })
    },
    [key]
  )

  const loseHeart = React.useCallback(
    (amount: number = 1) => {
      const delta = Math.max(1, amount)
      persist((prev) => ({
        ...prev,
        hearts: Math.max(0, prev.hearts - delta),
        heartsLostTotal: prev.heartsLostTotal + delta,
        consecutiveFailures: prev.consecutiveFailures + 1,
      }))
      setShakeNonce((n) => n + 1)
    },
    [persist]
  )

  const resetConsecutiveFailures = React.useCallback(() => {
    persist((prev) =>
      prev.consecutiveFailures === 0
        ? prev
        : { ...prev, consecutiveFailures: 0 }
    )
  }, [persist])

  const restoreHeartsFromTheory = React.useCallback(() => {
    persist((prev) => ({
      ...prev,
      hearts: MAX_NODE_HEARTS,
      consecutiveFailures: 0,
    }))
  }, [persist])

  const retryNode = React.useCallback(() => {
    persist((prev) => ({
      ...prev,
      hearts: MAX_NODE_HEARTS,
      consecutiveFailures: 0,
      retryCount: prev.retryCount + 1,
    }))
  }, [persist])

  const consumeCodingHint = React.useCallback((): boolean => {
    let allowed = false
    persist((prev) => {
      if (prev.codingHintsUsed >= MAX_CODING_HINTS) {
        return prev
      }
      allowed = true
      return {
        ...prev,
        codingHintsUsed: prev.codingHintsUsed + 1,
      }
    })
    return allowed
  }, [persist])

  const consumeQuizHint = React.useCallback((): boolean => {
    let allowed = false
    persist((prev) => {
      if (prev.quizHintsUsed >= MAX_QUIZ_HINTS) {
        return prev
      }
      allowed = true
      return {
        ...prev,
        quizHintsUsed: prev.quizHintsUsed + 1,
      }
    })
    return allowed
  }, [persist])

  const syncChallengeHintsUsed = React.useCallback(
    (mode: "quiz" | "coding", used: number) => {
      const normalized = Math.max(0, Math.floor(Number(used) || 0))
      persist((prev) => {
        if (mode === "quiz") {
          const nextUsed = Math.min(MAX_QUIZ_HINTS, Math.max(prev.quizHintsUsed, normalized))
          return nextUsed === prev.quizHintsUsed ? prev : { ...prev, quizHintsUsed: nextUsed }
        }
        const nextUsed = Math.min(MAX_CODING_HINTS, Math.max(prev.codingHintsUsed, normalized))
        return nextUsed === prev.codingHintsUsed ? prev : { ...prev, codingHintsUsed: nextUsed }
      })
    },
    [persist]
  )

  const codingHintsRemaining = Math.max(0, MAX_CODING_HINTS - state.codingHintsUsed)
  const quizHintsRemaining = Math.max(0, MAX_QUIZ_HINTS - state.quizHintsUsed)

  const nodeMetrics = React.useMemo(
    () => ({
      heartsLeft: state.hearts,
      heartsLost: state.heartsLostTotal,
      retryCount: state.retryCount,
      hintsUsed: state.codingHintsUsed,
    }),
    [state.hearts, state.heartsLostTotal, state.retryCount, state.codingHintsUsed]
  )

  return {
    ...state,
    maxHearts: MAX_NODE_HEARTS,
    maxCodingHints: MAX_CODING_HINTS,
    codingHintsRemaining,
    maxQuizHints: MAX_QUIZ_HINTS,
    quizHintsRemaining,
    shakeNonce,
    nodeMetrics,
    loseHeart,
    resetConsecutiveFailures,
    restoreHeartsFromTheory,
    retryNode,
    consumeCodingHint,
    consumeQuizHint,
    syncChallengeHintsUsed,
  }
}
