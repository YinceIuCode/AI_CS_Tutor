const GROUP_PREFIX_PATTERN = /^([0-9a-f]{8})_(.+)$/i

export type WorkspaceTabSlug = "theory" | "quiz" | "coding"

export interface TaskLike {
  id?: string
  type?: string
  task_type?: string
}

function inferTabSlug(taskOrType: TaskLike | string | null | undefined): WorkspaceTabSlug {
  if (taskOrType && typeof taskOrType === "object") {
    const rawType = String(taskOrType.type ?? taskOrType.task_type ?? "")
      .trim()
      .toLowerCase()
    if (rawType === "theory" || rawType === "quiz" || rawType === "coding") {
      return rawType
    }
    if (taskOrType.id) {
      return inferTabSlug(taskOrType.id)
    }
    return "theory"
  }

  const lower = String(taskOrType ?? "")
    .trim()
    .toLowerCase()
  if (lower === "theory" || lower === "quiz" || lower === "coding") {
    return lower
  }
  if (/-task-2$/i.test(lower) || lower.includes("quiz")) {
    return "quiz"
  }
  if (/-task-3$/i.test(lower) || lower.includes("coding") || lower.includes("code")) {
    return "coding"
  }
  return "theory"
}

export function buildWorkspaceUrl(
  nodeId: string,
  taskOrType: TaskLike | string = "theory",
  extraQuery?: string | Record<string, string | undefined>
): string {
  const cleanNodeId = String(nodeId || "").trim()
  const match = cleanNodeId.match(GROUP_PREFIX_PATTERN)
  const groupPrefix = match ? match[1] : null
  const slug = match ? match[2] : cleanNodeId
  const tab = inferTabSlug(taskOrType)

  const params = new URLSearchParams()
  if (groupPrefix) {
    params.set("g", groupPrefix)
  }

  if (typeof extraQuery === "string" && extraQuery.trim()) {
    const raw = extraQuery.trim().replace(/^\?/, "")
    const parsed = new URLSearchParams(raw)
    parsed.forEach((value, key) => {
      if (key !== "g" || !groupPrefix) {
        params.set(key, value)
      }
    })
  } else if (extraQuery && typeof extraQuery === "object") {
    Object.entries(extraQuery).forEach(([key, value]) => {
      if (typeof value === "string" && value.length > 0 && (key !== "g" || !groupPrefix)) {
        params.set(key, value)
      }
    })
  }

  const qs = params.toString()
  return `/workspace/${encodeURIComponent(slug)}/${tab}${qs ? `?${qs}` : ""}`
}

export function resolveDbNodeId(
  nodeSlugParam: string,
  groupPrefix?: string | null
): string {
  const cleanSlug = String(nodeSlugParam || "").trim()
  const cleanPrefix = String(groupPrefix || "").trim()
  if (!cleanPrefix || !cleanSlug) return cleanSlug
  if (cleanSlug.toLowerCase().startsWith(`${cleanPrefix.toLowerCase()}_`)) {
    return cleanSlug
  }
  return `${cleanPrefix}_${cleanSlug}`
}

export function resolveTaskBySegment<
  T extends { id: string; type?: string; task_type?: string },
>(tasks: T[], taskSegment: string): T | undefined {
  if (!Array.isArray(tasks) || tasks.length === 0) return undefined
  const cleanSeg = String(taskSegment || "").trim()
  if (!cleanSeg) return tasks[0]

  const exactMatch = tasks.find((t) => t.id === cleanSeg)
  if (exactMatch) return exactMatch

  const lowerSeg = cleanSeg.toLowerCase()
  const typeMatch = tasks.find(
    (t) => String(t.type ?? t.task_type ?? "").toLowerCase() === lowerSeg
  )
  if (typeMatch) return typeMatch

  return tasks[0]
}
