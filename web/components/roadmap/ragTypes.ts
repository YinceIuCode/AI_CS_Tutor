import {
  MAX_COURSE_GROUPS,
  type CourseGroup,
  type CourseRoadmapData,
  type NodeGroundingStatus,
  type RagFile,
  type RagFileRole,
  type RagFileStatus,
  type StagedPdfFile,
} from "@/services"

export {
  MAX_COURSE_GROUPS,
  type CourseGroup,
  type CourseRoadmapData,
  type NodeGroundingStatus,
  type RagFile,
  type RagFileRole,
  type RagFileStatus,
  type StagedPdfFile,
}

export type DifficultyFilter = "all" | "beginner" | "intermediate" | "advanced"

export function normalizeNodeDifficulty(
  raw: unknown
): Exclude<DifficultyFilter, "all"> | null {
  const val = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim()
  if (!val) return null
  if (
    val.includes("co ban") ||
    val.includes("nen tang") ||
    val.includes("beginner") ||
    val.includes("easy") ||
    val.includes("basic") ||
    val.includes("foundation") ||
    val === "core"
  ) {
    return "beginner"
  }
  if (
    val.includes("trung binh") ||
    val.includes("intermediate") ||
    val.includes("medium")
  ) {
    return "intermediate"
  }
  if (
    val.includes("nang cao") ||
    val.includes("advanced") ||
    val.includes("hard")
  ) {
    return "advanced"
  }
  return null
}

export function formatNodeDifficultyBadge(raw: unknown): string {
  const normalized = normalizeNodeDifficulty(raw)
  if (normalized === "beginner") return "Beginner"
  if (normalized === "intermediate") return "Intermediate"
  if (normalized === "advanced") return "Advanced"
  return String(raw || "").trim()
}

export type NormalizedDifficulty = "beginner" | "intermediate" | "advanced"

export function formatNormalizedDifficulty(level: NormalizedDifficulty): string {
  if (level === "advanced") return "Advanced"
  if (level === "intermediate") return "Intermediate"
  return "Beginner"
}

export function getNormalizedDifficulty(node: any): NormalizedDifficulty {
  if (!node || typeof node !== "object") return "beginner"
  const candidates = [
    node.difficulty,
    node.level,
    node.socratic_profile?.difficulty,
    node.socraticProfile?.difficulty,
    node.target_complexity,
    node.complexity,
  ]
  for (const raw of candidates) {
    const normalized = normalizeNodeDifficulty(raw)
    if (normalized) return normalized
  }
  return "beginner"
}

export function resolveNodeDifficulty(node: any): NormalizedDifficulty {
  return getNormalizedDifficulty(node)
}

export function formatPdfBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "1.8 MB"
  const mb = bytes / (1024 * 1024)
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function parseSizeLabelToBytes(sizeLabel?: string): number {
  if (!sizeLabel) return 0
  const match = String(sizeLabel).trim().match(/^([\d.]+)\s*(B|KB|MB|GB)$/i)
  if (!match) return 0
  const value = Number(match[1])
  if (!Number.isFinite(value) || value <= 0) return 0
  const unit = match[2].toUpperCase()
  if (unit === "GB") return value * 1024 * 1024 * 1024
  if (unit === "MB") return value * 1024 * 1024
  if (unit === "KB") return value * 1024
  return value
}

export function computeFileIngestionProgress(file: RagFile): number {
  if (file.status === "indexed" || file.status === "cached" || file.status === "error") {
    return 1
  }
  if (file.stage === "queued") {
    return 0.05
  }
  if (file.stage === "saving") {
    return 0.96
  }
  if (file.status === "indexing") {
    const total = Number(file.totalChunks || 0)
    const processed = Number(file.processedChunks || 0)
    if (total > 0) {
      const chunkRatio = Math.min(1, Math.max(0, processed / total))
      return 0.05 + 0.95 * chunkRatio
    }
    return 0.08
  }
  if (file.stage === "extracting") {
    return 0.08
  }
  return 0.03
}

