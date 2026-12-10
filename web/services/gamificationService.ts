import { apiClient } from "./apiClient"

export interface AchievementItem {
  id: string
  title: string
  description: string
  icon: string
  xpReward: number
  unlocked: boolean
  unlockedAt?: string | null
}

export interface NextLevelNode {
  id: string
  groupId?: string | null
  shortCode: string
  label: string
  description?: string
  complexity?: string
  firstTaskType?: "theory" | "quiz" | "coding" | string
  isCapstone?: boolean
}

export interface CapstoneProgressInfo {
  completedLeaves: number
  totalLeaves: number
}

export type NextTargetKind =
  | "course_completed"
  | "capstone"
  | "child"
  | "other_branch"
  | null

export interface CompletedNodeInfo {
  id: string
  shortCode: string
  label: string
  groupId?: string | null
}

export interface NodeEvaluation {
  score: number
  rank: "S" | "A" | "B" | "C"
  feedback: string
  quizAccuracy: number
  heartsLeft: number
  maxHearts: number
  codingAttempts: number
  hintsUsed: number
  maxHints: number
  retryCount: number
}

export interface GamificationRewardPayload {
  newlyUnlocked?: AchievementItem[]
  xpEarned?: number
  tokensEarned?: number
  tokens_earned?: number
  hintTokens?: number
  hint_tokens?: number
  levelUp?: boolean
  newLevel?: number
  nodeCompleted?: boolean
  newlyCompleted?: boolean
  newly_completed?: boolean
  completedNode?: CompletedNodeInfo | null
  nextNodes?: NextLevelNode[]
  nodeEvaluation?: NodeEvaluation | null
  courseCompleted?: boolean
  capstoneJustUnlocked?: boolean
  nextTargetKind?: NextTargetKind
  capstoneProgress?: CapstoneProgressInfo | null
}

export interface GamificationSummary {
  totalXp: number
  taskXp: number
  achievementXp: number
  level: number
  rankTitle: string
  rankName: string
  currentLevelXp: number
  nextLevelXp: number
  hintTokens: number
  unlockedCount: number
  totalCount: number
  achievements: AchievementItem[]
}

export const DEFAULT_GAMIFICATION_SUMMARY: GamificationSummary = {
  totalXp: 0,
  taskXp: 0,
  achievementXp: 0,
  level: 1,
  rankTitle: "Lv.1 Novice",
  rankName: "Novice",
  currentLevelXp: 0,
  nextLevelXp: 300,
  hintTokens: 0,
  unlockedCount: 0,
  totalCount: 6,
  achievements: [],
}

export const GAMIFICATION_REWARD_EVENT = "offbyone:gamification-reward"

export function dispatchGamificationRewards(
  payload: GamificationRewardPayload | null | undefined
): void {
  if (typeof window === "undefined" || !payload) return
  const hasBadges = Array.isArray(payload.newlyUnlocked) && payload.newlyUnlocked.length > 0
  const hasXp = typeof payload.xpEarned === "number" && payload.xpEarned > 0
  const hasNodeClear = Boolean(
    payload.newlyCompleted ?? payload.newly_completed ?? payload.nodeCompleted
  )
  const hasTokens = Number(payload.tokensEarned ?? payload.tokens_earned ?? 0) > 0
  if (!hasBadges && !hasXp && !hasNodeClear && !hasTokens) return
  window.dispatchEvent(
    new CustomEvent<GamificationRewardPayload>(GAMIFICATION_REWARD_EVENT, {
      detail: payload,
    })
  )
}

export async function fetchAchievementsSummary(): Promise<GamificationSummary> {
  try {
    const res = await apiClient.get<any>("/api/achievements")
    const data = res?.data ?? res
    if (data && typeof data.totalXp === "number") {
      return {
        ...DEFAULT_GAMIFICATION_SUMMARY,
        ...data,
        hintTokens: Number(data.hintTokens ?? data.hint_tokens ?? 0),
        achievements: Array.isArray(data.achievements) ? data.achievements : [],
      }
    }
  } catch {}
  return DEFAULT_GAMIFICATION_SUMMARY
}
