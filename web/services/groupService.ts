import { apiClient, type SseEvent } from "./apiClient"

export type RagFileStatus = "reading" | "indexing" | "indexed" | "cached"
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

export const MAX_COURSE_GROUPS = 5

export async function listGroups(): Promise<CourseGroup[]> {
  return apiClient.get<CourseGroup[]>("/api/groups")
}

export async function createGroup(name: string): Promise<CourseGroup> {
  return apiClient.post<CourseGroup>("/api/groups", { name })
}

export async function deleteGroup(groupId: string): Promise<void> {
  await apiClient.delete(`/api/groups/${encodeURIComponent(groupId)}`)
}

export async function uploadGroupPdf(
  groupId: string,
  file: File,
  options: { role: RagFileRole; pinnedNodeIds?: string[] }
): Promise<RagFile> {
  const formData = new FormData()
  formData.append("file", file)
  formData.append("role", options.role)
  if (options.pinnedNodeIds && options.pinnedNodeIds.length > 0) {
    formData.append("pinned_node_ids", JSON.stringify(options.pinnedNodeIds))
  }
  return apiClient.upload<RagFile>(
    `/api/groups/${encodeURIComponent(groupId)}/documents`,
    formData
  )
}

export async function pinFileToNodes(
  groupId: string,
  fileId: string,
  pinnedNodeIds: string[]
): Promise<RagFile> {
  return apiClient.patch<RagFile>(
    `/api/groups/${encodeURIComponent(groupId)}/documents/${encodeURIComponent(fileId)}`,
    { pinnedNodeIds }
  )
}

export async function generateGroupRoadmapStream(
  groupId: string,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  await apiClient.readEventStream(
    `/api/groups/${encodeURIComponent(groupId)}/roadmap/generate`,
    onEvent,
    {
      method: "POST",
      signal,
    }
  )
}
