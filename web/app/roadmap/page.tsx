"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams, usePathname } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  CloudUpload,
  Database,
  FileText,
  HelpCircle,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Terminal,
  X,
  Zap,
} from "lucide-react"
import RoadmapCanvas from "@/components/roadmap/RoadmapCanvas"
import { NodeInspectorPanel } from "@/components/roadmap/NodeInspectorPanel"
import { CourseGroupSwitcher } from "@/components/roadmap/CourseGroupSwitcher"
import { FileProgressBar } from "@/components/roadmap/RagGroupsSidebar"
import { RagSourcesModal } from "@/components/roadmap/RagSourcesModal"
import {
  MAX_COURSE_GROUPS,
  buildTemplateRoadmapForCourse,
  cleanCourseNameFromFileName,
  computeOverallIngestionPercent,
  estimatePdfMetrics,
  estimateRoadmapEta,
  formatNormalizedDifficulty,
  formatPdfBytes,
  getIngestionEtaSummary,
  getNormalizedDifficulty,
  inferRoleFromFileName,
  matchLectureFileToNode,
  type CourseGroup,
  type DifficultyFilter,
  type NodeGroundingStatus,
  type RagFile,
  type StagedPdfFile,
} from "@/components/roadmap/ragTypes"
import { UserProfileMenu } from "@/components/user-profile-menu"
import { BrandLogo } from "@/components/brand-logo"
import { ThemeToggleButton } from "@/components/theme-toggle-button"
import {
  RoadmapOnboardingTour,
  markRoadmapTourCompleteForWorkspace,
  resetOnboardingTour,
} from "@/components/OnboardingTour"
import { ActionButton } from "@/components/ui/action-button"
import { useAuth, useUserProgress, useSmoothProgress } from "@/hooks"
import {
  clearWorkspaceCacheForGroup,
  getRoadmapCache,
  invalidateRoadmapCache,
  setCachedActiveGroupId,
  setCachedGroups,
  setCachedRoadmap,
} from "@/lib/roadmapCache"
import { buildWorkspaceUrl } from "@/lib/workspaceUrl"
import { getNodeXpReward } from "@/services/gamificationService"
import {
  applyUserProgressToNodes,
  buildRoadmapPayload,
  clearGroupProgressLocal,
  createGroup,
  deleteGroup,
  deleteGroupDocument,
  fetchGroupRoadmapStatus,
  generateGroupRoadmapStream,
  generateNodeTasks,
  generateNodeTasksStream,
  getDocumentStatus,
  getFileProgressDisplay,
  getGroupRoadmap,
  getRoadmapNodeById,
  getWorkspaceRouteForNode,
  listGroups,
  pinFileToNodes,
  resetGroupRoadmap,
  retryGroupDocument,
  syncGroupRoadmap,
  updateGroupDocument,
  uploadGroupPdf,
  type NodeTaskStreamEvent,
  type NodeTaskStreamStage,
  type RagFileRole,
  type RoadmapStreamEvent,
  type RoadmapStreamStage,
} from "@/services"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isUuid(val: string | null | undefined): val is string {
  return typeof val === "string" && UUID_REGEX.test(val)
}

export const ROADMAP_LINKS = {
  brand: "/",
  profile: "/?auth=login",
  workspace: "/workspace",
  codeSandbox: "/sandbox",
  theoryQuiz: "/quiz",
} as const

function getPipelineDisplay(
  stage: RoadmapStreamStage,
  elapsedSec: number = 0
): { key: string; label: string } {
  if (stage === "done") {
    return { key: "done", label: "Skill tree ready!" }
  }
  if (stage === "grounding" || stage === "preparing_first_node" || elapsedSec >= 25) {
    return { key: "finalizing", label: "Finalizing your personalized skill tree..." }
  }
  if (elapsedSec >= 10 || stage === "generating") {
    return { key: "mapping", label: "Mapping concepts & DAG prerequisites..." }
  }
  return { key: "analyzing", label: "Analyzing course documents..." }
}

