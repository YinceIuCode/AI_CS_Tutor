import { ApiError, apiClient, extractApiErrorMessage, type SseEvent } from "./apiClient"

export type RagFileStatus = "reading" | "indexing" | "indexed" | "cached" | "error"
export type RagIngestionStage = "queued" | "extracting" | "embedding" | "saving" | "done" | "error"
export type RagFileRole = "syllabus" | "lecture"
export type NodeGroundingStatus = "grounded" | "ungrounded" | "update_available"

export interface RagFile {
  id: string
  name: string
  sizeLabel: string
  pages: number
  chunks: number
  role: RagFileRole
  pinnedNodeIds: string[]
  status: RagFileStatus
  stage?: RagIngestionStage
  processedChunks?: number
  totalChunks?: number
  errorMessage?: string | null
}

export interface CourseRoadmapData {
  courseTitle: string
  nodes: any[]
}

export interface CourseGroup {
  id: string
  name: string
  createdAt: string
  files: RagFile[]
  roadmap: CourseRoadmapData | null
}

export interface StagedPdfFile {
  id: string
  name: string
  sizeLabel: string
  pages: number
  chunks: number
  role: RagFileRole
}

export interface DocumentStatusResult {
  id: string
  status: RagFileStatus
  chunks: number
  pages: number
  stage: RagIngestionStage
  processedChunks: number
  totalChunks: number
  errorMessage: string | null
}

export interface GroupRoadmapResponse {
  groupId: string
  courseTitle: string
  nodes: any[]
}

export interface GroupRoadmapGenerateResponse extends GroupRoadmapResponse {
  reused: boolean
  reuseMode: string
}

export interface NodeTasksGenerateResponse {
  groupId: string
  nodeId: string
  source: string
  groundingStatus: NodeGroundingStatus
  tasks: any[]
}

export function getFileProgressDisplay(file: RagFile): { label: string; percent: number } {
  if (file.status === "indexed" || file.status === "cached") {
    return { label: "Done", percent: 100 }
  }
  const stage = file.stage || (file.status === "reading" ? "extracting" : "embedding")
  const processed = file.processedChunks ?? 0
  const total = file.totalChunks ?? 0

  if (stage === "queued") {
    return { label: "Queued · Waiting turn...", percent: 6 }
  }
  if (stage === "saving") {
    return { label: "Saving vectors...", percent: 95 }
  }
  if (stage === "embedding" && total > 0) {
    const rawPct = Math.min(100, Math.round((processed / total) * 100))
    const barPct = Math.min(92, Math.max(6, Math.round(6 + (processed / total) * 86)))
    return {
      label: `Embedding ${processed}/${total} chunks • ${rawPct}%`,
      percent: barPct,
    }
  }
  if (stage === "embedding") {
    return { label: "Embedding chunks...", percent: 14 }
  }
  return { label: "Reading PDF...", percent: 6 }
}

export const MAX_COURSE_GROUPS = 5

function normalizeFileStatus(raw: unknown): RagFileStatus {
  const normalized = String(raw ?? "").trim().toLowerCase()
  if (
    normalized === "reading" ||
    normalized === "indexing" ||
    normalized === "indexed" ||
    normalized === "cached" ||
    normalized === "error"
  ) {
    return normalized
  }
  if (normalized === "processing" || normalized === "pending") return "indexing"
  return "indexed"
}

export function mapBackendDocument(doc: any): RagFile {
  const rawPins = doc?.pinned_node_ids ?? doc?.pinnedNodeIds
  return {
    id: String(doc?.id || ""),
    name: String(doc?.name || "document.pdf"),
    sizeLabel: String(doc?.file_size || doc?.fileSize || doc?.sizeLabel || "0 KB"),
    pages: Number(doc?.page_count ?? doc?.pageCount ?? doc?.pages ?? 0),
    chunks: Number(doc?.chunks_count ?? doc?.chunksCount ?? doc?.chunks ?? 0),
    role: String(doc?.role || "").toLowerCase() === "syllabus" ? "syllabus" : "lecture",
    pinnedNodeIds: Array.isArray(rawPins) ? rawPins.map(String) : [],
    status: normalizeFileStatus(doc?.status),
  }
}

