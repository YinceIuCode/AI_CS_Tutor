import type { CourseGroup } from "@/components/roadmap/ragTypes"

export interface CachedRoadmapEntry {
  courseTitle: string
  nodes: any[]
  fetchedAt: number
}

export interface RoadmapCacheSnapshot {
  groups: CourseGroup[]
  activeGroupId: string | null
  roadmapByGroupId: Record<string, CachedRoadmapEntry>
}

const SESSION_KEY_PREFIX = "offbyone_roadmap_cache_v1_"
const TRANSITION_INTENT_KEY = "offbyone_roadmap_transition_intent_v1"
const memoryCache = new Map<string, RoadmapCacheSnapshot>()
const workspaceNodeCache = new Map<string, any>()

export type RoadmapTransitionIntent =
  | { type: "completed"; fromNodeId: string; groupId?: string | null; createdAt?: number }
  | { type: "return"; nodeId: string; groupId?: string | null; createdAt?: number }
  | { type: "first_reveal"; nodeId: string; groupId?: string | null; createdAt?: number }

let memoryTransitionIntent: RoadmapTransitionIntent | null = null

export function setRoadmapTransitionIntent(intent: RoadmapTransitionIntent | null): void {
  const stamped = intent ? { ...intent, createdAt: intent.createdAt ?? Date.now() } : null
  memoryTransitionIntent = stamped
  if (typeof window === "undefined") return
  try {
    if (stamped) {
      window.sessionStorage.setItem(TRANSITION_INTENT_KEY, JSON.stringify(stamped))
    } else {
      window.sessionStorage.removeItem(TRANSITION_INTENT_KEY)
    }
  } catch {}
}

export function consumeRoadmapTransitionIntent(
  expectedGroupId?: string | null
): RoadmapTransitionIntent | null {
  let intent = memoryTransitionIntent
  if (!intent && typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(TRANSITION_INTENT_KEY)
      if (raw) {
        intent = JSON.parse(raw) as RoadmapTransitionIntent
      }
    } catch {
      intent = null
    }
  }

  memoryTransitionIntent = null
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(TRANSITION_INTENT_KEY)
    } catch {}
  }

  if (!intent || typeof intent !== "object") return null
  if (intent.createdAt && Date.now() - intent.createdAt > 5 * 60 * 1000) return null
  if (
    expectedGroupId &&
    intent.groupId &&
    intent.groupId !== expectedGroupId
  ) {
    return null
  }
  return intent
}

function workspaceCacheKey(userId: string | null | undefined, nodeId: string): string {
  return `${userId || "anon"}::${nodeId}`
}

export function getCachedWorkspaceNode(
  userId: string | null | undefined,
  nodeId: string
): any | null {
  if (!nodeId) return null
  return workspaceNodeCache.get(workspaceCacheKey(userId, nodeId)) || null
}

export function setCachedWorkspaceNode(
  userId: string | null | undefined,
  nodeId: string,
  node: any | null
): void {
  if (!nodeId) return
  const key = workspaceCacheKey(userId, nodeId)
  if (node && node.id) {
    workspaceNodeCache.set(key, node)
  } else {
    workspaceNodeCache.delete(key)
  }
}

export function markCachedWorkspaceTaskCompleted(
  userId: string | null | undefined,
  nodeId: string,
  taskId: string
): void {
  if (!nodeId || !taskId) return
  const key = workspaceCacheKey(userId, nodeId)
  const existing = workspaceNodeCache.get(key)
  if (!existing || !Array.isArray(existing.tasks)) return
  const updatedTasks = existing.tasks.map((t: any) =>
    t.id === taskId ? { ...t, status: "completed" } : t
  )
  workspaceNodeCache.set(key, {
    ...existing,
    tasks: updatedTasks,
  })
}

function persistToSession(userId: string, snapshot: RoadmapCacheSnapshot): void {
  if (typeof window === "undefined" || !userId) return
  try {
    window.sessionStorage.setItem(
      `${SESSION_KEY_PREFIX}${userId}`,
      JSON.stringify(snapshot)
    )
  } catch {}
}

function loadFromSession(userId: string): RoadmapCacheSnapshot | null {
  if (typeof window === "undefined" || !userId) return null
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_KEY_PREFIX}${userId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.groups)) return null
    return {
      groups: parsed.groups,
      activeGroupId: typeof parsed.activeGroupId === "string" ? parsed.activeGroupId : null,
      roadmapByGroupId:
        parsed.roadmapByGroupId && typeof parsed.roadmapByGroupId === "object"
          ? parsed.roadmapByGroupId
          : {},
    }
  } catch {
    return null
  }
}

function hydrateGroupsWithRoadmaps(
  groups: CourseGroup[],
  roadmapByGroupId: Record<string, CachedRoadmapEntry>
): CourseGroup[] {
  return groups.map((g) => {
    const cached = roadmapByGroupId[g.id]
    if (cached && Array.isArray(cached.nodes) && cached.nodes.length > 0) {
      return {
        ...g,
        roadmap: {
          courseTitle: cached.courseTitle || g.name,
          nodes: cached.nodes,
        },
      }
    }
    return g
  })
}

