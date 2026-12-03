import {
  getInitialSeedForTable,
  buildDemoPresetData,
  DEMO_STUDENT_IDS,
  DEMO_ADMIN_IDS,
  DEMO_SEED_DOC_UUIDS,
} from "@/mocks/adminSeeds"
import { API_BASE_URL, apiClient } from "./apiClient"
export { syncTaskProgressToSupabase } from "./progressService"

const CURRICULUM_OVERRIDE_KEY = "offbyone_curriculum_override_v2"
const ADMIN_CACHE_PREFIX = "offbyone_admin_db_v3_"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UUID_PK_TABLES = new Set(["users", "knowledge_documents", "user_progress", "code_submissions"])
const ADMIN_ID_SET = new Set<string>(DEMO_ADMIN_IDS)

export const SUPPORTED_TABLES = [
  "users",
  "course_groups",
  "knowledge_documents",
  "document_chunks",
  "roadmap_nodes",
  "tasks",
  "user_progress",
  "code_submissions",
] as const

export type SupportedTableName = (typeof SUPPORTED_TABLES)[number]

export interface AdminAiStatusResponse {
  models: {
    embedding_model: string
    embedding_provider?: string
    embedding_dimensions?: number
    embedding_batch_size?: number
    embedding_num_gpu: number | null
    fast_llm_model: string
    fast_llm_provider?: string
    strong_llm_model: string
    strong_llm_provider?: string
    use_external_llm: boolean
    external_fallback_to_ollama: boolean
  }
  stats: {
    documents_count: number
    chunks_count: number
    unique_content_hashes: number
    dedup_saved_chunks: number
  }
  checkedAt: string
}

export interface AdminKnowledgeStatus {
  id: string
  status: string
  chunks_count: number
  page_count: number
  stage: "queued" | "extracting" | "embedding" | "saving" | "done" | "error"
  processed_chunks: number
  total_chunks: number
  error_message: string | null
}

function isValidUuid(val: unknown): val is string {
  return typeof val === "string" && UUID_REGEX.test(val)
}

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  const s4 = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1)
  return `${s4()}${s4()}-${s4()}-4${s4().substring(0, 3)}-8${s4().substring(0, 3)}-${s4()}${s4()}${s4()}`
}

function filterNonAdminProgressRows(rows: any[]): any[] {
  return rows.filter(
    (r) => !ADMIN_ID_SET.has(r.user_id) && !String(r.id).includes("admin")
  )
}

function getCachedTableData(tableName: string): any[] {
  if (typeof window === "undefined") return getInitialSeedForTable(tableName)
  try {
    const raw = window.localStorage.getItem(ADMIN_CACHE_PREFIX + tableName)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {}
  const seed = getInitialSeedForTable(tableName)
  setCachedTableData(tableName, seed)
  return seed
}

function setCachedTableData(tableName: string, rows: any[]): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(ADMIN_CACHE_PREFIX + tableName, JSON.stringify(rows))
  } catch {}
}

export async function seedOopSyllabusToSupabase(): Promise<{ success: boolean; error?: string }> {
  try {
    const docs = getInitialSeedForTable("knowledge_documents").map((doc: any) => ({
      id: doc.id === "doc-oop-syllabus" ? DEMO_SEED_DOC_UUIDS.oop : DEMO_SEED_DOC_UUIDS.dsa,
      name: doc.file_name || doc.name || doc.title,
      file_url:
        doc.file_url ||
        `https://storage.offbyone.ai/syllabi/${doc.file_name || "syllabus.pdf"}`,
      file_size: doc.file_size || "1.8 MB",
      status: doc.status || "indexed",
      chunks_count: doc.chunks_count || 34,
    }))
    for (const doc of docs) {
      await apiClient.post("/api/admin/tables/knowledge_documents", doc).catch(() => {})
    }

    const oopNodes = getInitialSeedForTable("roadmap_nodes")
      .filter((n: any) => n.document_id === "doc-oop-syllabus")
      .map((n: any) => ({ ...n, document_id: DEMO_SEED_DOC_UUIDS.oop }))
    for (const node of oopNodes) {
      await apiClient.post("/api/admin/tables/roadmap_nodes", node).catch(() => {})
    }

    const oopTasks = getInitialSeedForTable("tasks")
      .filter((t: any) => t.document_id === "doc-oop-syllabus")
      .map(({ document_id: _docId, ...cleanTask }: any) => cleanTask)
    for (const task of oopTasks) {
      await apiClient.post("/api/admin/tables/tasks", task).catch(() => {})
    }

    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message }
  }
}

