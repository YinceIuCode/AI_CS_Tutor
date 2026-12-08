"use client"

import * as React from "react"

export interface SmoothProgressOptions {
  active: boolean
  completed: boolean
  totalFiles?: number
  backendPercent?: number | null
}

export interface SmoothProgressState {
  displayProgress: number
  elapsedSec: number
  isFinished: boolean
}

export function useSmoothProgress({
  active,
  completed,
  totalFiles = 1,
  backendPercent = null,
}: SmoothProgressOptions): SmoothProgressState {
  const [displayProgress, setDisplayProgress] = React.useState(0)
  const [elapsedSec, setElapsedSec] = React.useState(0)
  const [isFinished, setIsFinished] = React.useState(false)

  const startedAtRef = React.useRef<number>(0)
  const progressRef = React.useRef<number>(0)
  const backendPercentRef = React.useRef<number | null>(backendPercent)
  const totalFilesRef = React.useRef<number>(totalFiles)
  const wasActiveRef = React.useRef<boolean>(false)

  backendPercentRef.current = backendPercent
  totalFilesRef.current = Math.max(1, totalFiles || 1)

  React.useEffect(() => {
    if (!active && !completed) {
      wasActiveRef.current = false
      startedAtRef.current = 0
      progressRef.current = 0
      setDisplayProgress(0)
      setElapsedSec(0)
      setIsFinished(false)
      return
    }

    if (active && !wasActiveRef.current) {
      wasActiveRef.current = true
      startedAtRef.current = Date.now()
      progressRef.current = 1
      setDisplayProgress(1)
      setElapsedSec(0)
      setIsFinished(false)
    }
  }, [active, completed])

  React.useEffect(() => {
    if (!active || completed) return

    if (!startedAtRef.current) {
      startedAtRef.current = Date.now()
    }

    const timer = window.setInterval(() => {
      const now = Date.now()
      const elapsedMs = Math.max(0, now - startedAtRef.current)
      const estimatedMs = Math.max(5000, totalFilesRef.current * 3000)
      const trickleTarget = 92 * (1 - Math.exp(-elapsedMs / (estimatedMs * 0.45)))

      const rawBackend = backendPercentRef.current
      const clampedBackend =
        typeof rawBackend === "number" && Number.isFinite(rawBackend)
          ? Math.min(92, Math.max(0, rawBackend))
          : 0

      const target = Math.min(92, Math.max(trickleTarget, clampedBackend))
      const prev = progressRef.current
      const next =
        target > prev
          ? Math.min(target, prev + Math.max(0.25, (target - prev) * 0.14))
          : prev

      progressRef.current = next
      setDisplayProgress(next)
      setElapsedSec(elapsedMs / 1000)
    }, 50)

    return () => {
      window.clearInterval(timer)
    }
  }, [active, completed])

  React.useEffect(() => {
    if (!completed) return

    const finalElapsed = startedAtRef.current
      ? Math.max(0.1, (Date.now() - startedAtRef.current) / 1000)
      : elapsedSec
    setElapsedSec(finalElapsed)

    const startVal = progressRef.current
    const rampDurationMs = 500
    const rampStartedAt = Date.now()

    const timer = window.setInterval(() => {
      const ratio = Math.min(1, (Date.now() - rampStartedAt) / rampDurationMs)
      const eased = 1 - Math.pow(1 - ratio, 3)
      const next = startVal + (100 - startVal) * eased
      progressRef.current = next
      setDisplayProgress(next)

      if (ratio >= 1) {
        progressRef.current = 100
        setDisplayProgress(100)
        setIsFinished(true)
        window.clearInterval(timer)
      }
    }, 30)

    return () => {
      window.clearInterval(timer)
    }
  }, [completed])

  return {
    displayProgress,
    elapsedSec,
    isFinished,
  }
}