export function getRoadmapCache(userId?: string | null): RoadmapCacheSnapshot | null {
  if (!userId) return null
  let snap = memoryCache.get(userId) || null
  if (!snap) {
    snap = loadFromSession(userId)
    if (snap) {
      memoryCache.set(userId, snap)
    }
  }
  if (!snap) return null
  return {
    groups: hydrateGroupsWithRoadmaps(snap.groups, snap.roadmapByGroupId),
    activeGroupId: snap.activeGroupId,
    roadmapByGroupId: { ...snap.roadmapByGroupId },
  }
}

export function setCachedGroups(
  userId: string | null | undefined,
  groups: CourseGroup[],
  activeGroupId?: string | null
): void {
  if (!userId) return
  const existing = memoryCache.get(userId) || loadFromSession(userId)
  const roadmapByGroupId: Record<string, CachedRoadmapEntry> = {
    ...(existing?.roadmapByGroupId || {}),
  }

  for (const g of groups) {
    if (g.roadmap && Array.isArray(g.roadmap.nodes) && g.roadmap.nodes.length > 0) {
      roadmapByGroupId[g.id] = {
        courseTitle: g.roadmap.courseTitle || g.name,
        nodes: g.roadmap.nodes,
        fetchedAt: Date.now(),
      }
    }
  }

  const nextActiveId =
    activeGroupId !== undefined
      ? activeGroupId
      : existing?.activeGroupId && groups.some((g) => g.id === existing.activeGroupId)
      ? existing.activeGroupId
      : groups[0]?.id || null

  const snapshot: RoadmapCacheSnapshot = {
    groups: hydrateGroupsWithRoadmaps(groups, roadmapByGroupId),
    activeGroupId: nextActiveId,
    roadmapByGroupId,
  }
  memoryCache.set(userId, snapshot)
  persistToSession(userId, snapshot)
}

export function setCachedActiveGroupId(
  userId: string | null | undefined,
  activeGroupId: string | null
): void {
  if (!userId) return
  const existing = memoryCache.get(userId) || loadFromSession(userId)
  if (!existing) return
  const snapshot: RoadmapCacheSnapshot = {
    ...existing,
    activeGroupId,
  }
  memoryCache.set(userId, snapshot)
  persistToSession(userId, snapshot)
}

export function setCachedRoadmap(
  userId: string | null | undefined,
  groupId: string,
  roadmap: { courseTitle: string; nodes: any[] } | null
): void {
  if (!userId || !groupId) return
  const existing = memoryCache.get(userId) || loadFromSession(userId) || {
    groups: [],
    activeGroupId: groupId,
    roadmapByGroupId: {},
  }
  const roadmapByGroupId = { ...existing.roadmapByGroupId }
  if (roadmap && Array.isArray(roadmap.nodes) && roadmap.nodes.length > 0) {
    roadmapByGroupId[groupId] = {
      courseTitle: roadmap.courseTitle,
      nodes: roadmap.nodes,
      fetchedAt: Date.now(),
    }
  } else {
    delete roadmapByGroupId[groupId]
  }
  const groups = existing.groups.map((g) =>
    g.id === groupId
      ? {
          ...g,
          roadmap:
            roadmap && roadmap.nodes.length > 0
              ? { courseTitle: roadmap.courseTitle || g.name, nodes: roadmap.nodes }
              : null,
        }
      : g
  )
  const snapshot: RoadmapCacheSnapshot = {
    groups,
    activeGroupId: existing.activeGroupId,
    roadmapByGroupId,
  }
  memoryCache.set(userId, snapshot)
  persistToSession(userId, snapshot)
}

export function invalidateRoadmapCache(
  userId: string | null | undefined,
  groupId: string
): void {
  setCachedRoadmap(userId, groupId, null)
}

export function clearWorkspaceCacheForGroup(
  userId: string | null | undefined,
  groupId: string
): void {
  if (!groupId) return
  const prefix = `${groupId.slice(0, 8)}_`
  for (const key of Array.from(workspaceNodeCache.keys())) {
    const parts = key.split("::")
    const nodeId = parts[1] || ""
    if ((!userId || parts[0] === userId) && nodeId.startsWith(prefix)) {
      workspaceNodeCache.delete(key)
    }
  }
}

export function clearAllRoadmapCache(userId?: string | null): void {
  if (userId) {
    memoryCache.delete(userId)
    for (const key of Array.from(workspaceNodeCache.keys())) {
      if (key.startsWith(`${userId}::`)) {
        workspaceNodeCache.delete(key)
      }
    }
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem(`${SESSION_KEY_PREFIX}${userId}`)
      } catch {}
    }
    return
  }
  memoryCache.clear()
  workspaceNodeCache.clear()
  if (typeof window !== "undefined") {
    try {
      const keysToRemove: string[] = []
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const key = window.sessionStorage.key(i)
        if (key && key.startsWith(SESSION_KEY_PREFIX)) {
          keysToRemove.push(key)
        }
      }
      keysToRemove.forEach((k) => window.sessionStorage.removeItem(k))
    } catch {}
  }
}
