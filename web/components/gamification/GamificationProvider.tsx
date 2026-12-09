"use client"

import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useAuth } from "@/hooks"
import {
  DEFAULT_GAMIFICATION_SUMMARY,
  fetchAchievementsSummary,
  GAMIFICATION_REWARD_EVENT,
  type AchievementItem,
  type GamificationRewardPayload,
  type GamificationSummary,
} from "@/services/gamificationService"
import { AchievementToast } from "./AchievementToast"
import {
  NodeClearedModal,
  type NodeClearedModalData,
} from "./NodeClearedModal"
import { TrophyDrawer } from "./TrophyDrawer"

interface GamificationContextValue {
  summary: GamificationSummary
  isDrawerOpen: boolean
  openDrawer: () => void
  closeDrawer: () => void
  showNodeCleared: (data: NodeClearedModalData) => void
  enqueueAchievements: (items: AchievementItem[]) => void
}

const GamificationContext = React.createContext<GamificationContextValue>({
  summary: DEFAULT_GAMIFICATION_SUMMARY,
  isDrawerOpen: false,
  openDrawer: () => {},
  closeDrawer: () => {},
  showNodeCleared: () => {},
  enqueueAchievements: () => {},
})

export function useGamification() {
  return React.useContext(GamificationContext)
}

export function GamificationProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const { currentUser, isAuthenticated } = useAuth()
  const queryClient = useQueryClient()
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false)
  const [toastQueue, setToastQueue] = React.useState<AchievementItem[]>([])
  const [clearedModal, setClearedModal] =
    React.useState<NodeClearedModalData | null>(null)
  const lastClearedRef = React.useRef<{ id: string; at: number } | null>(null)

  const enabled =
    Boolean(isAuthenticated && currentUser?.id) &&
    currentUser?.role !== "admin"

  const queryKey = React.useMemo(
    () => ["gamification", currentUser?.id || "anonymous"] as const,
    [currentUser?.id]
  )

  const { data: summary = DEFAULT_GAMIFICATION_SUMMARY } =
    useQuery<GamificationSummary>({
      queryKey,
      queryFn: fetchAchievementsSummary,
      enabled,
      staleTime: 30 * 1000,
    })

  const enqueueAchievements = React.useCallback((items: AchievementItem[]) => {
    if (!Array.isArray(items) || items.length === 0) return
    setToastQueue((prev) => {
      const existingIds = new Set(prev.map((p) => p.id))
      const fresh = items.filter((item) => item?.id && !existingIds.has(item.id))
      return fresh.length > 0 ? [...prev, ...fresh] : prev
    })
  }, [])

  const showNodeCleared = React.useCallback((data: NodeClearedModalData) => {
    const nodeId = data.completedNode?.id
    const now = Date.now()
    if (
      nodeId &&
      lastClearedRef.current &&
      lastClearedRef.current.id === nodeId &&
      now - lastClearedRef.current.at < 8000
    ) {
      return
    }
    if (nodeId) {
      lastClearedRef.current = { id: nodeId, at: now }
    }
    setClearedModal(data)
  }, [])

  React.useEffect(() => {
    if (!enabled) return
    const handleReward = (event: Event) => {
      const payload = (event as CustomEvent<GamificationRewardPayload>).detail
      if (!payload) return
      if (Array.isArray(payload.newlyUnlocked) && payload.newlyUnlocked.length > 0) {
        enqueueAchievements(payload.newlyUnlocked)
      }
      const isNewlyCompleted = Boolean(
        payload.newlyCompleted ?? payload.newly_completed ?? payload.nodeCompleted
      )
      if (isNewlyCompleted && payload.completedNode) {
        showNodeCleared({
          completedNode: payload.completedNode,
          xpEarned: payload.xpEarned || 0,
          newlyUnlocked: payload.newlyUnlocked || [],
          nextNodes: payload.nextNodes || [],
          nodeEvaluation: payload.nodeEvaluation || null,
          courseCompleted: Boolean(payload.courseCompleted),
          capstoneJustUnlocked: Boolean(payload.capstoneJustUnlocked),
          nextTargetKind: payload.nextTargetKind ?? null,
          capstoneProgress: payload.capstoneProgress ?? null,
        })
      }
      queryClient.invalidateQueries({ queryKey })
    }

    window.addEventListener(GAMIFICATION_REWARD_EVENT, handleReward)
    return () => {
      window.removeEventListener(GAMIFICATION_REWARD_EVENT, handleReward)
    }
  }, [enabled, enqueueAchievements, showNodeCleared, queryClient, queryKey])

  const dismissCurrentToast = React.useCallback(() => {
    setToastQueue((prev) => prev.slice(1))
  }, [])

  const value = React.useMemo<GamificationContextValue>(
    () => ({
      summary,
      isDrawerOpen,
      openDrawer: () => setIsDrawerOpen(true),
      closeDrawer: () => setIsDrawerOpen(false),
      showNodeCleared,
      enqueueAchievements,
    }),
    [summary, isDrawerOpen, showNodeCleared, enqueueAchievements]
  )

  return (
    <GamificationContext.Provider value={value}>
      {children}
      <AchievementToast
        queue={toastQueue}
        onDismissCurrent={dismissCurrentToast}
      />
      <NodeClearedModal
        data={clearedModal}
        onClose={() => setClearedModal(null)}
      />
      <TrophyDrawer
        open={isDrawerOpen}
        summary={summary}
        onClose={() => setIsDrawerOpen(false)}
      />
    </GamificationContext.Provider>
  )
}