export function computeOverallIngestionPercent(
  files: RagFile[],
  totalBatchFiles?: number
): number {
  const totalFiles = Math.max(files.length, totalBatchFiles || 0, 1)
  const completedCount = files.filter(
    (f) => f.status === "indexed" || f.status === "cached" || f.status === "error"
  ).length
  if (files.length >= totalFiles && completedCount >= totalFiles) {
    return 100
  }
  let sum = 0
  for (const f of files) {
    sum += computeFileIngestionProgress(f)
  }
  const pendingUploads = Math.max(0, totalFiles - files.length)
  sum += pendingUploads * 0.02
  return Math.min(99, Math.max(1, Math.round((sum / totalFiles) * 100)))
}

export function estimateIngestionEta(
  _totalBytes: number,
  fileCount: number,
  _elapsedSec?: number,
  _completedCount?: number
): string {
  const remaining = Math.max(1, fileCount)
  if (remaining <= 1) return "~15–30 seconds"
  if (remaining <= 3) return "~30–60 seconds"
  if (remaining <= 6) return "~1–2 minutes"
  return "~2–3 minutes"
}

export function estimateRoadmapEta(docCount: number): string {
  if (docCount > 8) return "~2–3 minutes"
  if (docCount >= 4) return "~1–2 minutes"
  return "~45–90 seconds"
}

export function getIngestionEtaSummary(
  files: RagFile[],
  options?: { elapsedSec?: number; completedCount?: number }
): {
  activeCount: number
  isCacheHit: boolean
  etaLabel: string
} | null {
  const active = files.filter((f) => f.status === "indexing" || f.status === "reading")
  if (active.length === 0) return null

  const totalBytes = active.reduce((sum, f) => sum + parseSizeLabelToBytes(f.sizeLabel), 0)
  const hasCachedSibling = files.some((f) => f.status === "cached")
  const allNearDoneOrSaving = active.every((f) => {
    if (f.stage === "saving") return true
    const total = Number(f.totalChunks || 0)
    const processed = Number(f.processedChunks || 0)
    return total > 0 && processed / total >= 0.85
  })
  const isCacheHit = hasCachedSibling && allNearDoneOrSaving

  return {
    activeCount: active.length,
    isCacheHit,
    etaLabel: estimateIngestionEta(
      totalBytes,
      active.length,
      options?.elapsedSec,
      options?.completedCount
    ),
  }
}

export function inferRoleFromFileName(name: string): RagFileRole {
  const lower = name.toLowerCase()
  if (
    lower.includes("syllabus") ||
    lower.includes("decuong") ||
    lower.includes("de_cuong") ||
    lower.includes("de-cuong")
  ) {
    return "syllabus"
  }
  return "lecture"
}

export function cleanCourseNameFromFileName(name: string): string {
  return name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim() || "Untitled Course"
}

export function estimatePdfMetrics(bytes: number): { pages: number; chunks: number } {
  const mb = Math.max(0.2, bytes / (1024 * 1024))
  const pages = Math.max(6, Math.min(120, Math.round(mb * 12)))
  const chunks = Math.max(12, Math.round(pages * 2.4))
  return { pages, chunks }
}

export function buildTemplateRoadmapForCourse(courseName: string, _fileNames: string[]): CourseRoadmapData {
  return {
    courseTitle: courseName || "Course Roadmap",
    nodes: [],
  }
}

export function matchLectureFileToNode(file: RagFile, node: any): boolean {
  if (file.role !== "lecture") return false
  if (file.pinnedNodeIds.length > 0) {
    return file.pinnedNodeIds.includes(node.id)
  }
  const haystack = file.name.toLowerCase()
  const tokens = `${node.id} ${node.label || ""}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4)
  return tokens.some((token) => haystack.includes(token))
}