export function mapBackendGroup(group: any): CourseGroup {
  const rawDocs = Array.isArray(group?.documents)
    ? group.documents
    : Array.isArray(group?.files)
    ? group.files
    : []
  return {
    id: String(group?.id || ""),
    name: String(group?.name || "Untitled Course"),
    createdAt: String(group?.created_at || group?.createdAt || new Date().toISOString()),
    files: rawDocs.map(mapBackendDocument),
    roadmap: group?.roadmap || null,
  }
}

export async function listGroups(): Promise<CourseGroup[]> {
  const res = await apiClient.get<any>("/api/groups")
  const rows = Array.isArray(res)
    ? res
    : Array.isArray(res?.groups)
    ? res.groups
    : Array.isArray(res?.data?.groups)
    ? res.data.groups
    : Array.isArray(res?.data)
    ? res.data
    : []
  return rows.map(mapBackendGroup)
}

export async function createGroup(name: string): Promise<CourseGroup> {
  const res = await apiClient.post<any>("/api/groups", { name })
  return mapBackendGroup(res?.group || res?.data?.group || res?.data || res)
}

export async function deleteGroup(groupId: string): Promise<void> {
  await apiClient.delete(`/api/groups/${encodeURIComponent(groupId)}`)
}

export async function uploadGroupPdf(
  groupId: string,
  file: File,
  options: { role: RagFileRole; pinnedNodeIds?: string[]; replaceDocumentId?: string }
): Promise<RagFile> {
  const formData = new FormData()
  formData.append("file", file)
  formData.append("role", options.role)
  if (options.pinnedNodeIds && options.pinnedNodeIds.length > 0) {
    formData.append("pinned_node_ids", JSON.stringify(options.pinnedNodeIds))
  }
  if (options.replaceDocumentId) {
    formData.append("replace_document_id", options.replaceDocumentId)
  }
  const res = await apiClient.upload<any>(
    `/api/groups/${encodeURIComponent(groupId)}/documents`,
    formData
  )
  const rejectedList = Array.isArray(res?.rejected)
    ? res.rejected
    : Array.isArray(res?.errors)
    ? res.errors
    : Array.isArray(res?.failed)
    ? res.failed
    : []
  if (rejectedList.length > 0 || (typeof res?.failed === "number" && res.failed > 0)) {
    const firstItem = rejectedList[0]
    const reason =
      (typeof firstItem === "string"
        ? firstItem
        : firstItem?.reason_vi || firstItem?.reason || firstItem?.message || firstItem?.detail) ||
      extractApiErrorMessage(res, 422)
    throw new ApiError(`${file.name}: ${reason}`, 422, res)
  }
  return mapBackendDocument(res?.document || res?.data?.document || res?.data || res)
}

export async function retryGroupDocument(
  groupId: string,
  docId: string,
  file?: File
): Promise<RagFile> {
  const formData = new FormData()
  if (file) {
    formData.append("file", file)
  }
  const res = await apiClient.upload<any>(
    `/api/groups/${encodeURIComponent(groupId)}/documents/${encodeURIComponent(docId)}/retry`,
    formData
  )
  return mapBackendDocument(res?.document || res?.data?.document || res?.data || res)
}

export async function getDocumentStatus(
  groupId: string,
  docId: string
): Promise<DocumentStatusResult> {
  const res = await apiClient.get<any>(
    `/api/groups/${encodeURIComponent(groupId)}/documents/${encodeURIComponent(docId)}/status`
  )
  const payload = res?.document || res?.data || res
  const status = normalizeFileStatus(payload?.status)
  const rawStage = String(payload?.stage || "").trim().toLowerCase()
  const stage: RagIngestionStage =
    rawStage === "queued" ||
    rawStage === "extracting" ||
    rawStage === "embedding" ||
    rawStage === "saving" ||
    rawStage === "done" ||
    rawStage === "error"
      ? rawStage
      : status === "indexed" || status === "cached"
      ? "done"
      : status === "error"
      ? "error"
      : "queued"

  return {
    id: String(payload?.id || docId),
    status,
    chunks: Number(payload?.chunks_count ?? payload?.chunksCount ?? payload?.chunks ?? 0),
    pages: Number(payload?.page_count ?? payload?.pageCount ?? payload?.pages ?? 0),
    stage,
    processedChunks: Number(payload?.processed_chunks ?? payload?.processedChunks ?? 0),
    totalChunks: Number(payload?.total_chunks ?? payload?.totalChunks ?? 0),
    errorMessage: payload?.error_message ?? payload?.errorMessage ?? null,
  }
}