export async function fetchAdminAiStatus(): Promise<AdminAiStatusResponse> {
  const res = await apiClient.get<any>("/api/admin/ai-status")
  return (res?.data || res) as AdminAiStatusResponse
}

export async function uploadAdminCorePdf(
  file: File,
  options: { role: "lecture" | "syllabus"; courseTag?: string }
): Promise<any> {
  const formData = new FormData()
  formData.append("file", file)
  formData.append("role", options.role)
  if (options.courseTag && options.courseTag.trim()) {
    formData.append("course_tag", options.courseTag.trim())
  }
  const res = await apiClient.upload<any>("/api/admin/knowledge/upload", formData)
  return res?.document || res?.data?.document || res
}

export async function fetchAdminKnowledgeStatus(docId: string): Promise<AdminKnowledgeStatus> {
  const res = await apiClient.get<any>(
    `/api/admin/knowledge/status/${encodeURIComponent(docId)}`
  )
  return (res?.data || res) as AdminKnowledgeStatus
}

export async function deleteAdminCoreKnowledge(docId: string): Promise<{ deleted: boolean; chunksDeleted?: boolean }> {
  const res = await apiClient.delete<any>(
    `/api/admin/knowledge/${encodeURIComponent(docId)}`
  )
  const currentRows = getCachedTableData("knowledge_documents")
  setCachedTableData("knowledge_documents", currentRows.filter((r) => r.id !== docId))
  return (res?.data || res || { deleted: true }) as { deleted: boolean; chunksDeleted?: boolean }
}

export async function fetchTableData(
  tableName: string
): Promise<{ data: any[]; source: "supabase" | "cache" }> {
  if (!SUPPORTED_TABLES.includes(tableName as SupportedTableName)) {
    throw new Error(`Unsupported table: ${tableName}`)
  }

  try {
    const endpoint = `/api/admin/tables/${encodeURIComponent(tableName)}`
    const payload = await apiClient.get<any>(endpoint, { unwrapEnvelope: false })
    const rows = payload?.data
    if (Array.isArray(rows)) {
      let uniqueRows = Array.from(new Map(rows.map((item: any) => [item.id, item])).values())
      if (tableName === "user_progress") {
        uniqueRows = filterNonAdminProgressRows(uniqueRows)
      }
      setCachedTableData(tableName, uniqueRows)
      return { data: uniqueRows, source: "supabase" }
    }
  } catch (err: any) {
    if (err?.status === 401 || err?.status === 403) {
      throw err
    }
  }

  const cached = getCachedTableData(tableName)
  let uniqueCached = Array.from(new Map(cached.map((item: any) => [item.id, item])).values())
  if (tableName === "user_progress") {
    uniqueCached = filterNonAdminProgressRows(uniqueCached)
  }
  return { data: uniqueCached, source: "cache" }
}

export async function inspectRawSupabaseData() {
  try {
    const json = await apiClient.get<any>("/api/admin/inspect", { unwrapEnvelope: false })
    return {
      connected: Boolean(json?.connected),
      endpoint: json?.endpoint || API_BASE_URL,
      error: json?.error || null,
      tables: json?.tables || {},
      counts: json?.counts || {},
      audit: json?.audit || { orphanNodes: [], orphanTasks: [], incompleteNodes: [] },
      exportedAt: json?.exportedAt || new Date().toISOString(),
    }
  } catch (err: any) {
    return {
      connected: false,
      endpoint: API_BASE_URL,
      error: err?.message || "Cannot connect to FastAPI backend.",
      tables: {},
      counts: {},
      audit: { orphanNodes: [], orphanTasks: [], incompleteNodes: [] },
      exportedAt: new Date().toISOString(),
    }
  }
}

