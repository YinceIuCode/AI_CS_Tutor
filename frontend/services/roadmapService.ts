import { applyUserProgressToNodes, type UserProgressData } from "./progressService"
import { apiClient } from "./apiClient"
import { buildWorkspaceUrl, resolveTaskBySegment } from "@/lib/workspaceUrl"

export interface RoadmapTaskItem {
  id: string
  nodeId?: string
  title: string
  description?: string
  type: "theory" | "quiz" | "coding" | string
  status: "completed" | "current" | "locked" | string
  completed?: boolean
  sequenceOrder?: number
  [key: string]: any
}

export interface RoadmapNodeItem {
  id: string
  groupId?: string | null
  shortCode: string
  label: string
  description: string
  status: "completed" | "current" | "locked" | string
  complexity?: string
  target_complexity?: string
  progress: number
  completedTasks: number
  totalTasks: number
  prerequisites: string[]
  tasks: RoadmapTaskItem[]
  groundingStatus?: string
  hasCoding?: boolean
  expectedTaskTypes?: string[]
  socraticProfile?: Record<string, any>
  [key: string]: any
}

export interface RoadmapFetchOptions {
  fileName?: string
  fileSize?: string
  documentId?: string
  groupId?: string
  courseId?: string
  courseTitle?: string
  nodes?: RoadmapNodeItem[]
}

export function buildRoadmapPayload(nodes: any[], documentMeta: any = null) {
  const safeNodes = Array.isArray(nodes) ? nodes : []
  const resolvedDoc = documentMeta || null
  const totalCount = safeNodes.length
  const unlockedCount = safeNodes.filter((node) => node.status !== "locked").length
  const masterySum = safeNodes.reduce((acc, node) => {
    const nodeTotal = Number(node.totalTasks || 0)
    const nodeDone = Number(node.completedTasks || 0)
    if (nodeTotal <= 0) return acc
    return acc + Math.min(1, nodeDone / nodeTotal)
  }, 0)
  const completionPercent =
    totalCount > 0 ? Math.round((masterySum / totalCount) * 100) : 0

  const courseTitle =
    resolvedDoc?.courseTitle ||
    resolvedDoc?.title ||
    resolvedDoc?.name ||
    "Course Roadmap"

  return {
    courseTitle,
    completionPercent,
    unlockedCount,
    totalCount,
    nodes: safeNodes,
    knowledgeBase: {
      documents: resolvedDoc ? [resolvedDoc] : [],
      totalDocuments: resolvedDoc ? 1 : 0,
      ragStatus: "RAG Citations Active",
    },
  }
}

export function mergeRoadmapWithUserProgress(
  roadmapPayload: any,
  userProgress: UserProgressData | null
) {
  if (!roadmapPayload || !Array.isArray(roadmapPayload.nodes)) {
    return roadmapPayload
  }
  const mergedNodes = applyUserProgressToNodes(roadmapPayload.nodes, userProgress)
  const docMeta = roadmapPayload.knowledgeBase?.documents?.[0] || null
  const built = buildRoadmapPayload(mergedNodes, docMeta)
  return {
    ...built,
    courseTitle: roadmapPayload.courseTitle || built.courseTitle,
  }
}

export async function fetchRoadmapData(options: RoadmapFetchOptions = {}) {
  const {
    documentId = "",
    groupId = "",
    courseId = "",
  } = options

  const params = new URLSearchParams()
  if (groupId) params.set("group_id", groupId)
  if (courseId) params.set("course_id", courseId)
  if (documentId) params.set("document_id", documentId)

  const query = params.toString()
  const data = await apiClient.get<any>(`/api/roadmap${query ? `?${query}` : ""}`, {
    unwrapEnvelope: false,
  })
  if (data && Array.isArray(data.nodes)) {
    return data
  }
  throw new Error("Invalid roadmap response from server.")
}

export async function fetchNodeWithTasks(nodeId: string): Promise<any | null> {
  if (!nodeId) return null
  const res = await apiClient.get<any>(
    `/api/roadmap/nodes/${encodeURIComponent(nodeId)}`
  )
  const node = res?.data ?? res
  return node && node.id ? node : null
}

export async function fetchTaskDetail(taskId: string): Promise<any | null> {
  if (!taskId) return null
  try {
    const res = await apiClient.get<any>(`/api/tasks/${encodeURIComponent(taskId)}`)
    const task = res?.data ?? res
    return task && (task.id || task.title || task.markdownContent || task.questions)
      ? task
      : null
  } catch {
    return null
  }
}

export function getInitialTaskForNode(node: any) {
  if (!node || !Array.isArray(node.tasks) || node.tasks.length === 0) {
    return null
  }
  const currentTask = node.tasks.find((t: any) => t.status === "current")
  if (currentTask) return currentTask

  const accessibleTask = node.tasks.find((t: any) => t.status !== "locked")
  return accessibleTask || node.tasks[0]
}

export function getWorkspaceRouteForNode(node: any): string {
  if (!node?.id) return "/roadmap"
  const targetTask = getInitialTaskForNode(node)
  return buildWorkspaceUrl(node.id, targetTask || "theory")
}

export function getRoadmapNodeById(nodes: any[] = [], nodeId: string | null | undefined) {
  if (!nodeId || !Array.isArray(nodes)) return null
  const found = nodes.find((node) => node.id === nodeId)
  if (!found) return null

  const prerequisiteNodes = (found.prerequisites || [])
    .map((prereqId: string) => nodes.find((n) => n.id === prereqId))
    .filter(Boolean)

  return {
    ...found,
    prerequisiteLabels: prerequisiteNodes.map((n: any) => n.label),
    workspaceHref: getWorkspaceRouteForNode(found),
  }
}

