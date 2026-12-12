import { apiClient } from "./apiClient"
import {
  dispatchGamificationRewards,
  type GamificationRewardPayload,
} from "./gamificationService"
import { DEMO_ADMIN_IDS, LEGACY_TASK_ALIASES, getInitialSeedForTable } from "@/mocks/adminSeeds"

export interface QuizProgressItem {
  selectedOption?: string | null
  isSubmitted?: boolean
  questionsMap?: Record<string, { selected: string | null; checked: boolean; isCorrect: boolean }>
}

export interface CodeProgressItem {
  code: string
  language?: string
  isSubmitted?: boolean
}

export interface UserProgressData {
  userId: string
  accountType: "registered" | "guest"
  roadmapFlowState: "empty" | "ready"
  fileName: string
  fileSize: string
  completedTasks: Record<string, boolean>
  quizAnswers: Record<string, QuizProgressItem>
  codeDrafts: Record<string, CodeProgressItem>
  hintsRemaining: Record<string, number>
  updatedAt: string
}

export interface ProgressUserLike {
  id?: string
  role?: string
  accountType?: "registered" | "guest" | string
}

const REGISTERED_PROGRESS_PREFIX = "algopath_progress_v2_"
const GUEST_PROGRESS_PREFIX = "algopath_guest_progress_v2_"
const PROGRESS_BROADCAST_CHANNEL = "algopath_progress_sync"
const ADMIN_CACHE_PREFIX = "offbyone_admin_db_v3_"
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ADMIN_ID_SET = new Set<string>(DEMO_ADMIN_IDS)
const hydratedProgressUsers = new Set<string>()

function isValidUuid(val: unknown): val is string {
  return typeof val === "string" && UUID_REGEX.test(val)
}

function getCachedProgressRows(): any[] {
  if (typeof window === "undefined") return getInitialSeedForTable("user_progress")
  try {
    const raw = window.localStorage.getItem(ADMIN_CACHE_PREFIX + "user_progress")
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {}
  return getInitialSeedForTable("user_progress")
}

function setCachedProgressRows(rows: any[]): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(ADMIN_CACHE_PREFIX + "user_progress", JSON.stringify(rows))
  } catch {}
}

export function createDefaultProgress(
  userId?: string,
  accountType: "registered" | "guest" = "registered",
  fileMeta: { fileName?: string; fileSize?: string } = {}
): UserProgressData {
  return {
    userId: userId || "anonymous",
    accountType,
    roadmapFlowState: "empty",
    fileName: fileMeta?.fileName ?? "",
    fileSize: fileMeta?.fileSize ?? "",
    completedTasks: {},
    quizAnswers: {},
    codeDrafts: {},
    hintsRemaining: {},
    updatedAt: new Date().toISOString(),
  }
}

function getStorageTarget(user: ProgressUserLike | null | undefined) {
  if (typeof window === "undefined" || !user?.id || user?.role === "admin") {
    return null
  }
  const isGuest = user.accountType === "guest"
  const targetStorage = isGuest ? window.sessionStorage : window.localStorage
  const key = isGuest
    ? `${GUEST_PROGRESS_PREFIX}${user.id}`
    : `${REGISTERED_PROGRESS_PREFIX}${user.id}`

  return { storage: targetStorage, key, isGuest }
}