export async function saveRecord(tableName: string, record: Record<string, any>) {
  if (!SUPPORTED_TABLES.includes(tableName as SupportedTableName)) {
    throw new Error(`Unsupported table: ${tableName}`)
  }

  const isUpdate = Boolean(record.id)
  const targetId =
    record.id && (!UUID_PK_TABLES.has(tableName) || isValidUuid(record.id))
      ? record.id
      : UUID_PK_TABLES.has(tableName)
      ? generateUuid()
      : `rec-${Date.now()}`

  const finalRecord: Record<string, any> = { ...record, id: targetId }
  if (tableName === "tasks") {
    delete finalRecord.document_id
  }
  if (tableName === "user_progress" && typeof finalRecord.hints_remaining === "number") {
    finalRecord.hints_remaining = { default: finalRecord.hints_remaining }
  }

  await apiClient.post(`/api/admin/tables/${encodeURIComponent(tableName)}`, finalRecord)

  const currentRows = getCachedTableData(tableName)
  let updatedRows: any[]
  if (isUpdate) {
    updatedRows = currentRows.map((r) => (r.id === targetId ? { ...r, ...finalRecord } : r))
    if (!updatedRows.some((r) => r.id === targetId)) {
      updatedRows.push(finalRecord)
    }
  } else {
    updatedRows = [finalRecord, ...currentRows]
  }
  setCachedTableData(tableName, updatedRows)

  if (tableName === "roadmap_nodes" || tableName === "tasks") {
    syncCurriculumOverride(tableName, finalRecord)
  }

  return { success: true, record: finalRecord, syncedSupabase: true }
}

export async function deleteRecord(tableName: string, id: string) {
  if (!SUPPORTED_TABLES.includes(tableName as SupportedTableName)) {
    throw new Error(`Unsupported table: ${tableName}`)
  }

  await apiClient.delete(
    `/api/admin/tables/${encodeURIComponent(tableName)}/${encodeURIComponent(id)}`
  )

  const currentRows = getCachedTableData(tableName)
  setCachedTableData(tableName, currentRows.filter((r) => r.id !== id))

  return { success: true }
}

export async function updateUserRole(userId: string, newRole: string) {
  return saveRecord("users", { id: userId, role: newRole })
}

export async function updateUserHints(userId: string, newHintsCount: number) {
  const currentProg = getCachedTableData("user_progress").find((p) => p.user_id === userId)
  return saveRecord("user_progress", {
    id: currentProg?.id || `prog-${userId}`,
    user_id: userId,
    hints_remaining: Number(newHintsCount),
    updated_at: new Date().toISOString(),
  })
}

export async function toggleUserNodeStatus(
  userId: string,
  nodeId: string,
  currentStatus: string
) {
  const progs = getCachedTableData("user_progress")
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

  const completedMap: Record<string, boolean> = { ...(prog.completed_tasks || {}) }
  const nodeTaskIds = getCachedTableData("tasks")
    .filter((t) => String(t.node_id) === String(nodeId))
    .sort((a, b) => Number(a.sequence_order || 0) - Number(b.sequence_order || 0))
    .map((t) => String(t.id))
  const tasks = nodeTaskIds.length > 0 ? nodeTaskIds : [`${nodeId}-task-1`, `${nodeId}-task-2`]

  if (currentStatus === "completed") {
    tasks.forEach((t) => delete completedMap[t])
  } else if (currentStatus === "current") {
    tasks.forEach((t) => {
      completedMap[t] = true
    })
  } else {
    if (tasks[0]) completedMap[tasks[0]] = true
    tasks.slice(1).forEach((t) => delete completedMap[t])
  }

  const updatedProg = {
    ...prog,
    completed_tasks: completedMap,
    updated_at: new Date().toISOString(),
  }

  await saveRecord("user_progress", updatedProg)

  if (typeof window !== "undefined") {
    try {
      const storageKey = `algopath_progress_v2_${userId}`
      const raw = window.localStorage.getItem(storageKey)
      const cur = raw ? JSON.parse(raw) : {}
      cur.completedTasks = completedMap
      window.localStorage.setItem(storageKey, JSON.stringify(cur))
    } catch {}
  }

  return { success: true, updatedProg }
}