function RoadmapContent() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const { currentUser, isAuthenticated, isInitializing } = useAuth()
  const { userProgress, isProgressLoaded, saveRoadmapState } = useUserProgress()

  const stageFileInputRef = React.useRef<HTMLInputElement>(null)
  const pinUploadInputRef = React.useRef<HTMLInputElement>(null)

  const urlFilter = searchParams.get("filter") as "in_progress" | "completed" | "all" | null
  const urlGroupParam =
    searchParams.get("g") || searchParams.get("group") || searchParams.get("groupId")

  const findGroupByParam = React.useCallback(
    (groups: CourseGroup[], rawParam: string | null | undefined): CourseGroup | undefined => {
      if (!rawParam) return undefined
      const normalized = rawParam.trim().toLowerCase()
      if (!normalized) return undefined
      return (
        groups.find((g) => g.id.toLowerCase() === normalized) ||
        groups.find((g) => g.id.toLowerCase().startsWith(normalized))
      )
    },
    []
  )

  const initialCache = React.useMemo(
    () => getRoadmapCache(currentUser?.id),
    [currentUser?.id]
  )

  const [courseGroups, setCourseGroups] = React.useState<CourseGroup[]>(
    () => initialCache?.groups || []
  )
  const [activeGroupId, setActiveGroupId] = React.useState<string | null>(() => {
    const cachedGroups = initialCache?.groups || []
    const matchedFromUrl = findGroupByParam(cachedGroups, urlGroupParam)
    if (matchedFromUrl) return matchedFromUrl.id
    return initialCache?.activeGroupId || cachedGroups[0]?.id || null
  })
  const [isLoadingGroups, setIsLoadingGroups] = React.useState(
    () => !(initialCache && initialCache.groups.length > 0)
  )
  const [isLoadingRoadmap, setIsLoadingRoadmap] = React.useState(() => {
    const cachedActiveId = initialCache?.activeGroupId || initialCache?.groups?.[0]?.id || null
    if (!cachedActiveId || !isUuid(cachedActiveId)) return false
    const cachedEntry = initialCache?.roadmapByGroupId?.[cachedActiveId]
    return !(cachedEntry && Array.isArray(cachedEntry.nodes) && cachedEntry.nodes.length > 0)
  })
  const hydratedUserIdRef = React.useRef<string | null>(null)
  const uploadedFileCacheRef = React.useRef<Map<string, File>>(new Map())
  const retryFileInputRef = React.useRef<HTMLInputElement>(null)
  const pendingRetryDocIdRef = React.useRef<string | null>(null)
  const [retryingFileIds, setRetryingFileIds] = React.useState<Set<string>>(() => new Set())
  const [expandedErrorIds, setExpandedErrorIds] = React.useState<Record<string, boolean>>({})

  const [isGenerating, setIsGenerating] = React.useState(false)
  const [isSyncingRoadmap, setIsSyncingRoadmap] = React.useState(false)
  const [generatingNodeId, setGeneratingNodeId] = React.useState<string | null>(null)
  const [nodeGenStage, setNodeGenStage] = React.useState<NodeTaskStreamStage>("retrieving")
  const [nodeGenRagDetail, setNodeGenRagDetail] = React.useState("")
  const [nodeGenChars, setNodeGenChars] = React.useState(0)
  const [nodeGenPercent, setNodeGenPercent] = React.useState(0)
  const [nodeGenElapsedSec, setNodeGenElapsedSec] = React.useState(0)
  const nodeGenAbortRef = React.useRef<AbortController | null>(null)
  const [pipelineStage, setPipelineStage] = React.useState<RoadmapStreamStage>("analyzing")
  const [pipelinePercent, setPipelinePercent] = React.useState(0)
  const [pipelineElapsedSec, setPipelineElapsedSec] = React.useState(0)
  const [nodesGenProgress, setNodesGenProgress] = React.useState<{
    completed: number
    total: number
    readyTarget?: number
    currentNode?: string
  } | null>(null)
  const [bgGenStatus, setBgGenStatus] = React.useState<{
    groupId: string
    completedNodes: number
    totalNodes: number
    currentNode?: string
  } | null>(null)
  const [pendingGeneratedRoadmap, setPendingGeneratedRoadmap] = React.useState<{
    groupId: string
    courseTitle: string
    nodes: any[]
    reused?: boolean
    reuseMode?: string
    filesCount: number
    fileName: string
    fileSize: string
    refreshedFiles?: any[]
  } | null>(null)
  const [difficultyFilter, setDifficultyFilter] = React.useState<DifficultyFilter>("all")
  const pipelineAbortRef = React.useRef<AbortController | null>(null)
  const [generatingLabel, setGeneratingLabel] = React.useState("")
  const [isDraggingFile, setIsDraggingFile] = React.useState(false)
  const [uploadError, setUploadError] = React.useState<string | null>(null)
  const loadedRoadmapsRef = React.useRef<Set<string>>(new Set())

  const [updatedNodesByGroup, setUpdatedNodesByGroup] = React.useState<Record<string, string[]>>({})
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null)
  const [selectedResumeNodeId, setSelectedResumeNodeId] = React.useState<string | null>(null)
  const [isRagSourcesModalOpen, setIsRagSourcesModalOpen] = React.useState(false)
  const [uploadProgress, setUploadProgress] = React.useState<{
    completed: number
    total: number
    currentFile?: string
  } | null>(null)
  const isUploadingBatch = uploadProgress !== null
  const [nodeFilter, setNodeFilter] = React.useState<"in_progress" | "completed" | "all">(
    () => urlFilter || "all"
  )
  const [refreshToast, setRefreshToast] = React.useState<{
    message: string
    variant: "success" | "error"
  } | null>(null)
  const toastTimerRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    if (!isInitializing && !isAuthenticated) {
      router.replace("/?auth=login")
      return
    }
    if (!isInitializing && isAuthenticated && currentUser?.role === "admin") {
      router.replace("/admin")
    }
  }, [isInitializing, isAuthenticated, currentUser, router])

  React.useEffect(() => {
    const userId = currentUser?.id
    if (!isProgressLoaded || !isAuthenticated || !userId) return
    if (hydratedUserIdRef.current === userId) return
    hydratedUserIdRef.current = userId

    let cancelled = false
    let settled = false

    const cached = getRoadmapCache(userId)
    const hasCachedGroups = Boolean(cached && cached.groups.length > 0)
    const urlMatchedCached = hasCachedGroups && cached
      ? findGroupByParam(cached.groups, urlGroupParam)
      : undefined
    const cachedActiveId =
      urlMatchedCached?.id || cached?.activeGroupId || cached?.groups?.[0]?.id || null
    const hasCachedActiveNodes = Boolean(
      cachedActiveId && cached?.roadmapByGroupId?.[cachedActiveId]?.nodes?.length
    )

    if (hasCachedGroups && cached) {
      setCourseGroups(cached.groups)
      setActiveGroupId((prev) =>
        urlMatchedCached?.id
          ? urlMatchedCached.id
          : prev && cached.groups.some((g) => g.id === prev)
          ? prev
          : cachedActiveId
      )
      setIsLoadingGroups(false)
      setIsLoadingRoadmap(Boolean(cachedActiveId && isUuid(cachedActiveId) && !hasCachedActiveNodes))
    } else {
      setIsLoadingGroups(true)
    }

    const activeUuidForParallel =
      cachedActiveId && isUuid(cachedActiveId) ? cachedActiveId : null

    Promise.all([
      listGroups(),
      activeUuidForParallel
        ? getGroupRoadmap(activeUuidForParallel).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([remoteGroups, parallelRoadmap]) => {
        if (cancelled) return
        settled = true
        const latestCache = getRoadmapCache(userId)
        const roadmapMap = { ...(latestCache?.roadmapByGroupId || {}) }

        if (activeUuidForParallel && parallelRoadmap) {
          loadedRoadmapsRef.current.add(activeUuidForParallel)
          if (parallelRoadmap.nodes.length > 0) {
            roadmapMap[activeUuidForParallel] = {
              courseTitle: parallelRoadmap.courseTitle,
              nodes: parallelRoadmap.nodes,
              fetchedAt: Date.now(),
            }
          } else {
            delete roadmapMap[activeUuidForParallel]
          }
        }

        const mergedGroups = remoteGroups.map((g) => {
          const entry = roadmapMap[g.id]
          if (entry && entry.nodes.length > 0) {
            return {
              ...g,
              roadmap: {
                courseTitle: entry.courseTitle || g.name,
                nodes: entry.nodes,
              },
            }
          }
          return g
        })

        const urlMatchedRemote = findGroupByParam(mergedGroups, urlGroupParam)
        const resolvedActiveId =
          urlMatchedRemote?.id ||
          (cachedActiveId && mergedGroups.some((g) => g.id === cachedActiveId)
            ? cachedActiveId
            : mergedGroups[0]?.id || null)

        setCourseGroups(mergedGroups)
        setActiveGroupId(resolvedActiveId)
        setCachedGroups(userId, mergedGroups, resolvedActiveId)

        const activeGroupObj = mergedGroups.find((g) => g.id === resolvedActiveId)
        const activeNeedsRoadmapFetch = Boolean(
          resolvedActiveId &&
            isUuid(resolvedActiveId) &&
            !loadedRoadmapsRef.current.has(resolvedActiveId) &&
            !(activeGroupObj?.roadmap?.nodes?.length)
        )
        setIsLoadingRoadmap(activeNeedsRoadmapFetch)
        setIsLoadingGroups(false)
      })
      .catch(() => {
        if (cancelled) return
        settled = true
        hydratedUserIdRef.current = null
        if (!hasCachedGroups) {
          setCourseGroups([])
          setActiveGroupId(null)
          setUploadError("Unable to load your courses from the server. Please try again.")
        }
        setIsLoadingGroups(false)
        setIsLoadingRoadmap(false)
      })

    return () => {
      cancelled = true
      if (!settled) {
        hydratedUserIdRef.current = null
      }
    }
  }, [isProgressLoaded, isAuthenticated, currentUser?.id, userProgress.roadmapFlowState])

  const pendingPollKey = React.useMemo(() => {
    const pairs: string[] = []
    for (const g of courseGroups) {
      if (!isUuid(g.id)) continue
      for (const f of g.files) {
        if (isUuid(f.id) && (f.status === "indexing" || f.status === "reading")) {
          pairs.push(`${g.id}:${f.id}`)
        }
      }
    }
    return pairs.join(",")
  }, [courseGroups])

  React.useEffect(() => {
    if (!pendingPollKey) return
    const pending = pendingPollKey.split(",").map((pair) => {
      const [groupId, fileId] = pair.split(":")
      return { groupId, fileId }
    })

    let cancelled = false
    const poll = async () => {
      for (const item of pending) {
        if (cancelled) return
        try {
          const res = await getDocumentStatus(item.groupId, item.fileId)
          if (cancelled) return
          setCourseGroups((prev) => {
            let changed = false
            const next = prev.map((g) => {
              if (g.id !== item.groupId) return g
              const nextFiles = g.files.map((f) => {
                if (f.id !== item.fileId) return f
                if (
                  f.status === res.status &&
                  f.chunks === res.chunks &&
                  f.pages === res.pages &&
                  f.stage === res.stage &&
                  f.processedChunks === res.processedChunks &&
                  f.totalChunks === res.totalChunks &&
                  f.errorMessage === res.errorMessage
                ) {
                  return f
                }
                changed = true
                return {
                  ...f,
                  status: res.status,
                  chunks: res.chunks,
                  pages: res.pages,
                  stage: res.stage,
                  processedChunks: res.processedChunks,
                  totalChunks: res.totalChunks,
                  errorMessage: res.errorMessage,
                }
              })
              return changed ? { ...g, files: nextFiles } : g
            })
            return changed ? next : prev
          })
        } catch {}
      }
    }

    poll()
    const intervalId = window.setInterval(poll, 1500)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [pendingPollKey])

  React.useEffect(() => {
    if (!activeGroupId || !isUuid(activeGroupId) || !isAuthenticated) {
      setIsLoadingRoadmap(false)
      return
    }
    if (loadedRoadmapsRef.current.has(activeGroupId)) {
      setIsLoadingRoadmap(false)
      return
    }
    loadedRoadmapsRef.current.add(activeGroupId)

    const userId = currentUser?.id
    const cachedEntry = getRoadmapCache(userId)?.roadmapByGroupId?.[activeGroupId]
    const hasCachedNodes = Boolean(cachedEntry && cachedEntry.nodes.length > 0)
    if (!hasCachedNodes) {
      setIsLoadingRoadmap(true)
    }

    let cancelled = false
    let settled = false

    getGroupRoadmap(activeGroupId)
      .then((res) => {
        if (cancelled) return
        settled = true
        const nextRoadmap =
          res.nodes.length > 0
            ? { courseTitle: res.courseTitle || "Course Roadmap", nodes: res.nodes }
            : null
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === activeGroupId
              ? {
                  ...g,
                  roadmap: nextRoadmap
                    ? { courseTitle: res.courseTitle || g.name, nodes: res.nodes }
                    : null,
                }
              : g
          )
        )
        setCachedRoadmap(userId, activeGroupId, nextRoadmap)
        setIsLoadingRoadmap(false)
      })
      .catch(() => {
        if (!cancelled) {
          loadedRoadmapsRef.current.delete(activeGroupId)
          setIsLoadingRoadmap(false)
        }
      })

    return () => {
      cancelled = true
      if (!settled) {
        loadedRoadmapsRef.current.delete(activeGroupId)
      }
    }
  }, [activeGroupId, isAuthenticated, currentUser?.id])

  const syncRoadmapUrl = React.useCallback(
    (targetGroupId: string | null, targetFilter: string | null = nodeFilter) => {
      const params = new URLSearchParams(searchParams.toString())
      params.delete("group")
      params.delete("groupId")
      if (targetGroupId) {
        params.set("g", targetGroupId)
      } else {
        params.delete("g")
      }
      if (targetFilter) {
        params.set("filter", targetFilter)
      } else {
        params.delete("filter")
      }
      const nextQuery = params.toString()
      if (nextQuery !== searchParams.toString()) {
        router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false })
      }
    },
    [nodeFilter, pathname, router, searchParams]
  )

  React.useEffect(() => {
    if (isLoadingGroups) return

    if (courseGroups.length === 0) {
      syncRoadmapUrl(null, nodeFilter)
      return
    }

    const activeExists = Boolean(
      activeGroupId && courseGroups.some((g) => g.id === activeGroupId)
    )
    const urlMatched = findGroupByParam(courseGroups, urlGroupParam)

    const resolvedId = activeExists
      ? activeGroupId!
      : urlMatched?.id || courseGroups[0].id

    if (resolvedId !== activeGroupId) {
      setActiveGroupId(resolvedId)
      setCachedActiveGroupId(currentUser?.id, resolvedId)
    }

    syncRoadmapUrl(resolvedId, nodeFilter)
  }, [
    isLoadingGroups,
    courseGroups,
    activeGroupId,
    urlGroupParam,
    nodeFilter,
    currentUser?.id,
    findGroupByParam,
    syncRoadmapUrl,
  ])

  const activeGroup = React.useMemo(
    () => courseGroups.find((g) => g.id === activeGroupId) || null,
    [courseGroups, activeGroupId]
  )

  const activeGroupChunks = React.useMemo(
    () => (activeGroup ? activeGroup.files.reduce((sum, f) => sum + f.chunks, 0) : 0),
    [activeGroup]
  )

  const mergedActiveNodes = React.useMemo(() => {
    if (!activeGroup?.roadmap?.nodes?.length) return []
    return applyUserProgressToNodes(activeGroup.roadmap.nodes, userProgress)
  }, [activeGroup, userProgress])

  const roadmapData = React.useMemo(() => {
    if (!activeGroup?.roadmap || !mergedActiveNodes.length) return null
    const primaryFile = activeGroup.files[0]
    return buildRoadmapPayload(mergedActiveNodes, {
      id: activeGroup.id,
      name: primaryFile?.name || activeGroup.name,
      size: primaryFile?.sizeLabel || "2.4 MB",
      chunks: activeGroupChunks,
      status: "indexed",
      indexedAt: activeGroup.createdAt,
    })
  }, [activeGroup, mergedActiveNodes, activeGroupChunks])

  const isGeneratedReady = Boolean(!isGenerating && roadmapData && roadmapData.nodes?.length)

  const showToastNotice = React.useCallback(
    (message: string, variant: "success" | "error" = "success", durationMs?: number) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
      setRefreshToast({ message, variant })
      const timeout = durationMs ?? (variant === "error" ? 7500 : 3000)
      toastTimerRef.current = window.setTimeout(() => {
        setRefreshToast((cur) => (cur?.message === message ? null : cur))
        toastTimerRef.current = null
      }, timeout)
    },
    []
  )

  const scheduleFileIndexing = React.useCallback((groupId: string, fileIds: string[]) => {
    window.setTimeout(() => {
      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                files: g.files.map((f) =>
                  fileIds.includes(f.id) ? { ...f, status: "indexing" } : f
                ),
              }
            : g
        )
      )
    }, 650)

    window.setTimeout(() => {
      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                files: g.files.map((f) =>
                  fileIds.includes(f.id) ? { ...f, status: "indexed" } : f
                ),
              }
            : g
        )
      )
    }, 1550)
  }, [])

  const [batchSyncProgress, setBatchSyncProgress] = React.useState<{
    done: number
    total: number
  } | null>(null)

  const handleRefreshNodeWithNewDoc = React.useCallback(
    async (nodeId: string) => {
      if (!activeGroupId) return
      if (isUuid(activeGroupId)) {
        setGeneratingNodeId(nodeId)
        try {
          const res = await generateNodeTasks(activeGroupId, nodeId, true)
          setCourseGroups((prev) =>
            prev.map((g) =>
              g.id === activeGroupId && g.roadmap
                ? {
                    ...g,
                    roadmap: {
                      ...g.roadmap,
                      nodes: g.roadmap.nodes.map((n: any) =>
                        n.id === nodeId
                          ? {
                              ...n,
                              tasks: res.tasks,
                              totalTasks: res.tasks.length || 3,
                              groundingStatus: res.groundingStatus,
                              hasGeneratedTasks: true,
                            }
                          : n
                      ),
                    },
                  }
                : g
            )
          )
        } catch (err: any) {
          setUploadError(err?.message || "Failed to refresh node with latest slide.")
          setGeneratingNodeId(null)
          return
        }
        setGeneratingNodeId(null)
      }
      setUpdatedNodesByGroup((prev) => ({
        ...prev,
        [activeGroupId]: (prev[activeGroupId] || []).filter((id) => id !== nodeId),
      }))
      const matched = mergedActiveNodes.find((n: any) => n.id === nodeId)
      showToastNotice(`Refreshed "${matched?.label || nodeId}" with latest uploaded slide.`)
    },
    [activeGroupId, mergedActiveNodes, showToastNotice]
  )

  const groundedNodes = React.useMemo(() => {
    if (!roadmapData?.nodes || !activeGroup) return []
    const groupUpdatedIds = updatedNodesByGroup[activeGroup.id] || []
    const isBackendGroup = isUuid(activeGroup.id)

    return roadmapData.nodes.map((node: any) => {
      const matchedLectureFiles = activeGroup.files.filter((f) =>
        matchLectureFileToNode(f, node)
      )
      const hasGeneratedTasks =
        (Array.isArray(node.tasks) && node.tasks.length > 0) ||
        Number(node.totalTasks || 0) > 0 ||
        Boolean(node.hasGeneratedTasks)
      const hasDirectlyPinnedDoc = activeGroup.files.some(
        (f) =>
          (f.status === "indexed" || f.status === "cached") &&
          Array.isArray(f.pinnedNodeIds) &&
          f.pinnedNodeIds.includes(node.id)
      )
      const hasUnpinnedScopeDoc = activeGroup.files.some(
        (f) =>
          f.role === "lecture" &&
          (f.status === "indexed" || f.status === "cached") &&
          (!Array.isArray(f.pinnedNodeIds) || f.pinnedNodeIds.length === 0)
      )
      const canShowUpdate =
        node.status !== "locked" &&
        hasGeneratedTasks &&
        (hasDirectlyPinnedDoc || hasUnpinnedScopeDoc)

      let groundingStatus: NodeGroundingStatus = "ungrounded"
      if (groupUpdatedIds.includes(node.id) && canShowUpdate) {
        groundingStatus = "update_available"
      } else if (
        isBackendGroup &&
        (node.groundingStatus === "grounded" ||
          node.groundingStatus === "ungrounded" ||
          node.groundingStatus === "update_available")
      ) {
        groundingStatus =
          node.groundingStatus === "update_available" && !canShowUpdate
            ? "grounded"
            : node.groundingStatus
      } else if (matchedLectureFiles.length > 0) {
        groundingStatus = "grounded"
      }

      return {
        ...node,
        groundingStatus,
        matchedGroupCount: groundingStatus === "grounded" ? Math.max(1, matchedLectureFiles.length) : 0,
        matchedFileCount: matchedLectureFiles.length,
      }
    })
  }, [roadmapData, activeGroup, updatedNodesByGroup])

  const outdatedNodes = React.useMemo(
    () =>
      groundedNodes.filter((n: any) => {
        const totalTasks = Array.isArray(n.tasks) ? n.tasks.length : (n.totalTasks ?? 0)
        const hasGenerated = totalTasks > 0 || Boolean(n.hasGeneratedTasks)
        return (
          n.groundingStatus === "update_available" &&
          n.status !== "locked" &&
          hasGenerated
        )
      }),
    [groundedNodes]
  )

  const handleSyncAllOutdatedNodes = React.useCallback(async () => {
    if (!activeGroupId || batchSyncProgress || outdatedNodes.length === 0) return
    const targets = [...outdatedNodes]
    const total = targets.length
    let done = 0
    const failedLabels: string[] = []

    setBatchSyncProgress({ done: 0, total })

    for (const target of targets) {
      const nodeId = target.id
      if (isUuid(activeGroupId)) {
        setGeneratingNodeId(nodeId)
        try {
          const res = await generateNodeTasks(activeGroupId, nodeId, true)
          setCourseGroups((prev) =>
            prev.map((g) =>
              g.id === activeGroupId && g.roadmap
                ? {
                    ...g,
                    roadmap: {
                      ...g.roadmap,
                      nodes: g.roadmap.nodes.map((n: any) =>
                        n.id === nodeId
                          ? {
                              ...n,
                              tasks: res.tasks,
                              totalTasks: res.tasks.length || 3,
                              groundingStatus: res.groundingStatus,
                              hasGeneratedTasks: true,
                            }
                          : n
                      ),
                    },
                  }
                : g
            )
          )
          setUpdatedNodesByGroup((prev) => ({
            ...prev,
            [activeGroupId]: (prev[activeGroupId] || []).filter((id) => id !== nodeId),
          }))
        } catch {
          failedLabels.push(target.label || nodeId)
        } finally {
          setGeneratingNodeId(null)
        }
      } else {
        setUpdatedNodesByGroup((prev) => ({
          ...prev,
          [activeGroupId]: (prev[activeGroupId] || []).filter((id) => id !== nodeId),
        }))
      }
      done += 1
      setBatchSyncProgress({ done, total })
    }

    setBatchSyncProgress(null)
    if (failedLabels.length === 0) {
      showToastNotice(
        `Synced updates for ${total} ${total === 1 ? "node" : "nodes"} with latest slides.`
      )
    } else {
      const okCount = total - failedLabels.length
      showToastNotice(
        `Synced ${okCount}/${total} nodes. Failed: ${failedLabels.slice(0, 2).join(", ")}.`
      )
    }
  }, [activeGroupId, batchSyncProgress, outdatedNodes, showToastNotice])

  const nodeOptions = React.useMemo(
    () =>
      (roadmapData?.nodes || []).map((n: any) => ({
        id: n.id,
        shortCode: n.shortCode || "01",
        label: n.label,
      })),
    [roadmapData]
  )

  const unsyncedDocsCount = React.useMemo(() => {
    if (!activeGroup?.roadmap || nodeOptions.length === 0) return 0
    return activeGroup.files.filter(
      (f) =>
        (f.status === "indexed" || f.status === "cached") &&
        (!Array.isArray(f.pinnedNodeIds) || f.pinnedNodeIds.length === 0)
    ).length
  }, [activeGroup, nodeOptions.length])

  const difficultyCounts = React.useMemo(() => {
    const counts = {
      all: groundedNodes.length,
      beginner: 0,
      intermediate: 0,
      advanced: 0,
    }
    for (const n of groundedNodes) {
      const level = getNormalizedDifficulty(n)
      counts[level] += 1
    }
    return counts
  }, [groundedNodes])

  React.useEffect(() => {
    setDifficultyFilter("all")
  }, [activeGroupId])

  const inProgressNodes: any[] = React.useMemo(
    () => mergedActiveNodes.filter((node: any) => node.status === "current"),
    [mergedActiveNodes]
  )

  const completedNodes = React.useMemo(
    () => mergedActiveNodes.filter((node: any) => node.status === "completed"),
    [mergedActiveNodes]
  )

  const displayedNodes = React.useMemo(() => {
    if (!mergedActiveNodes.length) return []
    if (nodeFilter === "in_progress") {
      return inProgressNodes.length > 0
        ? inProgressNodes
        : mergedActiveNodes.filter((n: any) => n.status !== "locked")
    }
    if (nodeFilter === "completed") return completedNodes
    return mergedActiveNodes
  }, [mergedActiveNodes, inProgressNodes, completedNodes, nodeFilter])

  React.useEffect(() => {
    if (inProgressNodes.length > 0) {
      if (!inProgressNodes.some((n: any) => n.id === selectedResumeNodeId)) {
        setSelectedResumeNodeId(inProgressNodes[0]?.id || null)
      }
    } else if (mergedActiveNodes.length > 0) {
      const fallback: any =
        mergedActiveNodes.find((n: any) => n.status !== "locked") || mergedActiveNodes[0]
      setSelectedResumeNodeId(fallback?.id || null)
    } else {
      setSelectedResumeNodeId(null)
    }
  }, [inProgressNodes, mergedActiveNodes, selectedResumeNodeId])

  const targetResumeNode: any = React.useMemo(() => {
    if (!mergedActiveNodes.length) return null
    return (
      mergedActiveNodes.find(
        (n: any) => n.id === selectedResumeNodeId && n.status !== "locked"
      ) ||
      inProgressNodes[0] ||
      mergedActiveNodes.find((n: any) => n.status !== "locked") ||
      null
    )
  }, [mergedActiveNodes, selectedResumeNodeId, inProgressNodes])

  const inspectedNode = React.useMemo(() => {
    if (!isGeneratedReady || !selectedNodeId || !groundedNodes.length) return null
    const base = getRoadmapNodeById(groundedNodes, selectedNodeId)
    const enriched = groundedNodes.find((n: any) => n.id === selectedNodeId)
    return base ? { ...base, ...enriched } : null
  }, [isGeneratedReady, selectedNodeId, groundedNodes])

  const inspectedPrerequisiteNodes = React.useMemo(() => {
    if (!inspectedNode || !Array.isArray(inspectedNode.prerequisites)) return []
    return inspectedNode.prerequisites
      .map((prereqId: string) => groundedNodes.find((n: any) => n.id === prereqId))
      .filter(Boolean)
      .map((n: any) => ({
        id: n.id,
        shortCode: n.shortCode,
        label: n.label,
        status: n.status,
      }))
  }, [inspectedNode, groundedNodes])

  const inspectedMatchedFileNames = React.useMemo(() => {
    if (!inspectedNode || !activeGroup) return []
    return activeGroup.files
      .filter((f) => matchLectureFileToNode(f, inspectedNode))
      .map((f) => f.name)
  }, [inspectedNode, activeGroup])

  const inspectedNeedsLazyGen = Boolean(
    inspectedNode &&
      isUuid(activeGroup?.id) &&
      (!Array.isArray(inspectedNode.tasks) || inspectedNode.tasks.length < 2)
  )

  const hasPrefetchingNodes = React.useMemo(() => {
    const nodes = activeGroup?.roadmap?.nodes
    return Array.isArray(nodes) && nodes.some((n: any) => Boolean(n?.isPrefetching))
  }, [activeGroup?.roadmap?.nodes])

  React.useEffect(() => {
    if (!hasPrefetchingNodes || !activeGroupId || !isUuid(activeGroupId) || !isAuthenticated) {
      return
    }
    let cancelled = false
    const timer = window.setInterval(() => {
      getGroupRoadmap(activeGroupId)
        .then((res) => {
          if (cancelled || !res.nodes.length) return
          const nextRoadmap = { courseTitle: res.courseTitle || "Course Roadmap", nodes: res.nodes }
          setCourseGroups((prev) =>
            prev.map((g) =>
              g.id === activeGroupId
                ? { ...g, roadmap: { courseTitle: res.courseTitle || g.name, nodes: res.nodes } }
                : g
            )
          )
          setCachedRoadmap(currentUser?.id, activeGroupId, nextRoadmap)
        })
        .catch(() => {})
    }, 3000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [hasPrefetchingNodes, activeGroupId, isAuthenticated, currentUser?.id])

  React.useEffect(() => {
    const userId = currentUser?.id
    if (!userId || isLoadingGroups || courseGroups.length === 0) return
    setCachedGroups(userId, courseGroups, activeGroupId)
  }, [currentUser?.id, isLoadingGroups, courseGroups, activeGroupId])

  const handleSelectGroup = React.useCallback(
    (groupId: string) => {
      setActiveGroupId(groupId)
      setCachedActiveGroupId(currentUser?.id, groupId)
      syncRoadmapUrl(groupId, nodeFilter)
      setSelectedNodeId(null)
      setUploadError(null)
    },
    [currentUser?.id, nodeFilter, syncRoadmapUrl]
  )

  const handleDeselectNode = React.useCallback(() => {
    setSelectedNodeId(null)
  }, [])

  React.useEffect(() => {
    if (!selectedNodeId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedNodeId(null)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [selectedNodeId])

  const [isCreatingGroup, setIsCreatingGroup] = React.useState(false)
  const [deletingGroupId, setDeletingGroupId] = React.useState<string | null>(null)
  const [togglingRoleFileIds, setTogglingRoleFileIds] = React.useState<Set<string>>(() => new Set())
  const [deletingFileIds, setDeletingFileIds] = React.useState<Set<string>>(() => new Set())
  const [isResettingGroup, setIsResettingGroup] = React.useState(false)
  const [isResumingWorkspace, setIsResumingWorkspace] = React.useState(false)
  const [enteringNodeId, setEnteringNodeId] = React.useState<string | null>(null)

  const handleCreateGroup = React.useCallback(
    async (name: string) => {
      if (isCreatingGroup) return
      if (courseGroups.length >= MAX_COURSE_GROUPS) {
        setUploadError(`Max ${MAX_COURSE_GROUPS}/${MAX_COURSE_GROUPS} course groups reached.`)
        return
      }
      setUploadError(null)
      setIsCreatingGroup(true)
      try {
        const created = await createGroup(name)
        setCourseGroups((prev) => [...prev, created])
        setActiveGroupId(created.id)
        setCachedActiveGroupId(currentUser?.id, created.id)
        syncRoadmapUrl(created.id, nodeFilter)
        setSelectedNodeId(null)
        showToastNotice(`Created course group "${created.name}".`)
      } catch (err: any) {
        setUploadError(err?.message || "Failed to create course group.")
      } finally {
        setIsCreatingGroup(false)
      }
    },
    [courseGroups.length, currentUser?.id, isCreatingGroup, nodeFilter, showToastNotice, syncRoadmapUrl]
  )

  const handleRenameGroup = React.useCallback((groupId: string, nextName: string) => {
    setCourseGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, name: nextName } : g))
    )
  }, [])

  const handleDeleteGroup = React.useCallback(
    async (groupId: string) => {
      if (deletingGroupId) return
      setDeletingGroupId(groupId)
      try {
        if (isUuid(groupId)) {
          await deleteGroup(groupId)
        }
        setCourseGroups((prev) => {
          const next = prev.filter((g) => g.id !== groupId)
          if (activeGroupId === groupId) {
            setActiveGroupId(next[0]?.id || null)
            setSelectedNodeId(null)
          }
          if (next.length === 0) {
            saveRoadmapState({ roadmapFlowState: "empty" })
          }
          return next
        })
      } catch (err: any) {
        setUploadError(err?.message || "Failed to delete course group.")
      } finally {
        setDeletingGroupId(null)
      }
    },
    [activeGroupId, deletingGroupId, saveRoadmapState]
  )

  React.useEffect(() => {
    if (!isGenerating) return
    const startedAt = Date.now()
    setPipelineElapsedSec(0)
    const timer = window.setInterval(() => {
      setPipelineElapsedSec(Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isGenerating])

  const activeFiles = activeGroup?.files || []
  const readyFilesCount = activeFiles.filter(
    (f) => f.status === "indexed" || f.status === "cached"
  ).length
  const chunkingFilesCount = activeFiles.filter(
    (f) => f.status === "reading" || f.status === "indexing"
  ).length
  const isAnyFileChunking = isUploadingBatch || chunkingFilesCount > 0
  const hasReadyFiles = readyFilesCount > 0

  const [hadPreprocessActivity, setHadPreprocessActivity] = React.useState(false)
  React.useEffect(() => {
    if (isAnyFileChunking) {
      setHadPreprocessActivity(true)
    }
  }, [isAnyFileChunking])
  React.useEffect(() => {
    setHadPreprocessActivity(false)
  }, [activeGroupId])

  const preprocessTotalFiles = Math.max(
    uploadProgress?.total || 0,
    activeFiles.length,
    1
  )
  const preprocessCompletedFiles = readyFilesCount
  const preprocessCurrentIndex = Math.min(preprocessTotalFiles, preprocessCompletedFiles + 1)
  const activeChunkingFileName = React.useMemo(() => {
    const active = activeFiles.find(
      (f) => (f.status === "indexing" || f.status === "reading") && f.stage !== "queued"
    )
    return active?.name || uploadProgress?.currentFile || ""
  }, [activeFiles, uploadProgress?.currentFile])

  const uploadSmooth = useSmoothProgress({
    active: isAnyFileChunking,
    completed: hadPreprocessActivity && !isAnyFileChunking && activeFiles.length > 0,
    totalFiles: preprocessTotalFiles,
    completedFiles: preprocessCompletedFiles,
    mode: "per_file",
  })

  const rawOverallIngestionPercent = React.useMemo(
    () =>
      isAnyFileChunking
        ? computeOverallIngestionPercent(activeFiles, preprocessTotalFiles)
        : hadPreprocessActivity && activeFiles.length > 0
        ? 100
        : 0,
    [isAnyFileChunking, activeFiles, preprocessTotalFiles, hadPreprocessActivity]
  )

  const [overallIngestionPercent, setOverallIngestionPercent] = React.useState(0)
  const wasChunkingRef = React.useRef(false)
  React.useEffect(() => {
    if (isAnyFileChunking && !wasChunkingRef.current) {
      wasChunkingRef.current = true
      setOverallIngestionPercent(rawOverallIngestionPercent)
      return
    }
    if (!isAnyFileChunking) {
      wasChunkingRef.current = false
      setOverallIngestionPercent(hadPreprocessActivity && activeFiles.length > 0 ? 100 : 0)
      return
    }
    setOverallIngestionPercent((prev) => Math.max(prev, rawOverallIngestionPercent))
  }, [isAnyFileChunking, rawOverallIngestionPercent, hadPreprocessActivity, activeFiles.length])

  React.useEffect(() => {
    wasChunkingRef.current = false
    setOverallIngestionPercent(0)
  }, [activeGroupId])

  const [isPipelineCompleting, setIsPipelineCompleting] = React.useState(false)
  const [readyToCommitRoadmap, setReadyToCommitRoadmap] = React.useState(false)
  const pendingAutoOpenCommitRef = React.useRef<(() => void) | null>(null)

  const pipelineSmooth = useSmoothProgress({
    active: isGenerating && !isPipelineCompleting && !pendingGeneratedRoadmap,
    completed: isPipelineCompleting || Boolean(pendingGeneratedRoadmap),
    totalFiles: Math.max(1, activeFiles.length),
    mode: "asymptotic",
    asymptoticTauSec: 70,
  })

  React.useEffect(() => {
    if (!isPipelineCompleting || !pipelineSmooth.isFinished || !readyToCommitRoadmap) return
    const timer = window.setTimeout(() => {
      const commit = pendingAutoOpenCommitRef.current
      pendingAutoOpenCommitRef.current = null
      setReadyToCommitRoadmap(false)
      commit?.()
    }, 250)
    return () => {
      window.clearTimeout(timer)
    }
  }, [isPipelineCompleting, pipelineSmooth.isFinished, readyToCommitRoadmap])

  React.useEffect(() => {
    if (!activeGroupId || !isUuid(activeGroupId) || isGenerating) return
    let cancelled = false
    let timer: number | null = null

    const pollStatus = async () => {
      const st = await fetchGroupRoadmapStatus(activeGroupId)
      if (cancelled || !st) return
      if (st.isGenerating && st.totalNodes > 0 && st.completedNodes < st.totalNodes) {
        setBgGenStatus({
          groupId: activeGroupId,
          completedNodes: st.completedNodes,
          totalNodes: st.totalNodes,
          currentNode: st.currentNode,
        })
        if (st.completedNodes > 0) {
          getGroupRoadmap(activeGroupId)
            .then((rm) => {
              if (cancelled || !rm?.nodes?.length) return
              const refreshed = {
                courseTitle: rm.courseTitle || activeGroup?.name || "Course Roadmap",
                nodes: rm.nodes,
              }
              setCourseGroups((prev) =>
                prev.map((g) => (g.id === activeGroupId ? { ...g, roadmap: refreshed } : g))
              )
              setCachedRoadmap(currentUser?.id, activeGroupId, refreshed)
            })
            .catch(() => {})
        }
      } else {
        setBgGenStatus((prev) => (prev?.groupId === activeGroupId ? null : prev))
        if (st.stage === "done" && st.totalNodes > 0) {
          getGroupRoadmap(activeGroupId)
            .then((rm) => {
              if (cancelled || !rm?.nodes?.length) return
              const refreshed = {
                courseTitle: rm.courseTitle || activeGroup?.name || "Course Roadmap",
                nodes: rm.nodes,
              }
              setCourseGroups((prev) =>
                prev.map((g) => (g.id === activeGroupId ? { ...g, roadmap: refreshed } : g))
              )
              setCachedRoadmap(currentUser?.id, activeGroupId, refreshed)
            })
            .catch(() => {})
        }
        if (timer !== null) {
          window.clearInterval(timer)
          timer = null
        }
      }
    }

    void pollStatus()
    timer = window.setInterval(() => {
      void pollStatus()
    }, 4500)

    return () => {
      cancelled = true
      if (timer !== null) {
        window.clearInterval(timer)
      }
    }
  }, [activeGroupId, activeGroup?.name, currentUser?.id, isGenerating])

  const handleConfirmPendingRoadmap = React.useCallback(() => {
    if (!pendingGeneratedRoadmap) return
    const payload = pendingGeneratedRoadmap
    const nextRoadmap = {
      courseTitle: payload.courseTitle,
      nodes: payload.nodes,
    }
    loadedRoadmapsRef.current.add(payload.groupId)
    setCourseGroups((prev) =>
      prev.map((g) =>
        g.id === payload.groupId
          ? {
              ...g,
              files: payload.refreshedFiles || g.files,
              roadmap: nextRoadmap,
            }
          : g
      )
    )
    setCachedRoadmap(currentUser?.id, payload.groupId, nextRoadmap)
    queryClient.invalidateQueries({ queryKey: ["documents"] })
    queryClient.invalidateQueries({ queryKey: ["courseGroups"] })
    queryClient.invalidateQueries({ queryKey: ["roadmap"] })
    setSelectedNodeId(null)
    saveRoadmapState({
      roadmapFlowState: "ready",
      fileName: payload.fileName,
      fileSize: payload.fileSize,
    })
    if (payload.reused) {
      const modeLabel = payload.reuseMode === "exact_hash" ? "Exact Hash" : "Semantic Match"
      showToastNotice(`⚡ Reused roadmap via Copy-on-Write (${modeLabel})`)
    } else {
      showToastNotice(
        `Generated ${payload.nodes.length} Skill Tree nodes for "${payload.courseTitle}".`
      )
    }
    setPendingGeneratedRoadmap(null)
    setNodesGenProgress(null)
    setIsGenerating(false)
  }, [
    pendingGeneratedRoadmap,
    currentUser?.id,
    queryClient,
    saveRoadmapState,
    showToastNotice,
  ])

  const handleCancelGeneration = React.useCallback(() => {
    pipelineAbortRef.current?.abort()
    pipelineAbortRef.current = null
    pendingAutoOpenCommitRef.current = null
    setReadyToCommitRoadmap(false)
    setPendingGeneratedRoadmap(null)
    setNodesGenProgress(null)
    setIsPipelineCompleting(false)
    setIsGenerating(false)
    setPipelinePercent(0)
    showToastNotice("Skill Tree generation cancelled.")
  }, [showToastNotice])

  const handleSyncRoadmap = React.useCallback(async () => {
    if (!activeGroup || isSyncingRoadmap || isGenerating || !isUuid(activeGroup.id)) return
    setIsSyncingRoadmap(true)
    setUploadError(null)
    try {
      const res = await syncGroupRoadmap(activeGroup.id)
      const latestGroups = await listGroups().catch(() => null)
      const refreshedGroup = latestGroups?.find((g) => g.id === activeGroup.id)
      const nextRoadmap = {
        courseTitle: res.courseTitle || activeGroup.name,
        nodes: res.nodes || [],
      }

      setCourseGroups((prev) =>
        prev.map((g) => {
          if (g.id !== activeGroup.id) return g
          return {
            ...g,
            files: refreshedGroup?.files || g.files,
            roadmap: nextRoadmap,
          }
        })
      )
      setCachedRoadmap(currentUser?.id, activeGroup.id, nextRoadmap)
      queryClient.invalidateQueries({ queryKey: ["documents"] })
      queryClient.invalidateQueries({ queryKey: ["courseGroups"] })
      queryClient.invalidateQueries({ queryKey: ["roadmap"] })

      if (res.updated_nodes && res.updated_nodes.length > 0) {
        setUpdatedNodesByGroup((prev) => ({
          ...prev,
          [activeGroup.id]: Array.from(
            new Set([...(prev[activeGroup.id] || []), ...res.updated_nodes])
          ),
        }))
      }

      if (!res.synced) {
        showToastNotice(res.message || "All documents are already synced.", "success", 4000)
      } else {
        const parts: string[] = []
        if (res.added_nodes_count > 0) {
          parts.push(`+${res.added_nodes_count} new ${res.added_nodes_count === 1 ? "node" : "nodes"}`)
        }
        if (res.updated_nodes_count > 0) {
          parts.push(
            `${res.updated_nodes_count} ${res.updated_nodes_count === 1 ? "node" : "nodes"} marked Update Available`
          )
        }
        showToastNotice(
          parts.length > 0 ? `Synced: ${parts.join(", ")}` : "Roadmap synced.",
          "success",
          4000
        )
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to sync roadmap with new documents."
      setUploadError(msg)
      showToastNotice(msg, "error", 7500)
    } finally {
      setIsSyncingRoadmap(false)
    }
  }, [activeGroup, isSyncingRoadmap, isGenerating, currentUser?.id, queryClient, showToastNotice])

  const handleGenerateFromActiveGroup = React.useCallback(async () => {
    if (!activeGroup || activeGroup.files.length === 0 || isGenerating) return
    const targetGroupId = activeGroup.id
    const courseName = activeGroup.name
    const filesSnapshot = activeGroup.files

    setUploadError(null)
    clearGroupProgressLocal(currentUser, targetGroupId)
    invalidateRoadmapCache(currentUser?.id, targetGroupId)
    clearWorkspaceCacheForGroup(currentUser?.id, targetGroupId)
    setIsGenerating(true)
    setPendingGeneratedRoadmap(null)
    setNodesGenProgress(null)
    setPipelineStage("analyzing")
    setPipelinePercent(10)
    setGeneratingLabel(
      `${filesSnapshot.length} PDF${filesSnapshot.length > 1 ? "s" : ""} → ${courseName}`
    )

    if (!isUuid(targetGroupId)) {
      window.setTimeout(() => {
        setPipelineStage("cow_check")
        setPipelinePercent(28)
      }, 500)
      window.setTimeout(() => {
        setPipelineStage("generating")
        setPipelinePercent(62)
      }, 1100)
      window.setTimeout(() => {
        setPipelineStage("grounding")
        setPipelinePercent(90)
      }, 1800)
      window.setTimeout(() => {
        const generatedRoadmap = buildTemplateRoadmapForCourse(
          courseName,
          filesSnapshot.map((f) => f.name)
        )
        setPipelineStage("done")
        setPipelinePercent(100)
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === targetGroupId ? { ...g, roadmap: generatedRoadmap } : g
          )
        )
        setIsGenerating(false)
        saveRoadmapState({
          roadmapFlowState: "ready",
          fileName: filesSnapshot[0]?.name || courseName,
          fileSize: filesSnapshot[0]?.sizeLabel || "2.4 MB",
        })
      }, 2400)
      return
    }

    const controller = new AbortController()
    pipelineAbortRef.current = controller
    let donePayload: RoadmapStreamEvent | null = null
    let streamError: string | null = null

    try {
      await generateGroupRoadmapStream(
        targetGroupId,
        (evt) => {
          if (evt.stage === "analyzing") {
            setPipelineStage("analyzing")
            setPipelinePercent(12)
          } else if (evt.stage === "cow_check") {
            setPipelineStage("cow_check")
            setPipelinePercent(20)
          } else if (evt.stage === "generating") {
            setPipelineStage("generating")
            const chars = Number(evt.chars || 0)
            setPipelinePercent(Math.min(44, 24 + Math.round(chars / 80)))
          } else if (evt.stage === "grounding") {
            setPipelineStage("grounding")
            const current = Number(evt.current || 0)
            const total = Number(evt.total || 0)
            const frac = total > 0 ? current / total : 0
            setPipelinePercent(Math.min(54, 45 + Math.round(frac * 9)))
          } else if (evt.stage === "generating_nodes") {
            setPipelineStage("generating_nodes")
            const completed = Number(evt.completed_nodes || 0)
            const total = Number(evt.total_nodes || 0)
            const readyTarget = Math.max(1, Number(evt.ready_target || Math.min(2, total || 2)))
            setNodesGenProgress({
              completed,
              total,
              readyTarget,
              currentNode: evt.current_node || evt.node_label,
            })
            const frac = Math.min(1, completed / readyTarget)
            setPipelinePercent(Math.min(95, 55 + Math.round(frac * 40)))
          } else if (evt.stage === "preparing_first_node") {
            setPipelineStage("preparing_first_node")
            const chars = Number(evt.chars || 0)
            setPipelinePercent(Math.min(98, 86 + Math.round(chars / 65)))
          } else if (evt.stage === "done") {
            donePayload = evt
            setPipelineStage("done")
            setPipelinePercent(100)
          } else if (evt.stage === "error") {
            streamError = evt.message || "Failed to generate Skill Tree."
          }
        },
        controller.signal
      )

      if (controller.signal.aborted) return
      if (streamError) {
        throw new Error(streamError)
      }
      if (!donePayload) {
        throw new Error("Stream ended before Skill Tree completed.")
      }

      const finalResult: RoadmapStreamEvent = donePayload
      const nodes = Array.isArray(finalResult.nodes) ? finalResult.nodes : []
      if (controller.signal.aborted) return

      setIsPipelineCompleting(true)

      const latestGroups = await listGroups().catch(() => null)
      if (controller.signal.aborted) return
      const refreshedGroup = latestGroups?.find((g) => g.id === targetGroupId)
      const nextRoadmap = {
        courseTitle: finalResult.courseTitle || courseName,
        nodes,
      }
      const totalNodesCount = Number(finalResult.totalNodes || nodes.length)
      const doneNodesCount = Number(finalResult.completedNodes || nodes.length)

      pendingAutoOpenCommitRef.current = () => {
        loadedRoadmapsRef.current.add(targetGroupId)
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === targetGroupId
              ? {
                  ...g,
                  files: refreshedGroup?.files || g.files,
                  roadmap: nextRoadmap,
                }
              : g
          )
        )
        setCachedRoadmap(currentUser?.id, targetGroupId, nextRoadmap)
        queryClient.invalidateQueries({ queryKey: ["documents"] })
        queryClient.invalidateQueries({ queryKey: ["courseGroups"] })
        queryClient.invalidateQueries({ queryKey: ["roadmap"] })
        setSelectedNodeId(null)
        saveRoadmapState({
          roadmapFlowState: "ready",
          fileName: filesSnapshot[0]?.name || courseName,
          fileSize: filesSnapshot[0]?.sizeLabel || "2.4 MB",
        })

        if (finalResult.backgroundGenerating && doneNodesCount < totalNodesCount) {
          setBgGenStatus({
            groupId: targetGroupId,
            completedNodes: doneNodesCount,
            totalNodes: totalNodesCount,
          })
        } else {
          setBgGenStatus(null)
        }

        if (finalResult.reused) {
          const reuseMode = finalResult.reuseMode || finalResult.reuse_mode || "semantic"
          const modeLabel = reuseMode === "exact_hash" ? "Exact Hash" : "Semantic Match"
          showToastNotice(`⚡ Reused roadmap via Copy-on-Write (${modeLabel})`)
        } else {
          showToastNotice("Roadmap is ready! You can start learning now.")
        }
        setPendingGeneratedRoadmap(null)
        setNodesGenProgress(null)
        setIsPipelineCompleting(false)
        setIsGenerating(false)
      }
      setReadyToCommitRoadmap(true)
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === "AbortError") return
      pendingAutoOpenCommitRef.current = null
      setReadyToCommitRoadmap(false)
      const rawErrMsg = String(
        err?.data?.detail || err?.data?.message || err?.message || "Failed to generate Skill Tree."
      )
      const cleanErrMsg = rawErrMsg.replace(/^422:\s*/i, "").trim()
      setUploadError(cleanErrMsg)
      showToastNotice(cleanErrMsg, "error", 7500)
      setIsPipelineCompleting(false)
      setIsGenerating(false)
    } finally {
      if (pipelineAbortRef.current === controller) {
        pipelineAbortRef.current = null
      }
    }
  }, [activeGroup, currentUser?.id, isGenerating, saveRoadmapState, showToastNotice, queryClient])

  React.useEffect(() => {
    if (!generatingNodeId) return
    const startedAt = Date.now()
    setNodeGenElapsedSec(0)
    const timer = window.setInterval(() => {
      setNodeGenElapsedSec(Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [generatingNodeId])

  const handleCancelNodeGeneration = React.useCallback(() => {
    nodeGenAbortRef.current?.abort()
    nodeGenAbortRef.current = null
    setGeneratingNodeId(null)
    setNodeGenPercent(0)
    setNodeGenChars(0)
    setNodeGenRagDetail("")
    showToastNotice("Task generation cancelled.")
  }, [showToastNotice])

  const handleEnterNodeWorkspace = React.useCallback(
    async (node: any, querySuffix: string = "") => {
      if (!node || generatingNodeId) return
      const needsLazyGen =
        isUuid(activeGroup?.id) &&
        (!Array.isArray(node.tasks) || node.tasks.length < 2)

      if (!needsLazyGen) {
        setEnteringNodeId(node.id)
        const groupHint = activeGroup?.id ? { g: activeGroup.id.slice(0, 8) } : undefined
        let baseHref = node.workspaceHref || buildWorkspaceUrl(node.id, "theory", groupHint)
        if (activeGroup?.id && !/[?&]g=/.test(baseHref)) {
          baseHref += `${baseHref.includes("?") ? "&" : "?"}g=${encodeURIComponent(activeGroup.id.slice(0, 8))}`
        }
        const suffix = querySuffix
          ? baseHref.includes("?")
            ? `&${querySuffix.replace(/^\?/, "")}`
            : `?${querySuffix.replace(/^\?/, "")}`
          : ""
        router.push(`${baseHref}${suffix}`)
        return
      }

      const targetGroupId = activeGroup!.id
      const controller = new AbortController()
      nodeGenAbortRef.current = controller

      setGeneratingNodeId(node.id)
      setNodeGenStage("retrieving")
      setNodeGenRagDetail("Searching relevant slide chunks...")
      setNodeGenChars(0)
      setNodeGenPercent(12)
      setUploadError(null)

      let donePayload: NodeTaskStreamEvent | null = null
      let streamError: string | null = null

      try {
        await generateNodeTasksStream(
          targetGroupId,
          node.id,
          (evt) => {
            if (evt.stage === "retrieving") {
              setNodeGenStage("retrieving")
              if (evt.detail) {
                setNodeGenRagDetail(evt.detail)
                setNodeGenPercent(28)
              } else {
                setNodeGenPercent(16)
              }
            } else if (evt.stage === "generating") {
              setNodeGenStage("generating")
              const chars = Number(evt.chars || 0)
              setNodeGenChars(chars)
              setNodeGenPercent(Math.min(84, 34 + Math.round(chars / 45)))
            } else if (evt.stage === "saving") {
              setNodeGenStage("saving")
              setNodeGenPercent(92)
            } else if (evt.stage === "done") {
              donePayload = evt
              setNodeGenStage("done")
              setNodeGenPercent(100)
            } else if (evt.stage === "error") {
              streamError = evt.message || "Failed to generate tasks for this node."
            }
          },
          controller.signal,
          false
        )

        if (controller.signal.aborted) return
        if (streamError) {
          throw new Error(streamError)
        }
        if (!donePayload) {
          throw new Error("Stream ended before lesson tasks finished.")
        }

        const finalEvt: NodeTaskStreamEvent = donePayload
        const generatedTasks = Array.isArray(finalEvt.tasks) ? finalEvt.tasks : []
        const nextGrounding = finalEvt.groundingStatus || node.groundingStatus || "ungrounded"

        if (!finalEvt.cached) {
          await new Promise((resolve) => window.setTimeout(resolve, 260))
          if (controller.signal.aborted) return
        }

        setCourseGroups((prev) =>
          prev.map((g) => {
            if (g.id !== targetGroupId || !g.roadmap) return g
            const nextNodes = g.roadmap.nodes.map((n: any) =>
              n.id === node.id
                ? {
                    ...n,
                    tasks: generatedTasks,
                    totalTasks: generatedTasks.length,
                    groundingStatus: nextGrounding,
                    hasGeneratedTasks:
                      generatedTasks.some((t: any) => t.type === "theory") ||
                      generatedTasks.length >= 1,
                  }
                : n
            )
            setCachedRoadmap(currentUser?.id, targetGroupId, {
              courseTitle: g.roadmap.courseTitle || g.name,
              nodes: nextNodes,
            })
            return {
              ...g,
              roadmap: {
                ...g.roadmap,
                nodes: nextNodes,
              },
            }
          })
        )

        const firstTask = generatedTasks[0] || "theory"
        const extraQuery = querySuffix
          ? `${querySuffix.replace(/^\?/, "")}&g=${encodeURIComponent(targetGroupId.slice(0, 8))}`
          : { g: targetGroupId.slice(0, 8) }
        router.push(buildWorkspaceUrl(node.id, firstTask, extraQuery))
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === "AbortError") return
        setUploadError(err?.message || "Failed to generate tasks for this node.")
      } finally {
        if (nodeGenAbortRef.current === controller) {
          nodeGenAbortRef.current = null
        }
        setGeneratingNodeId(null)
      }
    },
    [activeGroup, currentUser?.id, generatingNodeId, router]
  )

  const handleUploadFilesToActiveGroup = React.useCallback(
    async (fileList: FileList | File[], explicitRole?: RagFileRole) => {
      const files = Array.from(fileList).filter(
        (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
      )
      if (!files.length) {
        const msg = "Please select valid PDF files (.pdf)."
        setUploadError(msg)
        showToastNotice(msg, "error", 6500)
        return
      }
      setUploadError(null)

      let targetGroup = activeGroup
      if (!targetGroup) {
        if (courseGroups.length >= MAX_COURSE_GROUPS) {
          const msg = `Max ${MAX_COURSE_GROUPS}/${MAX_COURSE_GROUPS} course groups reached.`
          setUploadError(msg)
          showToastNotice(msg, "error", 6500)
          return
        }
        try {
          const courseName = cleanCourseNameFromFileName(files[0].name)
          targetGroup = await createGroup(courseName)
          setCourseGroups((prev) => [...prev, targetGroup!])
          setActiveGroupId(targetGroup.id)
          setCachedActiveGroupId(currentUser?.id, targetGroup.id)
          syncRoadmapUrl(targetGroup.id, nodeFilter)
        } catch (err: any) {
          const msg = err?.message || "Failed to create course group for upload."
          setUploadError(msg)
          showToastNotice(msg, "error", 7500)
          return
        }
      }

      if (!isUuid(targetGroup.id)) {
        const now = Date.now()
        const localFiles: RagFile[] = files.map((file, idx) => {
          const metrics = estimatePdfMetrics(file.size)
          return {
            id: `file-${now}-${idx}`,
            name: file.name,
            sizeLabel: formatPdfBytes(file.size),
            pages: metrics.pages,
            chunks: metrics.chunks,
            role: explicitRole || inferRoleFromFileName(file.name),
            pinnedNodeIds: [],
            status: "reading",
          }
        })
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === targetGroup!.id ? { ...g, files: [...g.files, ...localFiles] } : g
          )
        )
        scheduleFileIndexing(
          targetGroup.id,
          localFiles.map((f) => f.id)
        )
        return
      }

      const uploadedDocs: RagFile[] = []
      const total = files.length
      const isBatch = total > 1
      let completedCount = 0
      let cacheHitCount = 0
      const failedDetails: Array<{ name: string; reason: string }> = []

      setUploadProgress({ completed: 0, total, currentFile: files[0]?.name })

      try {
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i]
          setUploadProgress({ completed: completedCount, total, currentFile: file.name })
          try {
            const role = explicitRole || inferRoleFromFileName(file.name)
            const uploaded = await uploadGroupPdf(targetGroup.id, file, { role })
            uploadedFileCacheRef.current.set(uploaded.id, file)
            uploadedDocs.push(uploaded)
            setCourseGroups((prev) =>
              prev.map((g) =>
                g.id === targetGroup!.id ? { ...g, files: [...g.files, uploaded] } : g
              )
            )
            if (uploaded.status === "cached") {
              cacheHitCount += 1
              if (!isBatch) {
                showToastNotice(`Cache hit: "${uploaded.name}" (${uploaded.chunks} chunks).`)
              }
            }
          } catch (err: any) {
            const reason =
              (typeof err?.message === "string" && err.message.trim()) ||
              `Không thể tải lên "${file.name}". Vui lòng kiểm tra định dạng và nội dung tài liệu.`
            failedDetails.push({ name: file.name, reason })
            if (!isBatch) {
              setUploadError(reason)
              showToastNotice(reason, "error", 7500)
            }
          } finally {
            completedCount += 1
            setUploadProgress({
              completed: completedCount,
              total,
              currentFile: files[i + 1]?.name,
            })
          }
        }
      } finally {
        setUploadProgress(null)
        if (stageFileInputRef.current) {
          stageFileInputRef.current.value = ""
        }
      }

      if (isBatch) {
        const succeededCount = uploadedDocs.length
        if (failedDetails.length > 0) {
          const firstFailure = failedDetails[0]
          const summary =
            failedDetails.length === 1
              ? `Từ chối "${firstFailure.name}": ${firstFailure.reason}`
              : `Từ chối ${failedDetails.length}/${total} file (ví dụ "${firstFailure.name}"): ${firstFailure.reason}`
          setUploadError(summary)
          showToastNotice(summary, "error", 8000)
        } else if (cacheHitCount > 0) {
          showToastNotice(
            `Loaded ${succeededCount}/${total} files (${cacheHitCount} instant cache ${
              cacheHitCount === 1 ? "hit" : "hits"
            })`
          )
        } else {
          showToastNotice(`Loaded ${succeededCount}/${total} files`)
        }
      }

      const pinnedLectureFiles = uploadedDocs.filter(
        (f) => f.role === "lecture" && Array.isArray(f.pinnedNodeIds) && f.pinnedNodeIds.length > 0
      )
      if (pinnedLectureFiles.length > 0 && targetGroup.roadmap?.nodes) {
        const pinnedTargetIds = new Set(pinnedLectureFiles.flatMap((f) => f.pinnedNodeIds || []))
        const affectedIds = targetGroup.roadmap.nodes
          .filter((node: any) => {
            if (!pinnedTargetIds.has(node.id)) return false
            const hasTasks =
              (Array.isArray(node.tasks) && node.tasks.length > 0) ||
              Number(node.totalTasks || 0) > 0 ||
              Boolean(node.hasGeneratedTasks)
            return hasTasks && node.status !== "locked"
          })
          .map((n: any) => n.id)
        if (affectedIds.length > 0) {
          setUpdatedNodesByGroup((prev) => ({
            ...prev,
            [targetGroup!.id]: Array.from(
              new Set([...(prev[targetGroup!.id] || []), ...affectedIds])
            ),
          }))
        }
      }
    },
    [activeGroup, courseGroups.length, scheduleFileIndexing, showToastNotice]
  )

  const handleUploadSlideForNode = React.useCallback(
    async (nodeId: string, fileList: FileList | File[]) => {
      if (!activeGroup) return
      const files = Array.from(fileList).filter(
        (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
      )
      if (!files.length) return

      let uploadedAny = false
      if (isUuid(activeGroup.id)) {
        for (const file of files) {
          try {
            const uploaded = await uploadGroupPdf(activeGroup.id, file, {
              role: "lecture",
              pinnedNodeIds: [nodeId],
            })
            uploadedAny = true
            setCourseGroups((prev) =>
              prev.map((g) =>
                g.id === activeGroup.id ? { ...g, files: [...g.files, uploaded] } : g
              )
            )
          } catch (err: any) {
            const reason =
              (typeof err?.message === "string" && err.message.trim()) ||
              `Failed to upload "${file.name}".`
            setUploadError(reason)
            showToastNotice(reason, "error", 7500)
          }
        }
      } else {
        uploadedAny = true
        const now = Date.now()
        const pinnedFiles: RagFile[] = files.map((file, idx) => {
          const metrics = estimatePdfMetrics(file.size)
          return {
            id: `file-pin-${now}-${idx}`,
            name: file.name,
            sizeLabel: formatPdfBytes(file.size),
            pages: metrics.pages,
            chunks: metrics.chunks,
            role: "lecture",
            pinnedNodeIds: [nodeId],
            status: "reading",
          }
        })
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === activeGroup.id
              ? { ...g, files: [...g.files, ...pinnedFiles] }
              : g
          )
        )
        scheduleFileIndexing(
          activeGroup.id,
          pinnedFiles.map((f) => f.id)
        )
      }

      if (uploadedAny) {
        const node = mergedActiveNodes.find((n: any) => n.id === nodeId)
        showToastNotice(`Pinned "${files[0].name}" to ${node?.label || nodeId}.`)
      }
    },
    [activeGroup, mergedActiveNodes, scheduleFileIndexing, showToastNotice]
  )

  const handleToggleFileRole = React.useCallback(
    async (fileId: string) => {
      if (!activeGroupId || !activeGroup) return
      const target = activeGroup.files.find((f) => f.id === fileId)
      if (!target) return
      const nextRole: RagFileRole = target.role === "syllabus" ? "lecture" : "syllabus"

      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === activeGroupId
            ? {
                ...g,
                files: g.files.map((f) =>
                  f.id === fileId ? { ...f, role: nextRole } : f
                ),
              }
            : g
        )
      )

      if (isUuid(activeGroupId) && isUuid(fileId)) {
        setTogglingRoleFileIds((prev) => new Set(prev).add(fileId))
        try {
          await updateGroupDocument(activeGroupId, fileId, { role: nextRole })
        } catch (err: any) {
          setUploadError(err?.message || "Failed to update document role.")
        } finally {
          setTogglingRoleFileIds((prev) => {
            const next = new Set(prev)
            next.delete(fileId)
            return next
          })
        }
      }
    },
    [activeGroupId, activeGroup]
  )

  const handleUpdateFilePins = React.useCallback(
    async (fileId: string, nextPinnedIds: string[]) => {
      if (!activeGroupId) return
      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === activeGroupId
            ? {
                ...g,
                files: g.files.map((f) =>
                  f.id === fileId
                    ? {
                        ...f,
                        pinnedNodeIds: nextPinnedIds,
                        role: nextPinnedIds.length > 0 ? "lecture" : f.role,
                      }
                    : f
                ),
              }
            : g
        )
      )
      if (isUuid(activeGroupId) && isUuid(fileId)) {
        pinFileToNodes(activeGroupId, fileId, nextPinnedIds).catch((err: any) => {
          setUploadError(err?.message || "Failed to update pinned nodes.")
        })
      }
      const targetNodes = activeGroup?.roadmap?.nodes || []
      const eligiblePinnedIds = nextPinnedIds.filter((nid) => {
        const node = targetNodes.find((n: any) => n.id === nid)
        if (!node || node.status === "locked") return false
        return (
          (Array.isArray(node.tasks) && node.tasks.length > 0) ||
          Number(node.totalTasks || 0) > 0 ||
          Boolean(node.hasGeneratedTasks)
        )
      })
      setUpdatedNodesByGroup((prev) => ({
        ...prev,
        [activeGroupId]: eligiblePinnedIds,
      }))
    },
    [activeGroupId, activeGroup?.roadmap?.nodes]
  )

  const handleLinkExistingFileToNode = React.useCallback(
    (fileId: string, nodeId: string) => {
      if (!activeGroup) return
      const targetFile = activeGroup.files.find((f) => f.id === fileId)
      if (!targetFile) return
      const nextPins = Array.from(new Set([...targetFile.pinnedNodeIds, nodeId]))
      handleUpdateFilePins(fileId, nextPins)
      showToastNotice(`Linked "${targetFile.name}" to this node.`)
    },
    [activeGroup, handleUpdateFilePins, showToastNotice]
  )

  const handleDeleteFile = React.useCallback(
    async (fileId: string) => {
      if (!activeGroupId || deletingFileIds.has(fileId)) return
      setDeletingFileIds((prev) => new Set(prev).add(fileId))
      try {
        if (isUuid(activeGroupId) && isUuid(fileId)) {
          await deleteGroupDocument(activeGroupId, fileId)
        }
        uploadedFileCacheRef.current.delete(fileId)
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === activeGroupId
              ? { ...g, files: g.files.filter((f) => f.id !== fileId) }
              : g
          )
        )
      } catch (err: any) {
        setUploadError(err?.message || "Failed to delete document.")
      } finally {
        setDeletingFileIds((prev) => {
          const next = new Set(prev)
          next.delete(fileId)
          return next
        })
      }
    },
    [activeGroupId, deletingFileIds]
  )

  const executeRetryFileInPlace = React.useCallback(
    async (groupId: string, fileId: string, file?: File) => {
      if (retryingFileIds.has(fileId)) return
      setUploadError(null)
      setRetryingFileIds((prev) => {
        const next = new Set(prev)
        next.add(fileId)
        return next
      })
      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? {
                ...g,
                files: g.files.map((f) =>
                  f.id === fileId
                    ? {
                        ...f,
                        status: "indexing",
                        stage: "queued",
                        processedChunks: 0,
                        totalChunks: 0,
                        errorMessage: null,
                      }
                    : f
                ),
              }
            : g
        )
      )

      try {
        const updated = await retryGroupDocument(groupId, fileId, file)
        if (file) {
          uploadedFileCacheRef.current.set(fileId, file)
        }
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === groupId
              ? {
                  ...g,
                  files: g.files.map((f) =>
                    f.id === fileId
                      ? {
                          ...f,
                          ...updated,
                          stage: updated.status === "indexing" ? "queued" : "done",
                          processedChunks: updated.status === "indexing" ? 0 : updated.chunks,
                          totalChunks: updated.status === "indexing" ? 0 : updated.chunks,
                          errorMessage: null,
                        }
                      : f
                  ),
                }
              : g
          )
        )
      } catch (err: any) {
        const errCode = err?.data?.details?.code
        if (errCode === "REUPLOAD_REQUIRED" && !file) {
          setCourseGroups((prev) =>
            prev.map((g) =>
              g.id === groupId
                ? {
                    ...g,
                    files: g.files.map((f) =>
                      f.id === fileId
                        ? {
                            ...f,
                            status: "error",
                            stage: "error",
                            errorMessage:
                              err?.message || "Please re-select the PDF file to retry.",
                          }
                        : f
                    ),
                  }
                : g
            )
          )
          pendingRetryDocIdRef.current = fileId
          retryFileInputRef.current?.click()
        } else {
          const message = err?.message || "Failed to retry document indexing."
          setUploadError(message)
          showToastNotice(message, "error", 7500)
          setCourseGroups((prev) =>
            prev.map((g) =>
              g.id === groupId
                ? {
                    ...g,
                    files: g.files.map((f) =>
                      f.id === fileId
                        ? { ...f, status: "error", stage: "error", errorMessage: message }
                        : f
                    ),
                  }
                : g
            )
          )
        }
      } finally {
        setRetryingFileIds((prev) => {
          const next = new Set(prev)
          next.delete(fileId)
          return next
        })
      }
    },
    [retryingFileIds, showToastNotice]
  )

  const handleRetryFile = React.useCallback(
    async (fileId: string) => {
      if (!activeGroupId || !activeGroup) return
      if (retryingFileIds.has(fileId)) return
      const target = activeGroup.files.find((f) => f.id === fileId)
      if (!target) return

      if (!isUuid(activeGroupId) || !isUuid(fileId)) {
        setCourseGroups((prev) =>
          prev.map((g) =>
            g.id === activeGroupId
              ? {
                  ...g,
                  files: g.files.map((f) =>
                    f.id === fileId
                      ? { ...f, status: "reading", stage: "queued", errorMessage: null }
                      : f
                  ),
                }
              : g
          )
        )
        scheduleFileIndexing(activeGroupId, [fileId])
        return
      }

      const cachedFile = uploadedFileCacheRef.current.get(fileId)
      await executeRetryFileInPlace(activeGroupId, fileId, cachedFile)
    },
    [activeGroupId, activeGroup, retryingFileIds, scheduleFileIndexing, executeRetryFileInPlace]
  )

  const handleSelectCanvasNode = React.useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId)
  }, [])

  const handleResetActiveGroup = async () => {
    if (!activeGroupId || isResettingGroup) return
    const targetGroupId = activeGroupId
    setIsResettingGroup(true)
    try {
      clearGroupProgressLocal(currentUser, targetGroupId)
      invalidateRoadmapCache(currentUser?.id, targetGroupId)
      clearWorkspaceCacheForGroup(currentUser?.id, targetGroupId)
      loadedRoadmapsRef.current.delete(targetGroupId)
      if (isUuid(targetGroupId)) {
        await resetGroupRoadmap(targetGroupId)
      }
      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === targetGroupId ? { ...g, files: [], roadmap: null } : g
        )
      )
      setSelectedNodeId(null)
      setUpdatedNodesByGroup((prev) => ({ ...prev, [targetGroupId]: [] }))
    } catch (err: any) {
      setUploadError(err?.message || "Failed to reset course group.")
    } finally {
      setIsResettingGroup(false)
    }
  }

  const completionPercent = isGeneratedReady ? (roadmapData?.completionPercent ?? 0) : 0
  const unlockedCount = isGeneratedReady ? (roadmapData?.unlockedCount ?? 0) : 0
  const totalCount = isGeneratedReady ? (roadmapData?.totalCount ?? 0) : 0

  if (isInitializing || !isAuthenticated) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-surface-secondary font-mono text-xs text-cyan">
        Verifying session...
      </div>
    )
  }

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-background p-2.5 font-sans text-text-secondary selection:bg-primary/30 selection:text-text-primary md:p-3">
      <input
        ref={retryFileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const picked = e.target.files?.[0]
          const targetDocId = pendingRetryDocIdRef.current
          pendingRetryDocIdRef.current = null
          e.target.value = ""
          if (picked && targetDocId && activeGroupId) {
            void executeRetryFileInPlace(activeGroupId, targetDocId, picked)
          }
        }}
        className="hidden"
      />
      <main className="relative z-10 grid h-full min-h-0 w-full flex-1 grid-cols-1 gap-2.5 lg:grid-cols-12 overflow-hidden">
        <section className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-sm lg:col-span-8 xl:col-span-9">
          <div className="grid h-13 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3 border-b border-border-subtle bg-surface px-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5 justify-self-start">
              <Link
                href={ROADMAP_LINKS.brand}
                title="OffByOne"
                aria-label="OffByOne Home"
                className="group flex shrink-0 items-center transition-opacity hover:opacity-95"
              >
                <BrandLogo size="sm" showWordmark priority />
              </Link>

              <div className="hidden h-5 w-px shrink-0 border-l border-border-subtle dark:border-white/15 md:block" />

              <span className="hidden shrink-0 whitespace-nowrap font-mono text-xs font-bold tracking-wider text-text-primary uppercase md:inline">
                Learning Roadmap
              </span>
            </div>

            <div className="flex items-center justify-center justify-self-center">
              <CourseGroupSwitcher
                groups={courseGroups}
                activeGroupId={activeGroupId}
                isCreatingGroup={isCreatingGroup}
                deletingGroupId={deletingGroupId}
                onSelectGroup={handleSelectGroup}
                onCreateGroup={handleCreateGroup}
                onRenameGroup={handleRenameGroup}
                onDeleteGroup={handleDeleteGroup}
              />
            </div>

            <div className="flex shrink-0 items-center gap-2 justify-self-end">
              {(currentUser?.role === "admin" || currentUser?.role === "tutor") && (
                <Link
                  href="/admin"
                  className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-[#bb9af7]/40 bg-[#bb9af7]/10 px-2.5 py-1 text-xs font-semibold text-[#bb9af7] transition-all hover:bg-[#bb9af7]/20 hover:border-[#bb9af7]/60 shadow-sm"
                  title="Open Admin Console"
                >
                  <Terminal className="size-3.5 text-[#bb9af7]" />
                  <span className="hidden md:inline">Admin</span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => resetOnboardingTour(currentUser?.id)}
                title="Replay Quick Guide"
                aria-label="Replay Quick Guide"
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#D1D8E3] bg-[#FFFFFF] text-[#4B5563] hover:border-[#4F46E5]/50 hover:text-[#4F46E5] dark:border-[#292e42] dark:bg-[#1a1b26] dark:text-[#787c99] dark:hover:border-indigo-400/50 dark:hover:text-indigo-300 transition-colors"
              >
                <HelpCircle className="size-4" />
              </button>
              <ThemeToggleButton />
              <UserProfileMenu compact />
            </div>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden bg-[#EEF1F6] dark:bg-[#0E1320] select-none">
            {isGeneratedReady && groundedNodes.length > 0 && (
              <div
                role="tablist"
                aria-label="Filter roadmap nodes by difficulty"
                className="absolute top-3 left-3 z-20 inline-flex max-w-[calc(100%-1.5rem)] items-center gap-0.5 overflow-x-auto rounded-xl border border-[#CBD5E1]/90 bg-[#FFFFFF]/88 p-1 shadow-md backdrop-blur-md dark:border-[#292e42]/90 dark:bg-[#161925]/85"
              >
                {(
                  [
                    { key: "all", label: "All" },
                    { key: "beginner", label: "Beginner" },
                    { key: "intermediate", label: "Intermediate" },
                    { key: "advanced", label: "Advanced" },
                  ] as const
                ).map((item) => {
                  const count = difficultyCounts[item.key]
                  const isActive = difficultyFilter === item.key
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() =>
                        setDifficultyFilter((prev) =>
                          prev === item.key && item.key !== "all" ? "all" : item.key
                        )
                      }
                      className={`shrink-0 whitespace-nowrap cursor-pointer rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition-all duration-150 ${
                        isActive
                          ? "bg-[#4F46E5] text-white shadow-xs dark:bg-[#24283b] dark:text-[#7dcfff]"
                          : "text-text-secondary hover:text-text-primary"
                      }`}
                    >
                      {item.label} ({count})
                    </button>
                  )
                })}
              </div>
            )}
            {isGeneratedReady &&
              bgGenStatus &&
              bgGenStatus.groupId === activeGroupId &&
              bgGenStatus.completedNodes < bgGenStatus.totalNodes && (
                <div className="pointer-events-none absolute top-3 right-3 z-20">
                  <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-indigo-500/35 bg-[#FFFFFF]/92 px-3 py-1.5 font-mono text-[11px] font-semibold text-[#4F46E5] shadow-md backdrop-blur-md dark:border-[#7aa2f7]/35 dark:bg-[#161925]/90 dark:text-[#7aa2f7]">
                    <Loader2 className="size-3.5 animate-spin shrink-0" />
                    <span className="whitespace-nowrap">
                      Generating lessons: {bgGenStatus.completedNodes}/{bgGenStatus.totalNodes} nodes
                    </span>
                  </div>
                </div>
              )}

            {isGeneratedReady && (outdatedNodes.length > 0 || batchSyncProgress !== null) && (
              <div className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2">
                <button
                  type="button"
                  disabled={batchSyncProgress !== null || isGenerating}
                  onClick={handleSyncAllOutdatedNodes}
                  className="pointer-events-auto inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#bb9af7]/55 bg-[#FFFFFF]/95 px-3.5 py-1.5 font-mono text-xs font-semibold text-[#7c3aed] shadow-lg backdrop-blur-md transition-all hover:border-[#bb9af7] hover:bg-[#F5F3FF] disabled:cursor-not-allowed disabled:opacity-75 dark:bg-[#1a1b26]/95 dark:text-[#bb9af7] dark:hover:bg-[#24283b]"
                  title="Refresh all nodes with new slides sequentially"
                >
                  <RefreshCw
                    className={`size-3.5 shrink-0 ${batchSyncProgress ? "animate-spin" : ""}`}
                  />
                  <span>
                    {batchSyncProgress
                      ? `Syncing (${batchSyncProgress.done}/${batchSyncProgress.total})...`
                      : `Sync Updates (${outdatedNodes.length})`}
                  </span>
                </button>
              </div>
            )}

            {isGeneratedReady && groundedNodes.length > 0 ? (
              <RoadmapCanvas
                roadmapNodes={groundedNodes}
                activeGroupId={activeGroupId}
                selectedNodeId={selectedNodeId}
                difficultyFilter={difficultyFilter}
                onSelectNode={handleSelectCanvasNode}
                onDeselectNode={handleDeselectNode}
              />
            ) : (
              <div className="pointer-events-none absolute inset-0 select-none overflow-hidden">
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-[radial-gradient(#292e42_1.25px,transparent_1.25px)] [background-size:20px_20px] [mask-image:radial-gradient(ellipse_75%_70%_at_50%_50%,#000_40%,transparent_100%)] opacity-80"
                />
                <svg
                  viewBox="0 0 1000 460"
                  className="absolute inset-0 size-full opacity-35"
                  preserveAspectRatio="xMidYMid meet"
                  aria-hidden="true"
                >
                  <g stroke="#292e42" strokeWidth="1.5" strokeDasharray="4 4" fill="none">
                    <path d="M 132 230 C 185 230, 215 130, 268 130" />
                    <path d="M 132 230 L 268 230" />
                    <path d="M 132 230 C 185 230, 215 330, 268 330" />
                    <path d="M 312 130 L 468 130" />
                    <path d="M 312 230 L 468 230" />
                    <path d="M 312 330 L 468 330" />
                    <path d="M 512 130 C 565 130, 595 180, 668 180" />
                    <path d="M 512 230 C 565 230, 595 180, 668 180" />
                    <path d="M 512 230 C 565 230, 595 280, 668 280" />
                    <path d="M 512 330 C 565 330, 595 280, 668 280" />
                    <path d="M 712 180 C 765 180, 795 230, 868 230" />
                    <path d="M 712 280 C 765 280, 795 230, 868 230" />
                  </g>
                  {[
                    { cx: 110, cy: 230 },
                    { cx: 290, cy: 130 },
                    { cx: 290, cy: 230 },
                    { cx: 290, cy: 330 },
                    { cx: 490, cy: 130 },
                    { cx: 490, cy: 230 },
                    { cx: 490, cy: 330 },
                    { cx: 690, cy: 180 },
                    { cx: 690, cy: 280 },
                    { cx: 890, cy: 230 },
                  ].map((node, i) => (
                    <g key={i}>
                      <circle
                        cx={node.cx}
                        cy={node.cy}
                        r="22"
                        fill="#1a1b26"
                        fillOpacity="0.3"
                        stroke="#292e42"
                        strokeOpacity="0.6"
                        strokeWidth="1.5"
                      />
                      <circle cx={node.cx} cy={node.cy} r="3.5" fill="#3b4261" fillOpacity="0.8" />
                    </g>
                  ))}
                </svg>
              </div>
            )}

            {isProgressLoaded && !isGenerating && !isGeneratedReady && (
              <div className="absolute top-1/2 left-1/2 z-20 w-[92%] max-w-lg -translate-x-1/2 -translate-y-1/2">
                <input
                  ref={stageFileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,application/pdf"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      handleUploadFilesToActiveGroup(e.target.files)
                    }
                    e.target.value = ""
                  }}
                  className="hidden"
                />

                <div className="w-full rounded-2xl border border-[#D1D8E3] bg-[#FFFFFF] p-3 shadow-xl dark:border-[#292e42] dark:bg-[#16161e]">
                  {isLoadingGroups || isLoadingRoadmap ? (
                    <div className="rounded-xl border border-[#D1D8E3] dark:border-[#292e42] bg-[#F8FAFC] dark:bg-[#1a1b26] p-5 space-y-3 animate-pulse">
                      <div className="h-4 w-44 rounded bg-[#E2E8F0] dark:bg-[#24283b]" />
                      <div className="h-3 w-64 rounded bg-[#E2E8F0] dark:bg-[#24283b]" />
                      <div className="space-y-2 pt-2">
                        <div className="h-12 w-full rounded-lg bg-[#E2E8F0] dark:bg-[#24283b]" />
                        <div className="h-12 w-full rounded-lg bg-[#E2E8F0] dark:bg-[#24283b]" />
                      </div>
                    </div>
                  ) : (activeGroup?.files.length || 0) === 0 ? (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault()
                        setIsDraggingFile(true)
                      }}
                      onDragLeave={() => setIsDraggingFile(false)}
                      onDrop={(e) => {
                        e.preventDefault()
                        setIsDraggingFile(false)
                        if (e.dataTransfer.files?.length) {
                          handleUploadFilesToActiveGroup(e.dataTransfer.files)
                        }
                      }}
                      onClick={() => stageFileInputRef.current?.click()}
                      className={`flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
                        isDraggingFile
                          ? "border-[#4F46E5] bg-[#EEF2FF] dark:border-[#7aa2f7] dark:bg-[#7aa2f7]/10"
                          : "border-[#94A3B8] bg-[#E4E9F2] hover:border-[#4F46E5] hover:bg-[#DDE4EE] dark:border-[#3b4261] dark:bg-[#1a1b26]/70 dark:hover:border-[#7aa2f7]/60 dark:hover:bg-[#1a1b26]"
                      }`}
                    >
                      <div className="mb-4 flex size-11 items-center justify-center rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] dark:border-[#7aa2f7]/25 dark:bg-[#7aa2f7]/10 dark:text-[#7aa2f7]">
                        <CloudUpload className="size-5.5 stroke-[1.75]" />
                      </div>

                      {activeGroup && (
                        <span className="mb-2 rounded-md border border-[#bb9af7]/40 bg-[#bb9af7]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#7c3aed] dark:text-[#bb9af7]">
                          Course Group: {activeGroup.name}
                        </span>
                      )}

                      <h2 className="mb-1.5 text-base font-bold text-[#111827] dark:text-[#c0caf5] tracking-tight">
                        Generate Your Interactive Skill Tree
                      </h2>

                      <p
                        className={`max-w-sm text-xs leading-relaxed text-[#4B5563] dark:text-[#787c99] ${
                          courseGroups.length === 0 ? "mb-2" : "mb-5"
                        }`}
                      >
                        Upload your syllabus &amp; lecture PDFs to build an interactive skill tree.
                      </p>

                      {courseGroups.length === 0 && (
                        <p className="mb-5 max-w-md text-xs leading-relaxed text-slate-400">
                          Tip: Uploading PDFs will automatically create your first course, or click &ldquo;+ New Course&rdquo; above.
                        </p>
                      )}

                      <button
                        type="button"
                        data-tour="pdf-upload"
                        onClick={(e) => {
                          e.stopPropagation()
                          stageFileInputRef.current?.click()
                        }}
                        className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-5 py-2 text-xs font-semibold whitespace-nowrap text-white shadow-sm transition-colors dark:bg-[#7aa2f7] dark:hover:bg-[#89b4fa] dark:text-[#16161e]"
                      >
                        <CloudUpload className="size-3.5 stroke-[2]" />
                        <span>Choose Syllabus / Lecture PDFs</span>
                      </button>

                      <p className="mt-3 text-xs text-slate-400/70">
                        Academic PDFs only • Original files stay private.
                      </p>

                      {uploadError && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-4 flex w-full items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-left text-xs leading-relaxed text-rose-600 dark:text-rose-200"
                        >
                          <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-500 dark:text-rose-400" />
                          <span className="flex-1">{uploadError}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault()
                        setIsDraggingFile(true)
                      }}
                      onDragLeave={() => setIsDraggingFile(false)}
                      onDrop={(e) => {
                        e.preventDefault()
                        setIsDraggingFile(false)
                        if (e.dataTransfer.files?.length) {
                          handleUploadFilesToActiveGroup(e.dataTransfer.files)
                        }
                      }}
                      className={`rounded-xl border p-4 transition-colors ${
                        isDraggingFile
                          ? "border-[#7aa2f7] bg-[#7aa2f7]/10"
                          : "border-[#D1D8E3] dark:border-[#292e42] bg-[#F8FAFC] dark:bg-[#1a1b26]"
                      }`}
                    >
                      <div className="mb-3 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-[#111827] dark:text-[#c0caf5]">
                            Course Documents ({activeGroup?.files.length || 0})
                          </h2>
                          <p className="text-[11px] text-[#4B5563] dark:text-[#787c99]">
                            Click role badge to switch between Syllabus and Lecture before generating.
                          </p>
                        </div>
                        {(isAnyFileChunking || (hadPreprocessActivity && uploadSmooth.isFinished)) && (
                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                              isAnyFileChunking
                                ? "border-[#4F46E5]/30 bg-[#EEF2FF] text-[#4F46E5] dark:border-[#7aa2f7]/35 dark:bg-[#7aa2f7]/15 dark:text-[#7aa2f7]"
                                : "border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                            }`}
                          >
                            {isAnyFileChunking ? (
                              <Loader2 className="size-3 animate-spin shrink-0" />
                            ) : (
                              <CheckCircle2 className="size-3 shrink-0" />
                            )}
                            <span>
                              {isAnyFileChunking
                                ? `Processing ${preprocessCurrentIndex}/${preprocessTotalFiles} ${preprocessTotalFiles === 1 ? "file" : "files"}...`
                                : `Completed ${readyFilesCount}/${activeFiles.length} ${activeFiles.length === 1 ? "file" : "files"}`}
                            </span>
                          </span>
                        )}
                      </div>

                      {(isAnyFileChunking || (hadPreprocessActivity && activeFiles.length > 0)) && (
                        <div className="mb-3 space-y-1.5 rounded-lg border border-[#4F46E5]/25 bg-[#EEF2FF]/60 px-3 py-2.5 dark:border-[#7aa2f7]/25 dark:bg-[#131726]">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="min-w-0 truncate font-mono text-[#374151] dark:text-[#c0caf5]">
                              {isAnyFileChunking
                                ? activeChunkingFileName
                                  ? `Processing ${preprocessCurrentIndex}/${preprocessTotalFiles} ${preprocessTotalFiles === 1 ? "file" : "files"} · ${activeChunkingFileName}`
                                  : `Processing ${preprocessCurrentIndex}/${preprocessTotalFiles} ${preprocessTotalFiles === 1 ? "file" : "files"}...`
                                : `Completed ${readyFilesCount}/${activeFiles.length} ${activeFiles.length === 1 ? "file" : "files"} in ${uploadSmooth.elapsedSec.toFixed(1)}s`}
                            </span>
                            <div className="flex shrink-0 items-center gap-2 font-mono text-[10.5px] tabular-nums">
                              <span className="text-[#6B7280] dark:text-[#787c99]">
                                Elapsed: {uploadSmooth.elapsedSec.toFixed(1)}s
                              </span>
                              <span className="font-bold text-[#4F46E5] dark:text-[#7aa2f7]">
                                {overallIngestionPercent}%
                              </span>
                            </div>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#CBD5E1]/70 dark:bg-[#24283b]">
                            <div
                              className={`relative h-full overflow-hidden rounded-full transition-all duration-500 ease-out ${
                                !isAnyFileChunking && overallIngestionPercent >= 100
                                  ? "bg-emerald-500 dark:bg-emerald-400"
                                  : "bg-gradient-to-r from-[#4F46E5] to-[#7c3aed] dark:from-[#7aa2f7] dark:to-[#bb9af7]"
                              }`}
                              style={{
                                width: `${Math.max(2, Math.min(100, overallIngestionPercent))}%`,
                              }}
                            >
                              {isAnyFileChunking && <span className="progress-bar-shimmer" />}
                            </div>
                          </div>
                        </div>
                      )}

                      {(() => {
                        const stageIngestionEta = getIngestionEtaSummary(activeGroup?.files || [], {
                          elapsedSec: uploadSmooth.elapsedSec,
                          completedCount: preprocessCompletedFiles,
                        })
                        if (!stageIngestionEta) return null
                        return (
                          <div
                            className={`mb-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
                              stageIngestionEta.isCacheHit
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-indigo-500/30 bg-indigo-500/10 text-indigo-800 dark:text-indigo-200"
                            }`}
                          >
                            {stageIngestionEta.isCacheHit ? (
                              <Zap className="mt-0.5 size-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
                            ) : (
                              <Clock className="mt-0.5 size-3.5 shrink-0 text-indigo-500 dark:text-cyan-400" />
                            )}
                            <span>
                              {stageIngestionEta.isCacheHit ? (
                                "Matched pre-seeded chunks — finishing up in a few seconds!"
                              ) : (
                                <>
                                  <strong className="font-semibold">
                                    Estimated time: {stageIngestionEta.etaLabel}.
                                  </strong>{" "}
                                  Keep this tab open — you can safely switch tabs and check back shortly.
                                </>
                              )}
                            </span>
                          </div>
                        )
                      })()}

                      <div className="max-h-[210px] space-y-2 overflow-y-auto pr-1 custom-description-scrollbar">
                        {(activeGroup?.files || []).map((item) => {
                          const isSyllabus = item.role === "syllabus"
                          const isInProgress =
                            item.status === "indexing" || item.status === "reading"
                          const progressMeta = isInProgress ? getFileProgressDisplay(item) : null
                          return (
                            <div
                              key={item.id}
                              className="rounded-lg border border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e] px-3 py-2 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <FileText className="size-4 shrink-0 text-[#4F46E5] dark:text-[#7aa2f7]" />
                                  <div className="min-w-0">
                                    <span className="block truncate text-xs font-semibold text-[#111827] dark:text-[#c0caf5]">
                                      {item.name}
                                    </span>
                                    <div className="flex items-center gap-2 font-mono text-[10px] text-[#4B5563] dark:text-[#565f89]">
                                      <span className="shrink-0">
                                        {item.sizeLabel}
                                        {item.pages > 0 ? ` • ${item.pages} pages` : ""}
                                      </span>
                                      {progressMeta ? (
                                        item.stage === "queued" ? (
                                          <span className="truncate text-[#64748B] dark:text-[#787c99]">
                                            {progressMeta.label}
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1 text-[#bb9af7] truncate">
                                            <Loader2 className="size-2.5 animate-spin shrink-0" />
                                            <span className="truncate">{progressMeta.label}</span>
                                          </span>
                                        )
                                      ) : item.status === "cached" ? (
                                        <span
                                          title="Loaded instantly from existing vectors"
                                          className="inline-flex items-center gap-1 font-semibold text-emerald-400"
                                        >
                                          <span>• {item.chunks} chunks</span>
                                          <span className="text-[#2ac3de] dark:text-[#7dcfff]">
                                            ⚡ Instant
                                          </span>
                                        </span>
                                      ) : item.status === "error" ? (
                                        <span className="font-semibold text-red-400">Error</span>
                                      ) : (
                                        <span className="font-semibold text-emerald-400">
                                          • {item.chunks} chunks
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  <ActionButton
                                    isLoading={togglingRoleFileIds.has(item.id)}
                                    loadingText="Updating..."
                                    spinnerClassName="size-2.5"
                                    onClick={() => handleToggleFileRole(item.id)}
                                    className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase transition-colors ${
                                      isSyllabus
                                        ? "border-[#bb9af7]/50 bg-[#bb9af7]/15 text-[#7c3aed] dark:text-[#bb9af7]"
                                        : "border-[#7aa2f7]/50 bg-[#7aa2f7]/15 text-[#1d4ed8] dark:text-[#7aa2f7]"
                                    }`}
                                  >
                                    <span>{isSyllabus ? "Syllabus" : "Lecture"}</span>
                                  </ActionButton>
                                  <ActionButton
                                    isLoading={deletingFileIds.has(item.id)}
                                    loadingText=""
                                    icon={<X className="size-3.5" />}
                                    spinnerClassName="size-3.5"
                                    onClick={() => handleDeleteFile(item.id)}
                                    aria-label={`Remove ${item.name}`}
                                    className="inline-flex cursor-pointer items-center justify-center rounded p-1 text-[#4B5563] dark:text-[#565f89] hover:bg-red-500/15 hover:text-red-400"
                                  />
                                </div>
                              </div>

                              <FileProgressBar file={item} />

                              {item.status === "error" && (
                                <div className="flex items-start justify-between gap-2 rounded-md border border-red-500/25 bg-red-500/10 px-2 py-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedErrorIds((prev) => ({
                                        ...prev,
                                        [item.id]: !prev[item.id],
                                      }))
                                    }
                                    title={item.errorMessage || "Indexing failed"}
                                    className={`min-w-0 flex-1 cursor-pointer text-left font-mono text-[10px] text-red-400 hover:text-red-300 ${
                                      expandedErrorIds[item.id]
                                        ? "whitespace-pre-wrap break-all"
                                        : "truncate"
                                    }`}
                                  >
                                    {item.errorMessage || "Embedding failed (check Ollama)."}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={retryingFileIds.has(item.id)}
                                    onClick={() => handleRetryFile(item.id)}
                                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-red-300 hover:bg-red-500/30 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                                  >
                                    {retryingFileIds.has(item.id) ? (
                                      <Loader2 className="size-2.5 animate-spin" />
                                    ) : (
                                      <RotateCcw className="size-2.5" />
                                    )}
                                    Retry
                                  </button>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>

                      {uploadError && (
                        <p className="mt-2 text-[11px] font-semibold text-red-400">
                          {uploadError}
                        </p>
                      )}

                      <div className="mt-4 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={isUploadingBatch || isGenerating}
                          onClick={() => stageFileInputRef.current?.click()}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-[#3b4261] bg-[#FFFFFF] dark:bg-[#24283b] px-3 text-xs font-semibold text-[#111827] dark:text-[#c0caf5] hover:border-[#7aa2f7] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Plus className="size-3.5" />
                          <span>Add more PDFs</span>
                        </button>

                        <button
                          type="button"
                          data-tour="generate-btn"
                          disabled={isAnyFileChunking || !hasReadyFiles || isGenerating}
                          onClick={handleGenerateFromActiveGroup}
                          title={
                            isAnyFileChunking
                              ? `Processing ${preprocessCurrentIndex}/${preprocessTotalFiles} ${preprocessTotalFiles === 1 ? "file" : "files"}...`
                              : !hasReadyFiles
                              ? "Upload and index at least 1 PDF before generating roadmap"
                              : "Generate Skill Tree from indexed documents"
                          }
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#7aa2f7] dark:hover:bg-[#89b4fa] px-4 text-xs font-bold text-white dark:text-[#16161e] shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isAnyFileChunking ? (
                            <>
                              <Loader2 className="size-3.5 animate-spin" />
                              <span>
                                Processing {preprocessCurrentIndex}/{preprocessTotalFiles}{" "}
                                {preprocessTotalFiles === 1 ? "file" : "files"}...
                              </span>
                            </>
                          ) : isGenerating ? (
                            <>
                              <Loader2 className="size-3.5 animate-spin" />
                              <span>Starting...</span>
                            </>
                          ) : (
                            <>
                              <span>Generate Roadmap</span>
                              <ArrowRight className="size-3.5" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {(isGenerating || pendingGeneratedRoadmap !== null) && (() => {
              const displayStage = getPipelineDisplay(pipelineStage, pipelineElapsedSec)
              const isDone =
                (isPipelineCompleting || Boolean(pendingGeneratedRoadmap)) &&
                pipelineSmooth.isFinished
              const totalFilesCount = pendingGeneratedRoadmap?.filesCount || Math.max(1, activeFiles.length)
              const smoothPct = Math.round(pipelineSmooth.displayProgress)
              const roadmapEta = estimateRoadmapEta(totalFilesCount)
              return (
                <div className="absolute top-1/2 left-1/2 z-30 w-[92%] max-w-[440px] -translate-x-1/2 -translate-y-1/2">
                  <div className="rounded-xl border border-[#292e42] bg-[#16161e] p-5 shadow-2xl text-[#c0caf5]">
                    <div className="flex items-center justify-between gap-3 border-b border-[#292e42] pb-3.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 text-[#7aa2f7]">
                          {isDone ? (
                            <CheckCircle2 className="size-4.5 text-emerald-400" />
                          ) : (
                            <Sparkles className="size-4.5 animate-spin" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-sm font-bold text-white">
                            {isDone ? "Roadmap Ready" : "Skill Tree Pipeline"}
                          </h2>
                          <p className="truncate font-mono text-[10.5px] text-[#787c99]">
                            {generatingLabel}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md border border-[#292e42] bg-[#1a1b26] px-2 py-1 font-mono text-[10.5px] tabular-nums text-[#a9b1d6]">
                        Elapsed: {pipelineSmooth.elapsedSec.toFixed(1)}s
                      </span>
                    </div>

                    <div className="mt-4 space-y-2.5">
                      <div className="flex h-6 items-center justify-between gap-2.5 font-mono text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          {isDone ? (
                            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
                          ) : (
                            <Loader2 className="size-3.5 shrink-0 animate-spin text-[#7aa2f7]" />
                          )}
                          <span
                            key={isDone ? "finished" : displayStage.key}
                            className="truncate text-[#c0caf5] animate-[pipelineTickerIn_260ms_ease-out]"
                          >
                            {isDone
                              ? "Skill tree ready!"
                              : pipelineStage === "generating_nodes" && nodesGenProgress && nodesGenProgress.total > 0
                              ? `Preparing starter lessons: ${nodesGenProgress.completed}/${nodesGenProgress.readyTarget || Math.min(2, nodesGenProgress.total)} nodes (${nodesGenProgress.total} total)...`
                              : `${displayStage.label} (${totalFilesCount} ${totalFilesCount === 1 ? "file" : "files"})`}
                          </span>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums text-[#7aa2f7]">
                          {smoothPct}%
                        </span>
                      </div>

                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#24283b]">
                        <div
                          className={`relative h-full overflow-hidden rounded-full ${
                            pipelineSmooth.isRamping
                              ? ""
                              : "transition-all duration-300 ease-out"
                          } ${
                            isDone
                              ? "bg-emerald-400"
                              : "bg-gradient-to-r from-[#7aa2f7] to-[#7dcfff]"
                          }`}
                          style={{ width: `${Math.max(2, Math.min(100, pipelineSmooth.displayProgress))}%` }}
                        >
                          {!isDone && <span className="progress-bar-shimmer" />}
                        </div>
                      </div>

                      {!isDone && (
                        <div className="flex items-start gap-2 rounded-lg border border-cyan-500/20 bg-[#131726] px-2.5 py-2 text-[10.5px] leading-relaxed text-[#a9b1d6]">
                          <Clock className="mt-0.5 size-3.5 shrink-0 text-[#7dcfff]" />
                          <span>
                            <strong className="font-semibold text-[#c0caf5]">
                              Estimated: ~2–3 minutes to unlock your first lessons.
                            </strong>{" "}
                            Remaining nodes will continue generating in the background.
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#292e42] pt-3">
                      {isDone ? (
                        <button
                          type="button"
                          onClick={handleConfirmPendingRoadmap}
                          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-4 text-xs font-bold text-white shadow-md transition-all hover:from-indigo-500 hover:to-violet-500"
                        >
                          <span>Next / Go to Roadmap</span>
                          <ArrowRight className="size-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleCancelGeneration}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#3b4261] bg-[#1a1b26] px-3 font-mono text-[11px] font-medium text-[#a9b1d6] transition-colors hover:border-red-400/50 hover:bg-red-500/10 hover:text-red-300"
                        >
                          <X className="size-3.5" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })()}
          </div>

          <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-border-subtle bg-surface px-4 text-xs">
            <div className="flex flex-wrap items-center gap-3.5">
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-success" />
                <span className="text-[11px] text-text-secondary">Completed</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-cyan" />
                <span className="text-[11px] text-text-secondary">Current</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-border" />
                <span className="text-[11px] text-text-secondary">Locked</span>
              </div>
              <div className="hidden h-3.5 w-px bg-border-subtle md:block" />
              <div className="hidden items-center gap-1.5 md:flex">
                <span className="size-2 rounded-full bg-[#7aa2f7]" />
                <span className="text-[11px] text-text-secondary">Grounded</span>
              </div>
              <div className="hidden items-center gap-1.5 md:flex">
                <span className="size-2 rounded-full bg-amber-200/60" />
                <span className="text-[11px] text-text-secondary">No slide</span>
              </div>
              <div className="hidden items-center gap-1.5 md:flex">
                <span className="size-2 rounded-full bg-[#bb9af7]" />
                <span className="text-[11px] text-text-secondary">Update Available</span>
              </div>
            </div>

            {isGeneratedReady && (
              <ActionButton
                isLoading={isResettingGroup}
                loadingText="Resetting..."
                icon={<RotateCcw className="size-3.5 transition-transform duration-200 group-hover:-rotate-45" />}
                onClick={handleResetActiveGroup}
                className="group inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-600 transition-all hover:border-rose-300 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:border-rose-400/70 dark:hover:bg-rose-500/20 dark:hover:text-rose-200"
              >
                <span>Reset Group</span>
              </ActionButton>
            )}
          </div>

          <RoadmapOnboardingTour
            groupsCount={courseGroups.length}
            hasActiveGroup={Boolean(activeGroup)}
            activeGroupFilesCount={activeGroup?.files.length || 0}
            isUploadingOrChunking={Boolean(isUploadingBatch || isAnyFileChunking)}
            uploadError={uploadError}
            hasReadyFiles={hasReadyFiles}
            isGenerating={isGenerating}
            isGeneratedReady={isGeneratedReady}
            selectedNodeId={selectedNodeId}
            nodesCount={groundedNodes.length}
          />
        </section>

        <aside className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-[#C5DCEF] bg-[#F8FBFE] dark:border-[#292e42] dark:bg-[#1a1b26] lg:col-span-4 xl:col-span-3 shadow-sm dark:shadow-xl transition-colors">
          <div className="shrink-0 border-b border-[#C5DCEF] bg-[#F5FAFE]/90 dark:border-[#292e42] dark:bg-[#16161e]/70 p-3.5 transition-colors">
            <div className="flex items-center justify-between gap-2.5">
              <div
                onClick={() => setIsRagSourcesModalOpen(true)}
                className="flex items-center gap-2.5 min-w-0 cursor-pointer group"
                title="Open Knowledge Sources"
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#D8EEFA] text-[#0F4C75] border border-[#8EC5E8] dark:bg-[#7aa2f7]/15 dark:text-[#7aa2f7] dark:border-[#7aa2f7]/30">
                  <FileText className="size-4 text-[#1D6FA5] dark:text-[#7aa2f7]" />
                </div>
                <div className="min-w-0">
                  <span className="block truncate text-xs font-bold text-[#0F2942] dark:text-white group-hover:text-[#1D6FA5] dark:group-hover:text-[#7aa2f7] transition-colors">
                    {!activeGroup || activeGroup.files.length === 0
                      ? "No active sources"
                      : activeGroup.name}
                  </span>
                  <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10.5px] text-[#4B6B88] dark:text-[#565f89]">
                    {!activeGroup || activeGroup.files.length === 0 ? (
                      <span>0 chunks</span>
                    ) : (
                      <>
                        <span>
                          {activeGroup.files.length}{" "}
                          {activeGroup.files.length === 1 ? "file" : "files"}
                        </span>
                        <span>•</span>
                        <span className="text-[#1D6FA5] dark:text-[#7aa2f7] font-semibold">
                          {activeGroupChunks} chunks
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                data-tour="sources-btn"
                onClick={() => setIsRagSourcesModalOpen(true)}
                className="relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#C5DCEF] bg-[#FFFFFF] px-2.5 font-mono text-[11px] font-semibold text-[#1D6FA5] hover:border-[#1D6FA5] hover:bg-[#E3F0FA] dark:border-[#292e42] dark:bg-[#1a1b26] dark:text-[#c0caf5] dark:hover:border-[#7aa2f7]/60 dark:hover:bg-[#24283b] transition-colors"
                title="Manage Knowledge Sources"
              >
                {uploadProgress ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin text-[#1D6FA5] dark:text-[#7aa2f7]" />
                    <span>
                      Loading {uploadProgress.completed}/{uploadProgress.total}...
                    </span>
                  </>
                ) : (
                  <>
                    <Database className="size-3.5 text-[#1D6FA5] dark:text-[#7aa2f7]" />
                    <span>Sources ({activeGroup?.files.length || 0})</span>
                  </>
                )}
                {(unsyncedDocsCount > 0 || isSyncingRoadmap) && (
                  <span
                    aria-hidden="true"
                    className={`absolute -top-1 -right-1 size-2.5 rounded-full bg-[#bb9af7] ring-2 ring-[#F5FAFE] dark:ring-[#16161e] ${
                      isSyncingRoadmap ? "animate-pulse" : ""
                    }`}
                  />
                )}
              </button>
            </div>

            {(unsyncedDocsCount > 0 || isSyncingRoadmap) && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-purple-500/30 bg-purple-500/10 px-2.5 py-1.5 text-[11px]">
                <span className="truncate font-medium text-purple-800 dark:text-purple-200">
                  {isSyncingRoadmap
                    ? "Syncing with Roadmap..."
                    : `${unsyncedDocsCount} unsynced ${unsyncedDocsCount === 1 ? "doc" : "docs"}`}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSyncingRoadmap || isGenerating}
                    onClick={handleSyncRoadmap}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-purple-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-purple-800 hover:bg-purple-500/30 disabled:opacity-50 dark:text-purple-100 transition-colors"
                  >
                    {isSyncingRoadmap ? (
                      <Loader2 className="size-2.5 animate-spin" />
                    ) : (
                      <RefreshCw className="size-2.5" />
                    )}
                    <span>Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRagSourcesModalOpen(true)}
                    className="cursor-pointer font-mono text-[10px] font-semibold text-[#1D6FA5] hover:underline dark:text-[#7aa2f7]"
                  >
                    Manage
                  </button>
                </div>
              </div>
            )}
          </div>

          {isGeneratedReady && inspectedNode ? (
            <NodeInspectorPanel
              node={inspectedNode}
              prerequisiteNodes={inspectedPrerequisiteNodes}
              matchedFileNames={inspectedMatchedFileNames}
              lectureFiles={(activeGroup?.files || [])
                .filter((f) => f.role === "lecture")
                .map((f) => ({ id: f.id, name: f.name }))}
              needsLazyGen={inspectedNeedsLazyGen}
              isGenerating={generatingNodeId === inspectedNode.id}
              isEntering={enteringNodeId === inspectedNode.id}
              nodeGenStage={nodeGenStage}
              nodeGenRagDetail={nodeGenRagDetail}
              nodeGenChars={nodeGenChars}
              nodeGenPercent={nodeGenPercent}
              nodeGenElapsedSec={nodeGenElapsedSec}
              onClose={handleDeselectNode}
              onSelectNode={handleSelectCanvasNode}
              onEnterWorkspace={handleEnterNodeWorkspace}
              onCancelGeneration={handleCancelNodeGeneration}
              onRefreshNode={handleRefreshNodeWithNewDoc}
              onTriggerUploadSlide={() => pinUploadInputRef.current?.click()}
              onLinkExistingFile={handleLinkExistingFileToNode}
            />
          ) : (
            <>
            <div className="flex flex-1 flex-col min-h-0 px-4 py-3.5 overflow-hidden bg-[#F8FBFE] dark:bg-transparent">
              <div className="shrink-0 mb-3.5 rounded-xl border border-[#C5DCEF] bg-[#FFFFFF] dark:border-[#292e42] dark:bg-[#141724] p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10.5px] font-bold text-[#4B6B88] dark:text-[#787c99] uppercase tracking-wider">
                    Tree Mastery
                  </span>
                  <span className="font-mono text-base font-extrabold text-[#1D6FA5] dark:text-[#7aa2f7] tabular-nums">
                    {completionPercent}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E3F0FA] dark:bg-[#0f121d] border border-[#C5DCEF] dark:border-[#292e42]">
                  <div
                    className="h-full rounded-full bg-[#1D6FA5] dark:bg-[#7aa2f7] transition-all duration-500"
                    style={{ width: `${completionPercent}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 font-mono text-[10.5px] text-[#4B6B88] dark:text-[#9aa5ce]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-emerald-400" />
                    <span className="tabular-nums">{completedNodes.length} Completed</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#60a5fa]" />
                    <span className="tabular-nums">{inProgressNodes.length} Active</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#565f89]" />
                    <span className="tabular-nums">
                      {Math.max(0, totalCount - completedNodes.length - inProgressNodes.length)} Locked
                    </span>
                  </span>
                </div>
              </div>

              <div className="shrink-0 mb-2.5 flex items-center justify-between gap-1">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#4B6B88] dark:text-[#787c99]">
                  Nodes
                </span>
                <div className="flex items-center gap-0.5 bg-[#E3F0FA] dark:bg-[#131622] p-0.5 rounded-lg border border-[#C5DCEF] dark:border-[#292e42]">
                  {(
                    [
                      { key: "all", label: `All (${mergedActiveNodes.length})` },
                      { key: "in_progress", label: `Active (${inProgressNodes.length})` },
                      { key: "completed", label: `Done (${completedNodes.length})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setNodeFilter(item.key)}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded-md border font-mono transition-colors cursor-pointer ${
                        nodeFilter === item.key
                          ? "bg-[#FFFFFF] text-[#1D6FA5] border-[#8EC5E8] dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30"
                          : "border-transparent text-[#4B6B88] hover:text-[#0F2942] dark:text-[#787c99] dark:hover:text-[#c0caf5]"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 custom-description-scrollbar">
                {displayedNodes.length > 0 ? (
                  displayedNodes.map((node: any) => {
                    const isSelected = node.id === selectedResumeNodeId
                    const isCompleted = node.status === "completed"
                    const isCurrent = node.status === "current"
                    const isLocked = !isCompleted && !isCurrent
                    const normalizedDiff = getNormalizedDifficulty(node)
                    const diffLabel = formatNormalizedDifficulty(normalizedDiff)
                    return (
                      <div
                        key={node.id}
                        onClick={() => {
                          setSelectedResumeNodeId(node.id)
                          handleSelectCanvasNode(node.id)
                        }}
                        className={`group flex items-center justify-between rounded-xl p-3 transition-all cursor-pointer border ${
                          isSelected
                            ? "border-[#1D6FA5] bg-[#D8EEFA]/80 dark:border-blue-500/50 dark:bg-[#1e2438]"
                            : isCurrent
                            ? "border-[#8EC5E8] bg-[#FFFFFF] hover:border-[#1D6FA5] dark:border-blue-500/30 dark:bg-[#161a29] dark:hover:border-blue-400/50"
                            : isLocked
                            ? "border-[#C5DCEF]/80 bg-[#FFFFFF]/80 opacity-70 hover:opacity-95 dark:border-[#24283b] dark:bg-[#141724]/70 dark:hover:border-[#3b4261]"
                            : "border-[#C5DCEF] bg-[#FFFFFF] hover:border-[#1D6FA5]/50 dark:border-[#292e42] dark:bg-[#141724] dark:hover:border-[#3b4261]"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`flex size-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${
                              isCompleted
                                ? "bg-[#DCFCE7] text-[#15803D] border border-[#86EFAC] dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/35"
                                : isCurrent
                                ? "bg-[#D8EEFA] text-[#0F4C75] border border-[#8EC5E8] dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/35"
                                : "bg-[#F1F5F9] text-[#6B8DAA] border border-[#C5DCEF] dark:bg-[#1c2030] dark:text-[#565f89] dark:border-[#292e42]"
                            }`}
                          >
                            {node.shortCode || "01"}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold leading-snug line-clamp-1 text-[#0F2942] dark:text-[#c0caf5]">
                              {node.label}
                            </h4>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-[#6B8DAA] dark:text-[#787c99]">
                              {diffLabel && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold border ${
                                    normalizedDiff === "beginner"
                                      ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                                      : normalizedDiff === "intermediate"
                                      ? "border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-300"
                                      : "border-purple-500/25 bg-purple-500/10 text-purple-600 dark:text-purple-300"
                                  }`}
                                >
                                  {diffLabel}
                                </span>
                              )}
                                <span>
                                  {node.totalTasks > 0
                                    ? `${node.completedTasks}/${node.totalTasks} Tasks`
                                    : node.isPrefetching
                                    ? "Preparing..."
                                    : node.status === "locked"
                                    ? "Locked"
                                    : "Ready"}
                                </span>
                                {isCompleted ? (
                                  <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-600 dark:text-emerald-300">
                                    Mastered ✓
                                  </span>
                                ) : (
                                  <span
                                    title="Complete all tasks in this node to earn XP toward your next Level Up (+3 Hint Tokens)"
                                    className="inline-flex items-center gap-0.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-600 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                                  >
                                    +{getNodeXpReward(node)} XP
                                  </span>
                                )}
                            </div>
                          </div>
                        </div>

                        <div className="ml-2 shrink-0">
                          {isCompleted ? (
                            <CheckCircle2 className="size-4 text-[#15803D] dark:text-emerald-400" />
                          ) : isCurrent ? (
                            <ArrowRight className="size-3.5 text-[#1D6FA5] dark:text-blue-400 transition-transform group-hover:translate-x-0.5" />
                          ) : (
                            <Lock className="size-3.5 text-[#6B8DAA] dark:text-[#565f89]" />
                          )}
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-[#6B8DAA] dark:text-[#565f89]">
                    <p>No nodes match this filter.</p>
                  </div>
                )}
              </div>
            </div>

          <div
            data-tour="go-to-node-btn"
            className="shrink-0 p-3.5 border-t border-[#D1D8E3] bg-[#F8FAFC] dark:border-[#292e42] dark:bg-[#16161e]/90"
          >
            {isGeneratedReady && targetResumeNode ? (
              <ActionButton
                isLoading={isResumingWorkspace}
                loadingText="Opening..."
                trailingIcon={<ArrowRight className="size-4 stroke-[2.2] shrink-0" />}
                onClick={() => {
                  markRoadmapTourCompleteForWorkspace(currentUser?.id)
                  setIsResumingWorkspace(true)
                  router.push(getWorkspaceRouteForNode(targetResumeNode))
                }}
                className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-3 text-xs font-bold text-white shadow-sm transition-all dark:bg-[#7aa2f7] dark:hover:bg-[#89b4fa] dark:text-[#16161e]"
              >
                <span className="truncate">
                  Resume: {targetResumeNode.shortCode ? `${targetResumeNode.shortCode} ` : ""}
                  {targetResumeNode.label}
                </span>
              </ActionButton>
            ) : (
              <button
                type="button"
                disabled
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#E4E9F2] px-3 text-xs font-semibold text-[#94A3B8] opacity-60 cursor-not-allowed dark:bg-[#24283b] dark:text-[#565f89] dark:opacity-40"
              >
                <span>Resume Workspace</span>
                <ArrowRight className="size-3.5" />
              </button>
            )}
          </div>
            </>
          )}
        </aside>
      </main>

      <input
        ref={pinUploadInputRef}
        type="file"
        multiple
        accept=".pdf,application/pdf"
        onChange={(e) => {
          if (selectedNodeId && e.target.files && e.target.files.length > 0) {
            handleUploadSlideForNode(selectedNodeId, e.target.files)
          }
          e.target.value = ""
        }}
        className="hidden"
      />

      <RagSourcesModal
        open={isRagSourcesModalOpen}
        onClose={() => setIsRagSourcesModalOpen(false)}
        activeGroup={activeGroup}
        activeGroupChunks={activeGroupChunks}
        nodeOptions={nodeOptions}
        isProcessing={isGenerating || isUploadingBatch}
        uploadProgress={uploadProgress}
        isLoadingGroups={isLoadingGroups}
        uploadError={uploadError}
        onUploadFilesToActiveGroup={handleUploadFilesToActiveGroup}
        onToggleFileRole={handleToggleFileRole}
        onUpdateFilePins={handleUpdateFilePins}
        onDeleteFile={handleDeleteFile}
        togglingRoleFileIds={togglingRoleFileIds}
        deletingFileIds={deletingFileIds}
        onRetryFile={handleRetryFile}
        retryingFileIds={retryingFileIds}
        onSyncRoadmap={handleSyncRoadmap}
        isSyncingRoadmap={isSyncingRoadmap}
      />

      {refreshToast && (
        <div
          role={refreshToast.variant === "error" ? "alert" : "status"}
          className={`fixed right-5 bottom-5 z-[70] flex max-w-md items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-relaxed shadow-2xl backdrop-blur-md ${
            refreshToast.variant === "error"
              ? "border-rose-500/60 bg-rose-950/95 text-rose-100"
              : "border-[#bb9af7]/50 bg-[#16161e]/95 font-mono text-[#c0caf5]"
          }`}
        >
          {refreshToast.variant === "error" ? (
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-400" />
          )}
          <span className="flex-1">{refreshToast.message}</span>
          <button
            type="button"
            onClick={() => setRefreshToast(null)}
            aria-label="Dismiss notification"
            className="ml-1 shrink-0 rounded p-0.5 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}

export default function RoadmapPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-surface-primary text-text-secondary text-sm">
          Loading learning roadmap...
        </div>
      }
    >
      <RoadmapContent />
    </React.Suspense>
  )
}