export function getUserProgress(user: ProgressUserLike | null | undefined): UserProgressData {
  const accountType = user?.accountType === "guest" ? "guest" : "registered"
  const fallback = createDefaultProgress(user?.id || "anonymous", accountType)
  const target = getStorageTarget(user)
  if (!target) return fallback

  try {
    const raw = target.storage.getItem(target.key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return {
      ...fallback,
      ...parsed,
      completedTasks: parsed.completedTasks || {},
      quizAnswers: parsed.quizAnswers || {},
      codeDrafts: parsed.codeDrafts || {},
      hintsRemaining: parsed.hintsRemaining || {},
    }
  } catch {
    return fallback
  }
}

export async function fetchRemoteUserProgress(
  user: ProgressUserLike | null | undefined
): Promise<UserProgressData> {
  const local = getUserProgress(user)
  if (!user?.id || user?.role === "admin" || !isValidUuid(user.id) || ADMIN_ID_SET.has(user.id)) {
    return local
  }
  try {
    const res = await apiClient.get<any>(`/api/users/${encodeURIComponent(user.id)}/progress`)
    const data = res?.data ?? res
    if (data && typeof data === "object") {
      const serverCompleted =
        data.completedTasks && typeof data.completedTasks === "object"
          ? data.completedTasks
          : {}
      const serverQuiz =
        data.quizAnswers && typeof data.quizAnswers === "object" ? data.quizAnswers : {}
      const serverDrafts =
        data.codeDrafts && typeof data.codeDrafts === "object" ? data.codeDrafts : {}
      const serverHints =
        data.hintsRemaining && typeof data.hintsRemaining === "object"
          ? data.hintsRemaining
          : {}

      const merged: UserProgressData = {
        ...local,
        roadmapFlowState:
          data.roadmapFlowState === "ready" || data.roadmapFlowState === "empty"
            ? data.roadmapFlowState
            : local.roadmapFlowState,
        completedTasks: { ...local.completedTasks, ...serverCompleted },
        quizAnswers: { ...local.quizAnswers, ...serverQuiz },
        codeDrafts: { ...local.codeDrafts, ...serverDrafts },
        hintsRemaining: { ...local.hintsRemaining, ...serverHints },
        updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
      }
      hydratedProgressUsers.add(user.id)
      const target = getStorageTarget(user)
      if (target) {
        try {
          target.storage.setItem(target.key, JSON.stringify(merged))
        } catch {}
      }
      return merged
    }
  } catch {}
  return local
}

export function updateUserProgress(
  user: ProgressUserLike | null | undefined,
  updater: (prev: UserProgressData) => UserProgressData
): UserProgressData {
  const current = getUserProgress(user)
  const next: UserProgressData = {
    ...updater(current),
    updatedAt: new Date().toISOString(),
  }

  const target = getStorageTarget(user)
  if (target) {
    try {
      target.storage.setItem(target.key, JSON.stringify(next))
      window.dispatchEvent(new CustomEvent("algopath:progress-updated"))

      if (typeof BroadcastChannel !== "undefined" && !target.isGuest) {
        const channel = new BroadcastChannel(PROGRESS_BROADCAST_CHANNEL)
        channel.postMessage({ userId: user?.id, updatedAt: next.updatedAt })
        channel.close()
      }
    } catch {}
  }

  return next
}

export function clearGroupProgressLocal(
  user: ProgressUserLike | null | undefined,
  groupId: string
): void {
  if (!user?.id || !groupId) return
  const prefix = `${groupId.slice(0, 8)}_`
  const stripMap = <T extends Record<string, any>>(raw: T): T => {
    const next: Record<string, any> = {}
    for (const [k, v] of Object.entries(raw || {})) {
      if (!k.startsWith(prefix)) {
        next[k] = v
      }
    }
    return next as T
  }

  updateUserProgress(user, (prev) => ({
    ...prev,
    completedTasks: stripMap(prev.completedTasks),
    quizAnswers: stripMap(prev.quizAnswers),
    codeDrafts: stripMap(prev.codeDrafts),
    hintsRemaining: stripMap(prev.hintsRemaining),
  }))

  if (typeof window !== "undefined") {
    try {
      const execPrefix = `offbyone_exec_result_${prefix}`
      const toRemove: string[] = []
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i)
        if (k && k.startsWith(execPrefix)) {
          toRemove.push(k)
        }
      }
      toRemove.forEach((k) => window.sessionStorage.removeItem(k))
    } catch {}
  }
}