export async function recordUploadedDocument(docMeta: any, currentUser: any) {
  const docId = docMeta.id || `doc-custom-${Date.now()}`
  const userId = currentUser?.id || "user-demo-student-01"
  const email = currentUser?.email || "student@offbyone.demo"

  const docRecord = {
    id: docId,
    course_code: docMeta.code || docId.substring(0, 8).toUpperCase(),
    title: docMeta.title || docMeta.name || "Custom Syllabus",
    file_name: docMeta.name || "syllabus.pdf",
    file_size: docMeta.size || "2.0 MB",
    user_id: userId,
    uploaded_by: email,
    linked_nodes_count: Array.isArray(docMeta.nodes) ? docMeta.nodes.length : 10,
    content: {
      totalPages: docMeta.chunks || 30,
      primaryTopic: docMeta.title || docMeta.name,
      status: "indexed",
    },
    created_at: new Date().toISOString(),
  }

  await saveRecord("knowledge_documents", docRecord)

  if (Array.isArray(docMeta.nodes)) {
    for (let idx = 0; idx < docMeta.nodes.length; idx++) {
      const node = docMeta.nodes[idx]
      await saveRecord("roadmap_nodes", {
        id: `${docId}-${node.id}`,
        document_id: docId,
        short_code: node.shortCode || `0${idx + 1}`,
        label: node.label,
        description: node.description || "",
        complexity: node.complexity || "O(1)",
        sequence_order: idx + 1,
        prerequisites: node.prerequisites || [],
        socratic_profile: node.socraticProfile || { conceptArchetype: node.label },
        created_at: new Date().toISOString(),
      })
    }
  }

  return docRecord
}

export async function resetDemoStudentProgress() {
  await applyDemoPreset("empty")
  return { success: true, message: "Student progress has been completely reset to 0%!" }
}

function syncCurriculumOverride(type: string, record: Record<string, any>): void {
  if (typeof window === "undefined") return
  try {
    const raw = window.localStorage.getItem(CURRICULUM_OVERRIDE_KEY)
    const current = raw ? JSON.parse(raw) : { nodes: {}, tasks: {} }
    if (type === "roadmap_nodes") {
      current.nodes[record.id] = record
    } else if (type === "tasks") {
      current.tasks[record.id] = record
    }
    window.localStorage.setItem(CURRICULUM_OVERRIDE_KEY, JSON.stringify(current))
  } catch {}
}

