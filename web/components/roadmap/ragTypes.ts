import { MOCK_OOP_ROADMAP_NODES, MOCK_ROADMAP_NODES } from "@/mocks/roadmapData"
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

export function resolveNodeDifficulty(
  node: any
): Exclude<DifficultyFilter, "all"> | null {
  if (!node || typeof node !== "object") return null
  const candidates = [
    node.difficulty,
    node.level,
    node.socratic_profile?.difficulty,
    node.target_complexity,
    node.complexity,
  ]
  for (const raw of candidates) {
    const normalized = normalizeNodeDifficulty(raw)
    if (normalized) return normalized
  }
  return null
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

export function estimateIngestionEta(totalBytes: number, fileCount: number): string {
  const mb = Math.max(0, totalBytes) / (1024 * 1024)
  if (mb > 35 || fileCount > 10) return "~4–6 minutes"
  if (mb >= 15 || fileCount >= 6) return "~2–4 minutes"
  if (mb >= 5 || fileCount >= 3) return "~1–2 minutes"
  return "~30–60 seconds"
}

export function estimateRoadmapEta(docCount: number): string {
  if (docCount > 8) return "~2–3 minutes"
  if (docCount >= 4) return "~1–2 minutes"
  return "~45–90 seconds"
}

export function getIngestionEtaSummary(files: RagFile[]): {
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
    etaLabel: estimateIngestionEta(totalBytes, active.length),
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

export function buildTemplateRoadmapForCourse(courseName: string, fileNames: string[]): CourseRoadmapData {
  const haystack = `${courseName} ${fileNames.join(" ")}`.toLowerCase()
  const isOop = haystack.includes("oop") || haystack.includes("cs102") || haystack.includes("object")
  return {
    courseTitle: isOop
      ? "CS102 - Object-Oriented Programming (HCMUS)"
      : courseName || "CS101 - Data Structures & Algorithms (HCMUS)",
    nodes: isOop ? MOCK_OOP_ROADMAP_NODES : MOCK_ROADMAP_NODES,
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

export function createSampleCourseGroups(): CourseGroup[] {
  const now = new Date().toISOString()
  const ts = Date.now()
  return [
    {
      id: `course-cs101-dsa-${ts}`,
      name: "CS101 - DSA",
      createdAt: now,
      roadmap: {
        courseTitle: "CS101 - Data Structures & Algorithms (HCMUS)",
        nodes: MOCK_ROADMAP_NODES,
      },
      files: [
        {
          id: `file-dsa-syl-${ts}`,
          name: "CS101_DSA_Syllabus.pdf",
          sizeLabel: "2.4 MB",
          pages: 18,
          chunks: 48,
          role: "syllabus",
          pinnedNodeIds: [],
          status: "indexed",
        },
        {
          id: `file-dsa-lec1-${ts + 1}`,
          name: "01_Arrays_Memory_Layout.pdf",
          sizeLabel: "1.6 MB",
          pages: 24,
          chunks: 34,
          role: "lecture",
          pinnedNodeIds: ["arrays-strings"],
          status: "indexed",
        },
        {
          id: `file-dsa-lec2-${ts + 2}`,
          name: "02_Linked_Lists_Pointers.pdf",
          sizeLabel: "1.2 MB",
          pages: 19,
          chunks: 26,
          role: "lecture",
          pinnedNodeIds: ["linked-list"],
          status: "cached",
        },
      ],
    },
    {
      id: `course-cs102-oop-${ts + 3}`,
      name: "CS102 - OOP",
      createdAt: now,
      roadmap: {
        courseTitle: "CS102 - Object-Oriented Programming (HCMUS)",
        nodes: MOCK_OOP_ROADMAP_NODES,
      },
      files: [
        {
          id: `file-oop-syl-${ts + 3}`,
          name: "CS102_OOP_Syllabus.pdf",
          sizeLabel: "1.8 MB",
          pages: 14,
          chunks: 34,
          role: "syllabus",
          pinnedNodeIds: [],
          status: "indexed",
        },
      ],
    },
  ]
}