export async function syncTaskProgressToSupabase(
  userId: string | undefined,
  taskId?: string,
  isCompleted?: boolean,
  quizState?: QuizProgressItem | null,
  nodeMetrics?: Record<string, any> | null
): Promise<{
  success: boolean
  updatedProg: any
  rewards?: GamificationRewardPayload | null
} | null> {
  if (!userId || ADMIN_ID_SET.has(userId)) {
    return null
  }

  let clientCompletedTasks: Record<string, boolean> = {}
  let clientQuizAnswers: Record<string, any> = {}
  let clientCodeDrafts: Record<string, any> = {}
  const regKey = `${REGISTERED_PROGRESS_PREFIX}${userId}`
  const guestKey = `${GUEST_PROGRESS_PREFIX}${userId}`

  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(regKey) || window.sessionStorage.getItem(guestKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        clientCompletedTasks = parsed.completedTasks || {}
        clientQuizAnswers = parsed.quizAnswers || {}
        clientCodeDrafts = parsed.codeDrafts || {}
      }
    } catch {}
  }

  const progs = getCachedProgressRows()
  let prog = progs.find((p) => String(p.user_id) === String(userId))
  if (!prog) {
    prog = {
      id: `prog-${userId}`,
      user_id: userId,
      completed_tasks: {},
      quiz_answers: {},
      code_drafts: {},
      hints_remaining: 3,
      updated_at: new Date().toISOString(),
    }
  }

  const completedMap: Record<string, boolean> = {
    ...(prog.completed_tasks || {}),
    ...clientCompletedTasks,
  }

  if (taskId && isCompleted !== undefined) {
    if (isCompleted) {
      completedMap[taskId] = true
    } else {
      delete completedMap[taskId]
    }
  }

  const quizMap: Record<string, any> = {
    ...(prog.quiz_answers || {}),
    ...clientQuizAnswers,
  }

  if (taskId && quizState) {
    quizMap[taskId] = {
      ...(quizMap[taskId] || {}),
      ...quizState,
    }
  }

  const updatedProg = {
    ...prog,
    completed_tasks: completedMap,
    quiz_answers: quizMap,
    code_drafts: {
      ...(prog.code_drafts || {}),
      ...clientCodeDrafts,
    },
    updated_at: new Date().toISOString(),
  }

  let rewards: GamificationRewardPayload | null = null
  if (isValidUuid(updatedProg.user_id)) {
    const isHydrated = hydratedProgressUsers.has(updatedProg.user_id)
    const safeCompletedPayload = isHydrated
      ? updatedProg.completed_tasks
      : taskId && isCompleted
      ? { [taskId]: true }
      : undefined
    const safeQuizPayload = isHydrated
      ? updatedProg.quiz_answers
      : taskId && quizState
      ? { [taskId]: quizState }
      : undefined
    const patchBody: Record<string, any> = {
      ...(safeCompletedPayload && Object.keys(safeCompletedPayload).length > 0
        ? { completedTasks: safeCompletedPayload }
        : {}),
      ...(safeQuizPayload && Object.keys(safeQuizPayload).length > 0
        ? { quizAnswers: safeQuizPayload }
        : {}),
      ...(isHydrated && Object.keys(updatedProg.code_drafts || {}).length > 0
        ? { codeDrafts: updatedProg.code_drafts }
        : {}),
      ...(nodeMetrics ? { nodeMetrics } : {}),
    }

    if (Object.keys(patchBody).length > 0) {
      try {
        const res = await apiClient.patch<any>(
          `/api/users/${encodeURIComponent(updatedProg.user_id)}/progress`,
          patchBody
        )
        const data = res?.data ?? res
        if (data && typeof data === "object") {
          const isNewlyCompleted =
            typeof data.newlyCompleted === "boolean"
              ? data.newlyCompleted
              : typeof data.newly_completed === "boolean"
              ? data.newly_completed
              : Boolean(data.nodeCompleted)
          rewards = {
            newlyUnlocked: Array.isArray(data.newlyUnlocked) ? data.newlyUnlocked : [],
            xpEarned: typeof data.xpEarned === "number" ? data.xpEarned : 0,
            tokensEarned: Number(data.tokensEarned ?? data.tokens_earned ?? 0),
            hintTokens:
              typeof (data.hintTokens ?? data.hint_tokens) === "number"
                ? Number(data.hintTokens ?? data.hint_tokens)
                : undefined,
            levelUp: Boolean(data.levelUp),
            newLevel: typeof data.newLevel === "number" ? data.newLevel : undefined,
            nodeCompleted: Boolean(data.nodeCompleted),
            newlyCompleted: isNewlyCompleted,
            completedNode: data.completedNode || null,
            nextNodes: Array.isArray(data.nextNodes) ? data.nextNodes : [],
            nodeEvaluation: data.nodeEvaluation || null,
            courseCompleted: Boolean(data.courseCompleted),
            capstoneJustUnlocked: Boolean(data.capstoneJustUnlocked),
            nextTargetKind: data.nextTargetKind ?? null,
            capstoneProgress: data.capstoneProgress ?? null,
          }
          dispatchGamificationRewards(rewards)
        }
      } catch (err) {
        console.warn("[progressService] Failed to sync progress to backend:", err)
      }
    }
  }

  const existingCacheIdx = progs.findIndex((r) => r.user_id === updatedProg.user_id)
  if (existingCacheIdx >= 0) {
    progs[existingCacheIdx] = { ...progs[existingCacheIdx], ...updatedProg }
  } else {
    progs.push(updatedProg)
  }
  setCachedProgressRows(progs)

  if (typeof window !== "undefined") {
    try {
      ;[regKey, guestKey].forEach((key) => {
        const raw = window.localStorage.getItem(key) || window.sessionStorage.getItem(key)
        if (raw) {
          const cur = JSON.parse(raw)
          cur.completedTasks = { ...(cur.completedTasks || {}), ...completedMap }
          cur.quizAnswers = { ...(cur.quizAnswers || {}), ...quizMap }
          if (window.localStorage.getItem(key)) {
            window.localStorage.setItem(key, JSON.stringify(cur))
          }
          if (window.sessionStorage.getItem(key)) {
            window.sessionStorage.setItem(key, JSON.stringify(cur))
          }
        }
      })
    } catch {}
  }

  return { success: true, updatedProg, rewards }
}