export async function updateGroupDocument(
  groupId: string,
  fileId: string,
  payload: { role?: RagFileRole; pinnedNodeIds?: string[] }
): Promise<RagFile> {
  const body: Record<string, any> = {}
  if (payload.role !== undefined) body.role = payload.role
  if (payload.pinnedNodeIds !== undefined) body.pinned_node_ids = payload.pinnedNodeIds
  const res = await apiClient.patch<any>(
    `/api/groups/${encodeURIComponent(groupId)}/documents/${encodeURIComponent(fileId)}`,
    body
  )
  return mapBackendDocument(res?.document || res?.data?.document || res?.data || res)
}

export async function pinFileToNodes(
  groupId: string,
  fileId: string,
  pinnedNodeIds: string[]
): Promise<RagFile> {
  const res = await apiClient.patch<any>(
    `/api/groups/${encodeURIComponent(groupId)}/documents/${encodeURIComponent(fileId)}/pin`,
    { pinned_node_ids: pinnedNodeIds }
  )
  return mapBackendDocument(res?.document || res?.data?.document || res?.data || res)
}

export async function deleteGroupDocument(groupId: string, fileId: string): Promise<void> {
  await apiClient.delete(
    `/api/groups/${encodeURIComponent(groupId)}/documents/${encodeURIComponent(fileId)}`
  )
}

export async function getGroupRoadmap(groupId: string): Promise<GroupRoadmapResponse> {
  const res = await apiClient.get<any>(
    `/api/groups/${encodeURIComponent(groupId)}/roadmap`
  )
  const payload = res?.data || res || {}
  return {
    groupId: String(payload.groupId || groupId),
    courseTitle: String(payload.courseTitle || "Course Roadmap"),
    nodes: Array.isArray(payload.nodes) ? payload.nodes : [],
  }
}

export async function resetGroupRoadmap(groupId: string): Promise<void> {
  await apiClient.post(
    `/api/groups/${encodeURIComponent(groupId)}/roadmap/reset`
  )
}

export interface GroupRoadmapSyncResponse extends GroupRoadmapResponse {
  synced: boolean
  message?: string | null
  added_nodes_count: number
  updated_nodes_count: number
  added_nodes: Array<{
    id: string
    label: string
    difficulty?: string
    prerequisites: string[]
    status: string
    has_coding?: boolean
  }>
  updated_nodes: string[]
}

export async function syncGroupRoadmap(
  groupId: string
): Promise<GroupRoadmapSyncResponse> {
  const res = await apiClient.post<any>(
    `/api/groups/${encodeURIComponent(groupId)}/roadmap/sync`
  )
  const payload = res?.data || res || {}
  return {
    groupId: String(payload.groupId || groupId),
    courseTitle: String(payload.courseTitle || "Course Roadmap"),
    nodes: Array.isArray(payload.nodes) ? payload.nodes : [],
    synced: Boolean(payload.synced),
    message: payload.message ?? null,
    added_nodes_count: Number(payload.added_nodes_count || 0),
    updated_nodes_count: Number(payload.updated_nodes_count || 0),
    added_nodes: Array.isArray(payload.added_nodes) ? payload.added_nodes : [],
    updated_nodes: Array.isArray(payload.updated_nodes) ? payload.updated_nodes : [],
  }
}

