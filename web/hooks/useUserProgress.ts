"use client"

import * as React from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useAuth } from "./useAuth"
import {
  createDefaultProgress,
  fetchRemoteUserProgress,
  getUserProgress,
  markTaskAsCompleted,
  saveCodeProgress,
  saveHintsProgress,
  saveQuizProgress,
  saveRoadmapFlowState,
  type CodeProgressItem,
  type QuizProgressItem,
  type UserProgressData,
} from "@/services"

export const USER_PROGRESS_QUERY_KEY = (userId?: string) =>
  ["user_progress", userId || "anonymous"] as const

interface CompleteTaskVariables {
  taskId: string
  quizState?: QuizProgressItem | null
  nodeMetrics?: Record<string, any> | null
}

export function useUserProgress() {
  const { currentUser } = useAuth()
  const queryClient = useQueryClient()

  const userId = currentUser?.id
  const queryKey = React.useMemo(() => USER_PROGRESS_QUERY_KEY(userId), [userId])
  const {
    data: userProgress = createDefaultProgress(
      currentUser?.id || "anonymous",
      currentUser?.accountType || "registered"
    ),
    isLoading: isQueryLoading,
  } = useQuery<UserProgressData>({
    queryKey,
    queryFn: () => fetchRemoteUserProgress(currentUser),
    enabled: Boolean(currentUser?.id),
    staleTime: 30 * 1000,
    placeholderData: () => getUserProgress(currentUser),
  })

  const isProgressLoaded = !isQueryLoading && Boolean(currentUser?.id)

  React.useEffect(() => {
    if (!currentUser?.id) return

    const handleSync = () => {
      queryClient.setQueryData(queryKey, getUserProgress(currentUser))
      queryClient.invalidateQueries({ queryKey })
    }

    window.addEventListener("algopath:progress-updated", handleSync)
    window.addEventListener("storage", handleSync)

    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("algopath_progress_sync")
      channel.onmessage = (event) => {
        if (
          !event?.data?.userId ||
          event?.data?.userId === "*" ||
          event?.data?.userId === currentUser.id
        ) {
          handleSync()
        }
      }
    }

    return () => {
      window.removeEventListener("algopath:progress-updated", handleSync)
      window.removeEventListener("storage", handleSync)
      if (channel) {
        channel.close()
      }
    }
  }, [currentUser, queryClient, queryKey])

  const completeTaskMutation = useMutation({
    mutationFn: async ({ taskId, quizState, nodeMetrics }: CompleteTaskVariables) => {
      if (quizState) {
        saveQuizProgress(currentUser, taskId, quizState)
      }
      return markTaskAsCompleted(currentUser, taskId, nodeMetrics)
    },
    onMutate: async ({ taskId }) => {
      await queryClient.cancelQueries({ queryKey })
      const previousProgress =
        queryClient.getQueryData<UserProgressData>(queryKey) || getUserProgress(currentUser)

      queryClient.setQueryData<UserProgressData>(queryKey, (old) => {
        const base = old || previousProgress
        return {
          ...base,
          completedTasks: {
            ...(base?.completedTasks || {}),
            [taskId]: true,
          },
        }
      })

      return { previousProgress, queryKey }
    },
    onError: (err, _variables, context) => {
      if (context?.previousProgress && context?.queryKey) {
        queryClient.setQueryData(context.queryKey, context.previousProgress)
      }
      console.error("[useUserProgress] Task completion failed, rolled back:", err)
    },
    onSettled: (_data, _error, _variables, context) => {
      if (context?.queryKey) {
        queryClient.invalidateQueries({ queryKey: context.queryKey })
      }
      queryClient.invalidateQueries({ queryKey: ["roadmap"] })
    },
  })

  const completeTask = React.useCallback(
    (
      taskId: string,
      quizState: QuizProgressItem | null = null,
      nodeMetrics: Record<string, any> | null = null
    ) => {
      if (!currentUser?.id || !taskId) return
      return completeTaskMutation.mutateAsync({ taskId, quizState, nodeMetrics })
    },
    [currentUser?.id, completeTaskMutation]
  )

  const saveRoadmapState = React.useCallback(
    (payload: { roadmapFlowState: "empty" | "ready"; fileName?: string; fileSize?: string }) => {
      if (!currentUser?.id) return
      const next = saveRoadmapFlowState(currentUser, payload)
      queryClient.setQueryData(queryKey, next)
    },
    [currentUser, queryClient, queryKey]
  )

  const saveQuizAnswer = React.useCallback(
    (taskId: string, quizState: QuizProgressItem) => {
      if (!currentUser?.id || !taskId) return
      const next = saveQuizProgress(currentUser, taskId, quizState)
      queryClient.setQueryData(queryKey, next)
    },
    [currentUser, queryClient, queryKey]
  )

  const saveCodeDraft = React.useCallback(
    (taskId: string, codeState: Partial<CodeProgressItem>) => {
      if (!currentUser?.id || !taskId) return
      const next = saveCodeProgress(currentUser, taskId, codeState)
      queryClient.setQueryData(queryKey, next)
    },
    [currentUser, queryClient, queryKey]
  )

  const saveHints = React.useCallback(
    (taskId: string, remaining: number) => {
      if (!currentUser?.id || !taskId) return
      const next = saveHintsProgress(currentUser, taskId, remaining)
      queryClient.setQueryData(queryKey, next)
    },
    [currentUser, queryClient, queryKey]
  )

  return {
    userProgress,
    isProgressLoaded,
    saveRoadmapState,
    saveQuizAnswer,
    saveCodeDraft,
    saveHints,
    completeTask,
    isCompletingTask: completeTaskMutation.isPending,
  }
}