export function saveRoadmapFlowState(
  user: ProgressUserLike | null | undefined,
  payload: { roadmapFlowState: "empty" | "ready"; fileName?: string; fileSize?: string }
): UserProgressData {
  return updateUserProgress(user, (prev) => {
    if (payload.roadmapFlowState === "empty") {
      return {
        ...prev,
        roadmapFlowState: "empty",
        completedTasks: {},
        quizAnswers: {},
        codeDrafts: {},
        hintsRemaining: {},
      }
    }
    return {
      ...prev,
      roadmapFlowState: payload.roadmapFlowState,
      fileName: payload.fileName ?? prev.fileName,
      fileSize: payload.fileSize ?? prev.fileSize,
    }
  })
}

export function saveQuizProgress(
  user: ProgressUserLike | null | undefined,
  taskId: string,
  quizState: QuizProgressItem
): UserProgressData {
  if (!taskId) return getUserProgress(user)
  const next = updateUserProgress(user, (prev) => ({
    ...prev,
    quizAnswers: {
      ...prev.quizAnswers,
      [taskId]: {
        ...(prev.quizAnswers[taskId] || {}),
        ...quizState,
      },
    },
  }))

  if (user?.id) {
    syncTaskProgressToSupabase(user.id, taskId, undefined, quizState).catch(() => {})
  }

  return next
}

