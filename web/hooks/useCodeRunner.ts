"use client"

import * as React from "react"
import { runCode, submitCode, type ExecutionResult } from "@/services"

export interface UseCodeRunnerOptions {
  onSuccess?: (result: ExecutionResult) => void
  onError?: (error: Error) => void
}

export function useCodeRunner(options: UseCodeRunnerOptions = {}) {
  const [isRunning, setIsRunning] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [result, setResult] = React.useState<ExecutionResult | null>(null)
  const [error, setError] = React.useState<Error | null>(null)

  const executeRun = React.useCallback(
    async (taskId: string, code: string, language: string = "cpp") => {
      setIsRunning(true)
      setError(null)
      try {
        const res = await runCode(taskId, code, language)
        setResult(res)
        options.onSuccess?.(res)
        return res
      } catch (err: any) {
        const parsedErr = err instanceof Error ? err : new Error(String(err))
        setError(parsedErr)
        options.onError?.(parsedErr)
        throw parsedErr
      } finally {
        setIsRunning(false)
      }
    },
    [options]
  )

  const executeSubmit = React.useCallback(
    async (
      taskId: string,
      code: string,
      language: string = "cpp",
      userId?: string
    ) => {
      setIsSubmitting(true)
      setError(null)
      try {
        const res = await submitCode(taskId, code, language, userId)
        setResult(res)
        options.onSuccess?.(res)
        return res
      } catch (err: any) {
        const parsedErr = err instanceof Error ? err : new Error(String(err))
        setError(parsedErr)
        options.onError?.(parsedErr)
        throw parsedErr
      } finally {
        setIsSubmitting(false)
      }
    },
    [options]
  )

  const clearResult = React.useCallback(() => {
    setResult(null)
    setError(null)
  }, [])

  return {
    isRunning,
    isSubmitting,
    isLoading: isRunning || isSubmitting,
    result,
    error,
    runCode: executeRun,
    submitCode: executeSubmit,
    clearResult,
  }
}