export function getCurriculumOverrides(): { nodes?: Record<string, any>; tasks?: Record<string, any> } | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(CURRICULUM_OVERRIDE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export async function saveCurriculumNodeAndTasks(
  nodeId: string,
  nodeData: Record<string, any>,
  tasksList: Record<string, any>[]
) {
  const cleanNodeRecord: Record<string, any> = {
    id: nodeId,
    document_id: nodeData.document_id || nodeData.documentId || DEMO_SEED_DOC_UUIDS.dsa,
    label: nodeData.label || "Untitled Node",
    short_code: nodeData.short_code || nodeData.shortCode || "01",
    target_complexity: nodeData.target_complexity || nodeData.complexity || "O(1)",
    description: nodeData.description || "",
    prerequisites: Array.isArray(nodeData.prerequisites) ? nodeData.prerequisites : [],
    socratic_profile: {
      primarySlideReference: nodeData.primarySlideReference || nodeData.slideReference || "Slide 01",
      ...(nodeData.socratic_profile || nodeData.socraticProfile || {}),
    },
  }
  if (nodeData.sequence_order !== undefined) {
    cleanNodeRecord.sequence_order = nodeData.sequence_order
  }

  await saveRecord("roadmap_nodes", cleanNodeRecord)
  syncCurriculumOverride("roadmap_nodes", cleanNodeRecord)

  for (let idx = 0; idx < tasksList.length; idx++) {
    const t = tasksList[idx]
    const taskType = t.task_type || t.type || (idx === 0 ? "theory" : idx === 1 ? "quiz" : "coding")
    const cleanTaskRecord = {
      id: t.id || `${nodeId}-task-${idx + 1}`,
      node_id: nodeId,
      task_type: taskType,
      title: t.title || `Task ${idx + 1}`,
      description: t.description || "",
      sequence_order: t.sequence_order !== undefined ? t.sequence_order : idx + 1,
      content: t.content || {},
    }
    await saveRecord("tasks", cleanTaskRecord)
    syncCurriculumOverride("tasks", cleanTaskRecord)
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("algopath:curriculum-updated"))
    window.dispatchEvent(new Event("storage"))
  }

  return { success: true }
}

export async function applyDemoPreset(presetId: string) {
  const {
    completedTasks,
    quizAnswers,
    codeDrafts,
    hintsRemainingNumber,
    hintsRemainingMap,
    roadmapFlowState,
    fileName,
    fileSize,
    message,
  } = buildDemoPresetData(presetId)

  if (typeof window !== "undefined") {
    try {
      DEMO_ADMIN_IDS.forEach((adminId: string) => {
        window.localStorage.removeItem(`algopath_progress_v2_${adminId}`)
        window.sessionStorage.removeItem(`algopath_progress_v2_${adminId}`)
        window.localStorage.removeItem(`algopath_guest_progress_v2_${adminId}`)
        window.sessionStorage.removeItem(`algopath_guest_progress_v2_${adminId}`)
      })

      DEMO_STUDENT_IDS.forEach((uid: string) => {
        const payload = {
          userId: uid,
          accountType: "registered",
          roadmapFlowState,
          fileName,
          fileSize,
          completedTasks,
          quizAnswers,
          codeDrafts,
          hintsRemaining: hintsRemainingMap,
          updatedAt: new Date().toISOString(),
        }
        window.localStorage.setItem(`algopath_progress_v2_${uid}`, JSON.stringify(payload))
        window.sessionStorage.setItem(`algopath_guest_progress_v2_${uid}`, JSON.stringify(payload))
      })

      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i)
        if (k && (k.startsWith("algopath_progress_") || k.startsWith("algopath_guest_progress_"))) {
          if (k.includes("admin") || DEMO_ADMIN_IDS.some((id: string) => k.includes(id))) {
            window.localStorage.removeItem(k)
            continue
          }
          try {
            const existing = JSON.parse(window.localStorage.getItem(k) || "{}")
            window.localStorage.setItem(
              k,
              JSON.stringify({
                ...existing,
                roadmapFlowState,
                fileName,
                completedTasks,
                quizAnswers,
                codeDrafts,
                hintsRemaining: hintsRemainingMap,
                updatedAt: new Date().toISOString(),
              })
            )
          } catch {}
        }
      }

      window.dispatchEvent(new CustomEvent("algopath:progress-updated"))
      window.dispatchEvent(new Event("storage"))

      if (typeof BroadcastChannel !== "undefined") {
        const bc = new BroadcastChannel("algopath_progress_sync")
        DEMO_STUDENT_IDS.forEach((uid: string) => {
          bc.postMessage({
            type: "PROGRESS_PRESET_APPLIED",
            userId: uid,
            presetId,
            updatedAt: new Date().toISOString(),
          })
        })
        bc.close()
      }
    } catch (e) {
      console.warn("[AdminService] Local storage sync error:", e)
    }
  }

  const currentRows = filterNonAdminProgressRows(getCachedTableData("user_progress"))

  for (const uid of DEMO_STUDENT_IDS) {
    const hintsObj = { default: hintsRemainingNumber }
    const existingRow = currentRows.find((r) => String(r.user_id) === String(uid))
    const updatedProgressRecord = {
      id: existingRow?.id && isValidUuid(existingRow.id) ? existingRow.id : generateUuid(),
      user_id: uid,
      completed_tasks: completedTasks,
      quiz_answers: quizAnswers,
      code_drafts: codeDrafts,
      hints_remaining: hintsObj,
      updated_at: new Date().toISOString(),
    }

    const existingIdx = currentRows.findIndex((r) => String(r.user_id) === String(uid))
    if (existingIdx >= 0) {
      currentRows[existingIdx] = { ...currentRows[existingIdx], ...updatedProgressRecord }
    } else {
      currentRows.push(updatedProgressRecord)
    }

    if (isValidUuid(uid)) {
      await apiClient
        .put(`/api/progress/${encodeURIComponent(uid)}`, {
          completedTasks,
          quizAnswers,
          codeDrafts,
          hintsRemaining: hintsObj,
        })
        .catch(() => {})
    }
  }

  setCachedTableData("user_progress", currentRows)
  await apiClient.delete("/api/admin/progress/cleanup-admin").catch(() => {})

  return { success: true, message }
}