export function saveCodeProgress(
  user: ProgressUserLike | null | undefined,
  taskId: string,
  codeState: Partial<CodeProgressItem>
): UserProgressData {
  if (!taskId) return getUserProgress(user)

  return updateUserProgress(user, (prev) => {
    const existing = prev.codeDrafts[taskId]
    const baseDraft =
      typeof existing === "object" && existing !== null
        ? existing
        : typeof existing === "string"
        ? { code: existing }
        : { code: "" }

    return {
      ...prev,
      codeDrafts: {
        ...prev.codeDrafts,
        [taskId]: {
          ...baseDraft,
          ...codeState,
        },
      },
    }
  })
}

export function saveHintsProgress(
  user: ProgressUserLike | null | undefined,
  taskId: string,
  remaining: number
): UserProgressData {
  if (!taskId) return getUserProgress(user)
  return updateUserProgress(user, (prev) => ({
    ...prev,
    hintsRemaining: {
      ...prev.hintsRemaining,
      [taskId]: remaining,
    },
  }))
}

export async function markTaskAsCompleted(
  user: ProgressUserLike | null | undefined,
  taskId: string,
  nodeMetrics?: Record<string, any> | null,
  quizState?: QuizProgressItem | null
): Promise<UserProgressData> {
  if (!taskId) return getUserProgress(user)

  const next = updateUserProgress(user, (prev) => ({
    ...prev,
    completedTasks: {
      ...prev.completedTasks,
      [taskId]: true,
    },
    ...(quizState
      ? {
          quizAnswers: {
            ...prev.quizAnswers,
            [taskId]: {
              ...(prev.quizAnswers[taskId] || {}),
              ...quizState,
            },
          },
        }
      : {}),
  }))

  if (user?.id) {
    await syncTaskProgressToSupabase(user.id, taskId, true, quizState ?? null, nodeMetrics).catch(
      () => {}
    )
  }

  return next
}

export function clearGuestProgress(guestId?: string): void {
  if (typeof window === "undefined") return
  try {
    if (guestId) {
      window.sessionStorage.removeItem(`${GUEST_PROGRESS_PREFIX}${guestId}`)
    }
    const keysToRemove: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i)
      if (k && k.startsWith(GUEST_PROGRESS_PREFIX)) {
        keysToRemove.push(k)
      }
    }
    keysToRemove.forEach((k) => window.sessionStorage.removeItem(k))
  } catch {}
}

export function sanitizeUserProgress(
  baseNodes: any[] = [],
  rawCompletedTasks: Record<string, boolean> = {}
): Record<string, boolean> {
  if (!rawCompletedTasks || typeof rawCompletedTasks !== "object") {
    return {}
  }

  const completedMap: Record<string, boolean> = { ...rawCompletedTasks }
  const completedNodeIds = new Set<string>()
  const unlockedNodeIds = new Set<string>()

  let changed = true
  let iterations = 0
  const maxIterations = Math.max(10, baseNodes.length * 2)

  while (changed && iterations < maxIterations) {
    changed = false
    iterations++

    for (const node of baseNodes) {
      if (completedNodeIds.has(node.id)) continue

      const prereqs: string[] = Array.isArray(node.prerequisites) ? node.prerequisites : []
      const allPrereqsDone =
        prereqs.length === 0 || prereqs.every((pId) => completedNodeIds.has(pId))

      if (allPrereqsDone) {
        if (!unlockedNodeIds.has(node.id)) {
          unlockedNodeIds.add(node.id)
          changed = true
        }

        const nodeTasks: any[] = Array.isArray(node.tasks) ? node.tasks : []
        const totalTasks = nodeTasks.length
        const doneTasks = nodeTasks.filter((t) => Boolean(completedMap[t.id]))

        if (totalTasks > 0 && doneTasks.length >= totalTasks) {
          completedNodeIds.add(node.id)
          changed = true
        }
      }
    }
  }

  const aliasMap = LEGACY_TASK_ALIASES as Record<string, string[]>

  for (const node of baseNodes) {
    if (!unlockedNodeIds.has(node.id)) {
      const nodeTasks: any[] = Array.isArray(node.tasks) ? node.tasks : []
      nodeTasks.forEach((t) => {
        delete completedMap[t.id]
      })
      delete completedMap[`${node.id}-task-1`]
      delete completedMap[`${node.id}-task-2`]
      delete completedMap[`${node.id}-task-3`]
      const aliases = aliasMap[node.id]
      if (Array.isArray(aliases)) {
        aliases.forEach((aliasId) => delete completedMap[aliasId])
      }
    }
  }

  return completedMap
}

