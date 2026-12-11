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
  totalCount: 12,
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

export type NodeDifficultyTier = "beginner" | "intermediate" | "advanced"

export const DIFFICULTY_XP_TABLE: Record<
  NodeDifficultyTier,
  { theory: number; quiz: number; coding: number; total: number }
> = {
  beginner: { theory: 25, quiz: 50, coding: 100, total: 175 },
  intermediate: { theory: 35, quiz: 75, coding: 140, total: 250 },
  advanced: { theory: 50, quiz: 100, coding: 200, total: 350 },
}

export function normalizeDifficultyTier(raw: unknown): NodeDifficultyTier {
  const s = String(raw ?? "").trim().toLowerCase()
  if (s === "beginner" || s === "intermediate" || s === "advanced") return s
  if (s.includes("adv") || s.includes("hard") || s.includes("capstone")) return "advanced"
  if (s.includes("inter") || s.includes("med")) return "intermediate"
  return "beginner"
}

export function getNodeDifficultyTier(node: any): NodeDifficultyTier {
  if (!node || typeof node !== "object") return "beginner"
  const raw =
    node.difficulty ??
    node.level ??
    node.socraticProfile?.difficulty ??
    node.socratic_profile?.difficulty ??
    (node.isCapstone || node.node_type === "capstone" ? "advanced" : undefined)
  return normalizeDifficultyTier(raw)
}

export function getNodeXpBreakdown(node: any): {
  tier: NodeDifficultyTier
  theory: number
  quiz: number
  coding: number
  total: number
} {
  const tier = getNodeDifficultyTier(node)
  const table = DIFFICULTY_XP_TABLE[tier]
  const explicitXp = Number(node?.xpReward ?? node?.xp_reward ?? 0)
  if (Number.isFinite(explicitXp) && explicitXp > 0) {
    return { tier, theory: table.theory, quiz: table.quiz, coding: table.coding, total: explicitXp }
  }
  const taskList = Array.isArray(node?.tasks) ? node.tasks : []
  if (taskList.length > 0) {
    const sum = taskList.reduce((acc: number, t: any) => {
      const tt = String(t?.type || t?.task_type || "").toLowerCase()
      if (tt === "coding") return acc + table.coding
      if (tt === "quiz") return acc + table.quiz
      return acc + table.theory
    }, 0)
    return { tier, theory: table.theory, quiz: table.quiz, coding: table.coding, total: sum }
  }
  const hasCoding =
    node?.hasCoding === false || node?.has_coding === false || node?.totalTasks === 2
      ? false
      : true
  const total = hasCoding ? table.total : table.theory + table.quiz
  return { tier, theory: table.theory, quiz: table.quiz, coding: table.coding, total }
}

export function getNodeXpReward(node: any): number {
  return getNodeXpBreakdown(node).total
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