function buildFallbackDynamicNode(nodeId: string, taskId?: string): RoadmapNodeItem {
  const resolvedTaskId = taskId || `${nodeId}-task-1`
  return {
    id: nodeId,
    shortCode: "01",
    label: nodeId,
    description: "",
    status: "current",
    complexity: "O(1)",
    progress: 0,
    completedTasks: 0,
    totalTasks: 1,
    prerequisites: [],
    tasks: [
      {
        id: resolvedTaskId,
        title: "Task 1",
        description: "",
        type: "theory",
        status: "current",
      },
    ],
  } as RoadmapNodeItem
}

export function resolveWorkspaceSession(
  nodeId?: string,
  taskId?: string,
  userProgress: UserProgressData | null = null,
  customNodes: RoadmapNodeItem[] | null = null
) {
  const hasCustomNodes = Array.isArray(customNodes) && customNodes.length > 0
  const candidateNodes = hasCustomNodes
    ? customNodes.map((n) =>
        customNodes.length === 1 ? { ...n, prerequisites: [] } : n
      )
    : []

  const effectiveNodes = userProgress
    ? applyUserProgressToNodes(candidateNodes, userProgress)
    : candidateNodes

  const node =
    (nodeId
      ? effectiveNodes.find((n) => n.id === nodeId) || buildFallbackDynamicNode(nodeId, taskId)
      : effectiveNodes[0]) || buildFallbackDynamicNode(nodeId || "node", taskId)

  const nodeTasks = Array.isArray(node.tasks) ? node.tasks : []
  const activeTask =
    (taskId ? resolveTaskBySegment(nodeTasks, taskId) : undefined) ||
    getInitialTaskForNode(node) ||
    nodeTasks[0]

  const hasEmbeddedDetail =
    activeTask &&
    Boolean(
      (activeTask as any).markdownContent ||
        Array.isArray((activeTask as any).questions) ||
        (activeTask as any).starterCode ||
        (activeTask as any).problemStatement
    )
  const taskDetail = hasEmbeddedDetail ? activeTask : null

  return {
    node,
    activeTask,
    taskDetail,
  }
}

export async function resolveWorkspaceSessionAsync(
  nodeId?: string,
  taskId?: string,
  userProgress: UserProgressData | null = null,
  options: RoadmapFetchOptions = {}
) {
  let dynamicNodes = Array.isArray(options?.nodes) ? options.nodes : null

  if (!dynamicNodes && (options?.groupId || options?.courseId || options?.documentId)) {
    try {
      const roadmap = await fetchRoadmapData(options)
      if (roadmap && Array.isArray(roadmap.nodes) && roadmap.nodes.length > 0) {
        dynamicNodes = roadmap.nodes
      }
    } catch {}
  }

  const baseSession = resolveWorkspaceSession(nodeId, taskId, userProgress, dynamicNodes)
  const targetTaskId = taskId || baseSession.activeTask?.id

  if (targetTaskId) {
    const detail = await fetchTaskDetail(targetTaskId)
    if (detail) {
      return {
        ...baseSession,
        taskDetail: detail,
      }
    }
  }

  return baseSession
}

export async function evaluateQuizAnswer(
  taskId: string,
  selectedOption: string,
  questionIndex?: number
) {
  try {
    const payload: Record<string, any> = { taskId, selectedOption }
    if (typeof questionIndex === "number") {
      payload.questionIndex = questionIndex
    }
    const res = await apiClient.post<any>("/api/quiz/evaluate", payload)
    return res?.data ?? res
  } catch (err: any) {
    console.warn("[RoadmapService] Quiz evaluate API unreachable:", err?.message)
    return null
  }
}

export async function submitQuizAttempt(
  taskId: string,
  answers: Record<string, string | null>,
  nodeMetrics?: Record<string, any> | null
) {
  try {
    const payload: Record<string, any> = { taskId, answers }
    if (nodeMetrics) {
      payload.nodeMetrics = nodeMetrics
    }
    const res = await apiClient.post<any>("/api/quiz/evaluate", payload)
    return res?.data ?? res
  } catch (err: any) {
    console.warn("[RoadmapService] Quiz submit API unreachable:", err?.message)
    return null
  }
}

export interface RegenerateNodeTaskResponse {
  nodeId: string
  taskType: "quiz" | "coding"
  task: any
  isPracticeMode: boolean
  isCapstone: boolean
}

export async function regenerateNodeQuiz(
  nodeId: string
): Promise<RegenerateNodeTaskResponse> {
  const res = await apiClient.post<any>(
    `/api/nodes/${encodeURIComponent(nodeId)}/quiz/regenerate`,
    {}
  )
  const payload = res?.data ?? res
  if (!payload || !payload.task) {
    throw new Error(res?.message || "Failed to generate a new quiz.")
  }
  return payload as RegenerateNodeTaskResponse
}

export async function regenerateNodeCoding(
  nodeId: string
): Promise<RegenerateNodeTaskResponse> {
  const res = await apiClient.post<any>(
    `/api/nodes/${encodeURIComponent(nodeId)}/coding/regenerate`,
    {}
  )
  const payload = res?.data ?? res
  if (!payload || !payload.task) {
    throw new Error(res?.message || "Failed to generate a new coding problem.")
  }
  return payload as RegenerateNodeTaskResponse
}