export async function generateGroupRoadmap(
  groupId: string
): Promise<GroupRoadmapGenerateResponse> {
  const res = await apiClient.post<any>(
    `/api/groups/${encodeURIComponent(groupId)}/roadmap/generate`
  )
  const payload = res?.data || res || {}
  return {
    groupId: String(payload.groupId || groupId),
    courseTitle: String(payload.courseTitle || "Course Roadmap"),
    nodes: Array.isArray(payload.nodes) ? payload.nodes : [],
    reused: Boolean(payload.reused),
    reuseMode: String(payload.reuseMode || payload.reuse_mode || "generated"),
  }
}

export async function generateNodeTasks(
  groupId: string,
  nodeId: string,
  force: boolean = false
): Promise<NodeTasksGenerateResponse> {
  const res = await apiClient.post<any>(
    `/api/groups/${encodeURIComponent(groupId)}/nodes/${encodeURIComponent(nodeId)}/generate`,
    { force }
  )
  const payload = res?.data || res || {}
  return {
    groupId: String(payload.groupId || groupId),
    nodeId: String(payload.nodeId || nodeId),
    source: String(payload.source || "llm"),
    groundingStatus: (payload.groundingStatus || "ungrounded") as NodeGroundingStatus,
    tasks: Array.isArray(payload.tasks) ? payload.tasks : [],
  }
}

export type RoadmapStreamStage =
  | "analyzing"
  | "cow_check"
  | "generating"
  | "grounding"
  | "generating_nodes"
  | "preparing_first_node"
  | "done"
  | "error"

export interface RoadmapStreamEvent {
  stage: RoadmapStreamStage
  message?: string
  chars?: number
  current?: number
  total?: number
  completed_nodes?: number
  total_nodes?: number
  ready_target?: number
  current_node?: string
  node_label?: string
  groupId?: string
  courseTitle?: string
  nodes?: any[]
  reused?: boolean
  reuse_mode?: string
  reuseMode?: string
  ready?: boolean
  completedNodes?: number
  totalNodes?: number
  backgroundGenerating?: boolean
}

export interface RoadmapGenerationStatus {
  groupId: string
  stage: string
  completedNodes: number
  totalNodes: number
  currentNode: string
  isReady?: boolean
  isGenerating: boolean
  error?: string | null
}

export async function fetchGroupRoadmapStatus(
  groupId: string
): Promise<RoadmapGenerationStatus | null> {
  try {
    const res = await apiClient.get<any>(
      `/api/groups/${encodeURIComponent(groupId)}/roadmap/status`
    )
    const data = res?.data ?? res
    if (data && typeof data.stage === "string") {
      return data as RoadmapGenerationStatus
    }
  } catch {}
  return null
}

export type NodeTaskStreamStage = "retrieving" | "generating" | "saving" | "done" | "error"

export interface NodeTaskStreamEvent {
  stage: NodeTaskStreamStage
  message?: string
  detail?: string
  chunks?: number
  slides?: number
  chars?: number
  cached?: boolean
  source?: string
  groundingStatus?: NodeGroundingStatus
  tasks?: any[]
}

export async function generateNodeTasksStream(
  groupId: string,
  nodeId: string,
  onEvent: (event: NodeTaskStreamEvent) => void,
  signal?: AbortSignal,
  force: boolean = false
): Promise<void> {
  await apiClient.readEventStream(
    `/api/groups/${encodeURIComponent(groupId)}/nodes/${encodeURIComponent(nodeId)}/generate/stream`,
    (sse: SseEvent) => {
      const payload = (sse.json && typeof sse.json === "object" ? sse.json : null) as
        | NodeTaskStreamEvent
        | null
      if (payload && payload.stage) {
        onEvent(payload)
      }
    },
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force }),
      signal,
    }
  )
}

export async function generateGroupRoadmapStream(
  groupId: string,
  onEvent: (event: RoadmapStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  await apiClient.readEventStream(
    `/api/groups/${encodeURIComponent(groupId)}/roadmap/generate/stream`,
    (sse: SseEvent) => {
      const payload = (sse.json && typeof sse.json === "object" ? sse.json : null) as
        | RoadmapStreamEvent
        | null
      if (payload && payload.stage) {
        onEvent(payload)
      }
    },
    {
      method: "POST",
      signal,
    }
  )
}
