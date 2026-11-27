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

export function formatPdfBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "1.8 MB"
  const mb = bytes / (1024 * 1024)
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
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
