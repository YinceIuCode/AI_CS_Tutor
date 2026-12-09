"use client"

import * as React from "react"

export interface SmoothProgressOptions {
  active: boolean
  completed: boolean
  totalFiles?: number
  completedFiles?: number
  estimatedMs?: number
  backendPercent?: number | null
  mode?: "backend" | "asymptotic" | "per_file"
  asymptoticTauSec?: number
}

export interface SmoothProgressState {
  displayProgress: number
  elapsedSec: number
  isFinished: boolean
  isRamping: boolean
}

export function useSmoothProgress({
  active,
  completed,
  totalFiles = 1,
  completedFiles = 0,
  estimatedMs: customEstimatedMs,
  backendPercent = null,
  mode = "backend",
  asymptoticTauSec = 55,
}: SmoothProgressOptions): SmoothProgressState {
  const [displayProgress, setDisplayProgress] = React.useState(0)
  const [elapsedSec, setElapsedSec] = React.useState(0)
  const [isFinished, setIsFinished] = React.useState(false)
  const [isRamping, setIsRamping] = React.useState(false)

  const startedAtRef = React.useRef<number>(0)
  const stepStartedAtRef = React.useRef<number>(0)
  const lastCompletedFilesRef = React.useRef<number>(0)
  const progressRef = React.useRef<number>(0)
  const backendPercentRef = React.useRef<number | null>(backendPercent)
  const totalFilesRef = React.useRef<number>(totalFiles)
  const completedFilesRef = React.useRef<number>(completedFiles)
  const customEstimatedMsRef = React.useRef<number | undefined>(customEstimatedMs)
  const wasActiveRef = React.useRef<boolean>(false)

  backendPercentRef.current = backendPercent
  totalFilesRef.current = Math.max(1, totalFiles || 1)
  const normalizedDone = Math.max(0, completedFiles || 0)
  if (normalizedDone !== lastCompletedFilesRef.current) {
    lastCompletedFilesRef.current = normalizedDone
    stepStartedAtRef.current = Date.now()
  }
  completedFilesRef.current = normalizedDone
  customEstimatedMsRef.current = customEstimatedMs

  React.useEffect(() => {
    if (!active && !completed) {
      wasActiveRef.current = false
      startedAtRef.current = 0
      stepStartedAtRef.current = 0
      lastCompletedFilesRef.current = 0
      progressRef.current = 0
      setDisplayProgress(0)
      setElapsedSec(0)
      setIsFinished(false)
      setIsRamping(false)
      return
    }

    if (active && !wasActiveRef.current) {
      const now = Date.now()
      wasActiveRef.current = true
      startedAtRef.current = now
      stepStartedAtRef.current = now
      lastCompletedFilesRef.current = Math.max(0, completedFilesRef.current)
      progressRef.current = 1
      setDisplayProgress(1)
      setElapsedSec(0)
      setIsFinished(false)
      setIsRamping(false)
    }
  }, [active, completed])

  React.useEffect(() => {
    if (!active || completed) return

    if (!startedAtRef.current) {
      startedAtRef.current = Date.now()
    }

    const tickMs = mode === "asymptotic" ? 200 : mode === "per_file" ? 150 : 50
    const timer = window.setInterval(() => {
      const now = Date.now()
      const elapsedMs = Math.max(0, now - startedAtRef.current)
      const currentElapsedSec = elapsedMs / 1000

      let next: number
      if (mode === "per_file") {
        const total = Math.max(1, totalFilesRef.current)
        const done = Math.max(0, completedFilesRef.current)
        let target: number
        if (done >= total) {
          target = 100
        } else if (total === 1) {
          target = Math.min(95, Math.floor(95 * (1 - Math.exp(-currentElapsedSec / 12))))
        } else {
          const base = (done / total) * 100
          const stepStart = stepStartedAtRef.current || startedAtRef.current || now
          const stepElapsed = Math.max(0, (now - stepStart) / 1000)
          const inFileProgress = (100 / total) * 0.85 * (1 - Math.exp(-stepElapsed / 8))
          target = Math.min(99, Math.floor(base + inFileProgress))
        }
        next = Math.max(progressRef.current, Math.max(1, target))
      } else if (mode === "asymptotic") {
        const tau = Math.max(10, asymptoticTauSec)
        const asymptotic = Math.min(95, Math.floor(95 * (1 - Math.exp(-currentElapsedSec / tau))))
        next = Math.max(progressRef.current, Math.max(1, asymptotic))
      } else {
        const estimatedMs =
          typeof customEstimatedMsRef.current === "number" && customEstimatedMsRef.current > 0
            ? customEstimatedMsRef.current
            : Math.max(5000, totalFilesRef.current * 3000)
        const trickleTarget = 88 * (1 - Math.exp(-elapsedMs / (estimatedMs * 0.65)))

        const rawBackend = backendPercentRef.current
        const clampedBackend =
          typeof rawBackend === "number" && Number.isFinite(rawBackend)
            ? Math.min(95, Math.max(0, rawBackend))
            : 0

        const target =
          clampedBackend > 0
            ? Math.min(95, Math.max(clampedBackend, Math.min(trickleTarget, clampedBackend + 12)))
            : Math.min(88, trickleTarget)
        const prev = progressRef.current
        next =
          target > prev
            ? Math.min(target, prev + Math.max(0.25, (target - prev) * 0.14))
            : prev
      }

      progressRef.current = next
      setDisplayProgress(next)
      setElapsedSec(currentElapsedSec)
    }, tickMs)

    return () => {
      window.clearInterval(timer)
    }
  }, [active, completed, mode, asymptoticTauSec])

  React.useEffect(() => {
    if (!completed) return

    const finalElapsed = startedAtRef.current
      ? Math.max(0.1, (Date.now() - startedAtRef.current) / 1000)
      : elapsedSec
    setElapsedSec(finalElapsed)

    if (mode === "asymptotic") {
      const startVal = progressRef.current
      const rampDurationMs = 800
      const rampStartedAt = performance.now()
      let rafId = 0

      setIsRamping(true)
      setIsFinished(false)

      const step = (now: number) => {
        const t = Math.min(1, (now - rampStartedAt) / rampDurationMs)
        const eased = 1 - Math.pow(1 - t, 3)
        const current = startVal + (100 - startVal) * eased
        progressRef.current = current
        setDisplayProgress(current)

        if (t < 1) {
          rafId = window.requestAnimationFrame(step)
        } else {
          progressRef.current = 100
          setDisplayProgress(100)
          setIsRamping(false)
          setIsFinished(true)
        }
      }

      rafId = window.requestAnimationFrame(step)

      return () => {
        window.cancelAnimationFrame(rafId)
      }
    }

    const startVal = progressRef.current
    const rampDurationMs = mode === "per_file" ? 300 : 500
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
  }, [completed, mode])

  return {
    displayProgress,
    elapsedSec,
    isFinished,
    isRamping,
  }
}