export function applyUserProgressToNodes<T extends Record<string, any>>(
  baseNodes: T[] = [],
  userProgress: UserProgressData | null = null
): T[] {
  if (!Array.isArray(baseNodes) || baseNodes.length === 0) {
    return []
  }

  const rawCompletedMap: Record<string, boolean> = {}
  for (const node of baseNodes) {
    const nodeTasks: any[] = Array.isArray(node.tasks) ? node.tasks : []
    for (const t of nodeTasks) {
      if (t?.id && (t.status === "completed" || t.completed === true)) {
        rawCompletedMap[t.id] = true
      }
    }
  }
  for (const [taskId, isDone] of Object.entries(userProgress?.completedTasks || {})) {
    if (isDone) {
      rawCompletedMap[taskId] = true
    }
  }
  const sanitizedCompletedMap = sanitizeUserProgress(baseNodes, rawCompletedMap)

  const completedNodeIds = new Set<string>()
  const unlockedNodeIds = new Set<string>()

  let changed = true
  let iterations = 0
  const maxIterations = Math.max(10, baseNodes.length * 2)

  while (changed && iterations < maxIterations) {
    changed = false
    iterations++

    for (const node of baseNodes) {
      if (completedNodeIds.has(node.id)) continue

      const prereqs: string[] = Array.isArray(node.prerequisites) ? node.prerequisites : []
      const allPrereqsDone =
        prereqs.length === 0 || prereqs.every((pId) => completedNodeIds.has(pId))

      if (allPrereqsDone) {
        if (!unlockedNodeIds.has(node.id)) {
          unlockedNodeIds.add(node.id)
          changed = true
        }

        const nodeTasks: any[] = Array.isArray(node.tasks) ? node.tasks : []
        const totalTasks = nodeTasks.length
        const doneTasks = nodeTasks.filter((t) => Boolean(sanitizedCompletedMap[t.id]))

        if (totalTasks > 0 && doneTasks.length >= totalTasks) {
          completedNodeIds.add(node.id)
          changed = true
        }
      }
    }
  }

  return baseNodes.map((node) => {
    const isUnlocked = unlockedNodeIds.has(node.id)
    const nodeTasks: any[] = Array.isArray(node.tasks) ? node.tasks : []
    const totalTasks = nodeTasks.length

    if (!isUnlocked) {
      return {
        ...node,
        status: "locked",
        completedTasks: 0,
        totalTasks,
        progress: 0,
        tasks: nodeTasks.map((t) => ({ ...t, status: "locked" })),
      }
    }

    const doneTasksCount = nodeTasks.filter((t) => Boolean(sanitizedCompletedMap[t.id])).length
    const isAllDone = doneTasksCount >= totalTasks && totalTasks > 0

    if (isAllDone) {
      return {
        ...node,
        status: "completed",
        completedTasks: totalTasks,
        totalTasks,
        progress: 100,
        tasks: nodeTasks.map((t) => ({ ...t, status: "completed" })),
      }
    }

    let assignedCurrent = false
    const currentTasks = nodeTasks.map((t) => {
      if (Boolean(sanitizedCompletedMap[t.id])) {
        return { ...t, status: "completed" }
      }
      if (!assignedCurrent) {
        assignedCurrent = true
        return { ...t, status: "current" }
      }
      return { ...t, status: "locked" }
    })

    return {
      ...node,
      status: "current",
      completedTasks: doneTasksCount,
      totalTasks,
      progress: totalTasks > 0 ? Math.round((doneTasksCount / totalTasks) * 100) : 0,
      tasks: currentTasks,
    }
  })
}