export async function restoreDefaultCS101Seed() {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(CURRICULUM_OVERRIDE_KEY)
      window.localStorage.removeItem(ADMIN_CACHE_PREFIX + "roadmap_nodes")
      window.localStorage.removeItem(ADMIN_CACHE_PREFIX + "tasks")
    } catch {}
  }

  setCachedTableData("roadmap_nodes", getInitialSeedForTable("roadmap_nodes"))
  setCachedTableData("tasks", getInitialSeedForTable("tasks"))

  return {
    success: true,
    message: "Restored pristine CS101 curriculum seeds (10 nodes & 30 tasks) successfully!",
  }
}

export function detectDagCycle(
  allNodes: any[],
  targetNodeId: string,
  proposedPrerequisites: string[]
): { hasCycle: boolean; cyclePath: string[] | null; cycleString: string | null } {
  const adj = new Map<string, string[]>()
  for (const n of allNodes) {
    if (!n || !n.id) continue
    const prereqs =
      n.id === targetNodeId
        ? proposedPrerequisites
        : Array.isArray(n.prerequisites)
        ? n.prerequisites
        : []
    adj.set(n.id, prereqs)
  }

  if (!adj.has(targetNodeId)) {
    adj.set(targetNodeId, proposedPrerequisites)
  }

  const state = new Map<string, number>()
  let cycle: string[] | null = null

  function dfs(u: string, path: string[]): boolean {
    state.set(u, 1)
    path.push(u)

    const neighbors = adj.get(u) || []
    for (const v of neighbors) {
      if (!adj.has(v)) continue
      const vState = state.get(v) || 0
      if (vState === 1) {
        const cycleStartIndex = path.indexOf(v)
        cycle = path.slice(cycleStartIndex).concat(v)
        return true
      }
      if (vState === 0 && dfs(v, path)) return true
    }

    path.pop()
    state.set(u, 2)
    return false
  }

  if (dfs(targetNodeId, [])) {
    return { hasCycle: true, cyclePath: cycle, cycleString: (cycle || []).join(" -> ") }
  }

  for (const [nodeId] of adj) {
    if ((state.get(nodeId) || 0) === 0 && dfs(nodeId, [])) {
      return { hasCycle: true, cyclePath: cycle, cycleString: (cycle || []).join(" -> ") }
    }
  }

  return { hasCycle: false, cyclePath: null, cycleString: null }
}
