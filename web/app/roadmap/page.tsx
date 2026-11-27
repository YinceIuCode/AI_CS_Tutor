"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter, useSearchParams, usePathname } from "next/navigation"
import {
  AlertTriangle,
  ArrowRight,
  BarChart2,
  Check,
  CheckCircle2,
  CloudUpload,
  Database,
  FileText,
  GitBranch,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Terminal,
  X,
} from "lucide-react"
import RoadmapCanvas from "@/components/roadmap/RoadmapCanvas"
import { CourseGroupSwitcher } from "@/components/roadmap/CourseGroupSwitcher"
import { RagGroupsSidebar } from "@/components/roadmap/RagGroupsSidebar"
import {
  MAX_COURSE_GROUPS,
  buildTemplateRoadmapForCourse,
  cleanCourseNameFromFileName,
  createSampleCourseGroups,
  estimatePdfMetrics,
  formatPdfBytes,
  inferRoleFromFileName,
  matchLectureFileToNode,
  type CourseGroup,
  type NodeGroundingStatus,
  type RagFile,
  type StagedPdfFile,
} from "@/components/roadmap/ragTypes"
import { UserProfileMenu } from "@/components/user-profile-menu"
import { BrandLogo } from "@/components/brand-logo"
import { ThemeToggleButton } from "@/components/theme-toggle-button"
import { useAuth, useUserProgress } from "@/hooks"
import {
  applyUserProgressToNodes,
  buildRoadmapPayload,
  getRoadmapNodeById,
  getWorkspaceRouteForNode,
} from "@/services"

export const ROADMAP_LINKS = {
  brand: "/",
  profile: "/?auth=login",
  workspace: "/workspace",
  codeSandbox: "/sandbox",
  theoryQuiz: "/quiz",
} as const

const SSE_GENERATION_STEPS = [
  "Extracting PDF pages (PyMuPDF)...",
  "Building Skill Tree structure (GPU)...",
  "Indexing RAG chunks in background (CPU)...",
] as const

function RoadmapContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const { currentUser, isAuthenticated, isInitializing } = useAuth()
  const { userProgress, isProgressLoaded, saveRoadmapState } = useUserProgress()

  const stageFileInputRef = React.useRef<HTMLInputElement>(null)
  const pinUploadInputRef = React.useRef<HTMLInputElement>(null)

  const urlFilter = searchParams.get("filter") as "in_progress" | "completed" | "all" | null

  const [courseGroups, setCourseGroups] = React.useState<CourseGroup[]>([])
  const [activeGroupId, setActiveGroupId] = React.useState<string | null>(null)
  const [hasHydratedInitial, setHasHydratedInitial] = React.useState(false)

  const [isGenerating, setIsGenerating] = React.useState(false)
  const [sseStepIndex, setSseStepIndex] = React.useState(0)
  const [generatingLabel, setGeneratingLabel] = React.useState("")
  const [isDraggingFile, setIsDraggingFile] = React.useState(false)
  const [uploadError, setUploadError] = React.useState<string | null>(null)

  const [stagedFiles, setStagedFiles] = React.useState<StagedPdfFile[]>([])
  const [updatedNodesByGroup, setUpdatedNodesByGroup] = React.useState<Record<string, string[]>>({})
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null)
  const [ungroundedModalNodeId, setUngroundedModalNodeId] = React.useState<string | null>(null)
  const [showExistingLinkList, setShowExistingLinkList] = React.useState(false)
  const [selectedResumeNodeId, setSelectedResumeNodeId] = React.useState<string | null>(null)
  const [rightSidebarTab, setRightSidebarTab] = React.useState<"progress" | "rag">("rag")
  const [nodeFilter, setNodeFilter] = React.useState<"in_progress" | "completed" | "all">(
    () => urlFilter || "in_progress"
  )
  const [refreshToast, setRefreshToast] = React.useState<string | null>(null)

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
    if (!isProgressLoaded || hasHydratedInitial) return
    setHasHydratedInitial(true)
    if (userProgress.roadmapFlowState === "ready") {
      const samples = createSampleCourseGroups()
      setCourseGroups(samples)
      setActiveGroupId(samples[0].id)
      setRightSidebarTab("progress")
    } else {
      setCourseGroups([])
      setActiveGroupId(null)
      setRightSidebarTab("rag")
    }
  }, [isProgressLoaded, hasHydratedInitial, userProgress.roadmapFlowState])

  React.useEffect(() => {
    const params = new URLSearchParams(searchParams.toString())
    if (nodeFilter) {
      params.set("filter", nodeFilter)
    } else {
      params.delete("filter")
    }
    const nextQuery = params.toString()
    if (nextQuery !== searchParams.toString()) {
      router.replace(`${pathname}?${nextQuery}`, { scroll: false })
    }
  }, [nodeFilter, pathname, router, searchParams])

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

  const showToastNotice = React.useCallback((message: string) => {
    setRefreshToast(message)
    window.setTimeout(() => {
      setRefreshToast((cur) => (cur === message ? null : cur))
    }, 2800)
  }, [])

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

  const handleRefreshNodeWithNewDoc = React.useCallback(
    (nodeId: string) => {
      if (!activeGroupId) return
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

    return roadmapData.nodes.map((node: any) => {
      const matchedLectureFiles = activeGroup.files.filter((f) =>
        matchLectureFileToNode(f, node)
      )
      let groundingStatus: NodeGroundingStatus = "ungrounded"
      if (groupUpdatedIds.includes(node.id)) {
        groundingStatus = "update_available"
      } else if (matchedLectureFiles.length > 0) {
        groundingStatus = "grounded"
      }

      return {
        ...node,
        groundingStatus,
        matchedGroupCount: matchedLectureFiles.length > 0 ? 1 : 0,
        matchedFileCount: matchedLectureFiles.length,
        onRefreshNode: handleRefreshNodeWithNewDoc,
      }
    })
  }, [roadmapData, activeGroup, updatedNodesByGroup, handleRefreshNodeWithNewDoc])

  const nodeOptions = React.useMemo(
    () =>
      (roadmapData?.nodes || []).map((n: any) => ({
        id: n.id,
        shortCode: n.shortCode || "01",
        label: n.label,
      })),
    [roadmapData]
  )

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

  const popupNode = React.useMemo(() => {
    if (!isGeneratedReady || !selectedNodeId || !groundedNodes.length) return null
    const base = getRoadmapNodeById(groundedNodes, selectedNodeId)
    const enriched = groundedNodes.find((n: any) => n.id === selectedNodeId)
    return base ? { ...base, ...enriched } : null
  }, [isGeneratedReady, selectedNodeId, groundedNodes])

  const ungroundedModalNode = React.useMemo(() => {
    if (!isGeneratedReady || !ungroundedModalNodeId || !groundedNodes.length) return null
    const base = getRoadmapNodeById(groundedNodes, ungroundedModalNodeId)
    const enriched = groundedNodes.find((n: any) => n.id === ungroundedModalNodeId)
    return base ? { ...base, ...enriched } : null
  }, [isGeneratedReady, ungroundedModalNodeId, groundedNodes])

  const handleSelectGroup = React.useCallback((groupId: string) => {
    setActiveGroupId(groupId)
    setSelectedNodeId(null)
    setUngroundedModalNodeId(null)
    setStagedFiles([])
    setUploadError(null)
  }, [])

  const handleCreateGroup = React.useCallback(
    (name: string) => {
      if (courseGroups.length >= MAX_COURSE_GROUPS) {
        setUploadError(`Max ${MAX_COURSE_GROUPS}/${MAX_COURSE_GROUPS} course groups reached.`)
        return
      }
      const newGroup: CourseGroup = {
        id: `course-${Date.now()}`,
        name,
        createdAt: new Date().toISOString(),
        files: [],
        roadmap: null,
      }
      setCourseGroups((prev) => [...prev, newGroup])
      setActiveGroupId(newGroup.id)
      setSelectedNodeId(null)
      setUngroundedModalNodeId(null)
      setStagedFiles([])
      setUploadError(null)
      setRightSidebarTab("rag")
    },
    [courseGroups.length]
  )

  const handleRenameGroup = React.useCallback((groupId: string, nextName: string) => {
    setCourseGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, name: nextName } : g))
    )
  }, [])

  const handleDeleteGroup = React.useCallback(
    (groupId: string) => {
      setCourseGroups((prev) => {
        const next = prev.filter((g) => g.id !== groupId)
        if (activeGroupId === groupId) {
          setActiveGroupId(next[0]?.id || null)
          setSelectedNodeId(null)
          setUngroundedModalNodeId(null)
          setStagedFiles([])
        }
        if (next.length === 0) {
          saveRoadmapState({ roadmapFlowState: "empty" })
        }
        return next
      })
    },
    [activeGroupId, saveRoadmapState]
  )

  const handleStagePdfFiles = React.useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    const valid: StagedPdfFile[] = []
    for (const file of incoming) {
      const isPdf =
        file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
      if (!isPdf) {
        setUploadError("Please select valid PDF files (.pdf).")
        continue
      }
      if (file.size > 10 * 1024 * 1024) {
        setUploadError("Each PDF must be under 10MB.")
        continue
      }
      const metrics = estimatePdfMetrics(file.size)
      valid.push({
        id: `staged-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        sizeLabel: formatPdfBytes(file.size),
        pages: metrics.pages,
        chunks: metrics.chunks,
        role: inferRoleFromFileName(file.name),
      })
    }
    if (valid.length > 0) {
      setUploadError(null)
      setStagedFiles((prev) => [...prev, ...valid])
    }
  }, [])

  const runSseGenerationForGroup = React.useCallback(
    (
      targetGroupId: string | null,
      courseName: string,
      newFiles: RagFile[],
      labelForBanner: string
    ) => {
      setIsGenerating(true)
      setSseStepIndex(0)
      setGeneratingLabel(labelForBanner)

      window.setTimeout(() => setSseStepIndex(1), 800)
      window.setTimeout(() => setSseStepIndex(2), 1650)
      window.setTimeout(() => {
        const generatedRoadmap = buildTemplateRoadmapForCourse(
          courseName,
          newFiles.map((f) => f.name)
        )
        const resolvedGroupId = targetGroupId || `course-${Date.now()}`

        setCourseGroups((prev) => {
          const exists = prev.some((g) => g.id === resolvedGroupId)
          if (exists) {
            return prev.map((g) =>
              g.id === resolvedGroupId
                ? {
                    ...g,
                    files: [...g.files, ...newFiles],
                    roadmap: generatedRoadmap,
                  }
                : g
            )
          }
          if (prev.length >= MAX_COURSE_GROUPS) return prev
          const created: CourseGroup = {
            id: resolvedGroupId,
            name: courseName,
            createdAt: new Date().toISOString(),
            files: newFiles,
            roadmap: generatedRoadmap,
          }
          return [...prev, created]
        })

        setActiveGroupId(resolvedGroupId)
        setStagedFiles([])
        setIsGenerating(false)
        saveRoadmapState({
          roadmapFlowState: "ready",
          fileName: newFiles[0]?.name || courseName,
          fileSize: newFiles[0]?.sizeLabel || "2.4 MB",
        })

        const pendingIds = newFiles
          .filter((f) => f.status === "reading" || f.status === "indexing")
          .map((f) => f.id)
        if (pendingIds.length > 0) {
          scheduleFileIndexing(resolvedGroupId, pendingIds)
        }
      }, 2450)
    },
    [saveRoadmapState, scheduleFileIndexing]
  )

  const handleGenerateFromStaged = React.useCallback(() => {
    if (!stagedFiles.length) return
    const now = Date.now()
    const newFiles: RagFile[] = stagedFiles.map((item, idx) => ({
      id: `file-${now}-${idx}`,
      name: item.name,
      sizeLabel: item.sizeLabel,
      pages: item.pages,
      chunks: item.chunks,
      role: item.role,
      pinnedNodeIds: [],
      status: "reading",
    }))
    const courseName =
      activeGroup?.name || cleanCourseNameFromFileName(stagedFiles[0].name)
    runSseGenerationForGroup(
      activeGroup?.id || null,
      courseName,
      newFiles,
      `${stagedFiles.length} PDF${stagedFiles.length > 1 ? "s" : ""} → ${courseName}`
    )
  }, [stagedFiles, activeGroup, runSseGenerationForGroup])

  const handleAddSampleCourses = React.useCallback(() => {
    setUploadError(null)
    const samples = createSampleCourseGroups()

    if (courseGroups.length === 0) {
      setIsGenerating(true)
      setSseStepIndex(0)
      setGeneratingLabel("CS101 - DSA & CS102 - OOP (Sample Groups)")
      window.setTimeout(() => setSseStepIndex(1), 800)
      window.setTimeout(() => setSseStepIndex(2), 1650)
      window.setTimeout(() => {
        setCourseGroups(samples)
        setActiveGroupId(samples[0].id)
        setIsGenerating(false)
        saveRoadmapState({
          roadmapFlowState: "ready",
          fileName: samples[0].files[0].name,
          fileSize: samples[0].files[0].sizeLabel,
        })
      }, 2450)
      return
    }

    const available = MAX_COURSE_GROUPS - courseGroups.length
    if (available <= 0) {
      setUploadError(`Max ${MAX_COURSE_GROUPS}/${MAX_COURSE_GROUPS} course groups reached.`)
      return
    }
    const existingNames = new Set(courseGroups.map((g) => g.name.toLowerCase()))
    const toInsert = samples
      .filter((s) => !existingNames.has(s.name.toLowerCase()))
      .slice(0, available)
    const finalInsert = toInsert.length > 0 ? toInsert : samples.slice(0, available)
    setCourseGroups((prev) => [...prev, ...finalInsert])
    setActiveGroupId(finalInsert[0].id)
    showToastNotice(`Loaded ${finalInsert.length} sample course group(s).`)
  }, [courseGroups, saveRoadmapState, showToastNotice])

  const handleUploadFilesToActiveGroup = React.useCallback(
    (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter(
        (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
      )
      if (!files.length) {
        setUploadError("Please select valid PDF files (.pdf).")
        return
      }
      setUploadError(null)
      const now = Date.now()
      const newFiles: RagFile[] = files.map((file, idx) => {
        const metrics = estimatePdfMetrics(file.size)
        return {
          id: `file-${now}-${idx}`,
          name: file.name,
          sizeLabel: formatPdfBytes(file.size),
          pages: metrics.pages,
          chunks: metrics.chunks,
          role: inferRoleFromFileName(file.name),
          pinnedNodeIds: [],
          status: "reading",
        }
      })

      if (!activeGroup) {
        if (courseGroups.length >= MAX_COURSE_GROUPS) {
          setUploadError(`Max ${MAX_COURSE_GROUPS}/${MAX_COURSE_GROUPS} course groups reached.`)
          return
        }
        const courseName = cleanCourseNameFromFileName(files[0].name)
        runSseGenerationForGroup(null, courseName, newFiles, files[0].name)
        return
      }

      if (!activeGroup.roadmap) {
        runSseGenerationForGroup(activeGroup.id, activeGroup.name, newFiles, files[0].name)
        return
      }

      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === activeGroup.id ? { ...g, files: [...g.files, ...newFiles] } : g
        )
      )
      scheduleFileIndexing(
        activeGroup.id,
        newFiles.map((f) => f.id)
      )

      const lectureFiles = newFiles.filter((f) => f.role === "lecture")
      if (lectureFiles.length > 0 && activeGroup.roadmap?.nodes) {
        const matchedIds = activeGroup.roadmap.nodes
          .filter((node: any) =>
            lectureFiles.some((f) => matchLectureFileToNode(f, node))
          )
          .map((n: any) => n.id)
        const targetIds =
          matchedIds.length > 0
            ? matchedIds
            : activeGroup.roadmap.nodes.slice(0, 1).map((n: any) => n.id)
        setUpdatedNodesByGroup((prev) => ({
          ...prev,
          [activeGroup.id]: Array.from(new Set([...(prev[activeGroup.id] || []), ...targetIds])),
        }))
      }
    },
    [activeGroup, courseGroups.length, runSseGenerationForGroup, scheduleFileIndexing]
  )

  const handleUploadSlideForNode = React.useCallback(
    (nodeId: string, fileList: FileList | File[]) => {
      if (!activeGroup) return
      const files = Array.from(fileList).filter(
        (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
      )
      if (!files.length) return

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
      setUngroundedModalNodeId(null)
      setRightSidebarTab("rag")
      const node = mergedActiveNodes.find((n: any) => n.id === nodeId)
      showToastNotice(`Pinned "${files[0].name}" to ${node?.label || nodeId}.`)
    },
    [activeGroup, mergedActiveNodes, scheduleFileIndexing, showToastNotice]
  )

  const handleToggleFileRole = React.useCallback(
    (fileId: string) => {
      if (!activeGroupId) return
      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === activeGroupId
            ? {
                ...g,
                files: g.files.map((f) =>
                  f.id === fileId
                    ? { ...f, role: f.role === "syllabus" ? "lecture" : "syllabus" }
                    : f
                ),
              }
            : g
        )
      )
    },
    [activeGroupId]
  )

  const handleUpdateFilePins = React.useCallback(
    (fileId: string, nextPinnedIds: string[]) => {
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
      if (nextPinnedIds.length > 0) {
        setUpdatedNodesByGroup((prev) => ({
          ...prev,
          [activeGroupId]: Array.from(
            new Set([...(prev[activeGroupId] || []), ...nextPinnedIds])
          ),
        }))
      }
    },
    [activeGroupId]
  )

  const handleLinkExistingFileToNode = React.useCallback(
    (fileId: string, nodeId: string) => {
      if (!activeGroup) return
      const targetFile = activeGroup.files.find((f) => f.id === fileId)
      if (!targetFile) return
      const nextPins = Array.from(new Set([...targetFile.pinnedNodeIds, nodeId]))
      handleUpdateFilePins(fileId, nextPins)
      setUngroundedModalNodeId(null)
      setShowExistingLinkList(false)
      showToastNotice(`Linked "${targetFile.name}" to this node.`)
    },
    [activeGroup, handleUpdateFilePins, showToastNotice]
  )

  const handleDeleteFile = React.useCallback(
    (fileId: string) => {
      if (!activeGroupId) return
      setCourseGroups((prev) =>
        prev.map((g) =>
          g.id === activeGroupId
            ? { ...g, files: g.files.filter((f) => f.id !== fileId) }
            : g
        )
      )
    },
    [activeGroupId]
  )

  const handleSelectCanvasNode = React.useCallback(
    (nodeId: string) => {
      const target = groundedNodes.find((n: any) => n.id === nodeId)
      if (target?.groundingStatus === "ungrounded") {
        setSelectedNodeId(null)
        setUngroundedModalNodeId(nodeId)
      } else {
        setUngroundedModalNodeId(null)
        setSelectedNodeId(nodeId)
      }
    },
    [groundedNodes]
  )

  const handleResetActiveGroup = () => {
    if (!activeGroupId) return
    setCourseGroups((prev) =>
      prev.map((g) =>
        g.id === activeGroupId ? { ...g, files: [], roadmap: null } : g
      )
    )
    setStagedFiles([])
    setSelectedNodeId(null)
    setUngroundedModalNodeId(null)
    setUpdatedNodesByGroup((prev) => ({ ...prev, [activeGroupId]: [] }))
    setRightSidebarTab("rag")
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
      <main className="relative z-10 grid h-full min-h-0 w-full flex-1 grid-cols-1 gap-2.5 lg:grid-cols-12 overflow-hidden">
        <section className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-sm lg:col-span-8 xl:col-span-9">
          <div className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4">
            <div className="flex min-w-0 items-center gap-3">
              <Link
                href={ROADMAP_LINKS.brand}
                title="OffByOne"
                aria-label="OffByOne Home"
                className="group flex shrink-0 items-center transition-opacity hover:opacity-95"
              >
                <BrandLogo size="sm" showWordmark={false} priority />
              </Link>

              <div className="hidden h-5 w-px bg-border-subtle sm:block" />

              <span className="hidden font-mono text-xs font-bold tracking-wider text-text-primary uppercase xl:inline">
                Learning Roadmap
              </span>

              <CourseGroupSwitcher
                groups={courseGroups}
                activeGroupId={activeGroupId}
                onSelectGroup={handleSelectGroup}
                onCreateGroup={handleCreateGroup}
                onRenameGroup={handleRenameGroup}
                onDeleteGroup={handleDeleteGroup}
              />
            </div>

            <div className="hidden min-w-[260px] max-w-[420px] flex-1 items-center gap-2 rounded-md border border-border-subtle bg-surface-secondary px-3 py-1.5 text-xs text-text-muted transition-colors focus-within:border-primary/60 md:flex">
              <Search className="size-3.5 shrink-0 text-text-muted" />
              <input
                type="text"
                placeholder="Search concepts, algorithms..."
                className="min-w-0 flex-1 bg-transparent text-xs text-text-primary placeholder:text-text-muted focus:outline-none"
              />
              <kbd className="shrink-0 whitespace-nowrap rounded border border-border-subtle bg-surface px-1.5 py-0.5 font-mono text-[9px] text-text-muted">
                Ctrl K
              </kbd>
            </div>

            <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
              <div className="flex items-center gap-2">
                <div className="relative flex size-8 items-center justify-center">
                  <svg className="size-8 -rotate-90" viewBox="0 0 32 32">
                    <circle
                      cx="16"
                      cy="16"
                      r="13"
                      fill="none"
                      stroke="var(--color-border-subtle)"
                      strokeWidth="2.75"
                    />
                    <circle
                      cx="16"
                      cy="16"
                      r="13"
                      fill="none"
                      stroke="var(--color-cyan)"
                      strokeWidth="2.75"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 13}
                      strokeDashoffset={
                        2 * Math.PI * 13 * (1 - completionPercent / 100)
                      }
                      className="transition-all duration-500"
                    />
                  </svg>
                  <span className="absolute font-mono text-[9px] font-bold text-text-primary tabular-nums">
                    {completionPercent}%
                  </span>
                </div>
                <span className="hidden font-mono text-xs text-text-secondary sm:inline-block">
                  {unlockedCount}/{totalCount}
                </span>
              </div>

              <div className="h-5 w-px bg-border-subtle" />
              {(currentUser?.role === "admin" || currentUser?.role === "tutor") && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#bb9af7]/40 bg-[#bb9af7]/10 px-2.5 py-1 text-xs font-semibold text-[#bb9af7] transition-all hover:bg-[#bb9af7]/20 hover:border-[#bb9af7]/60 shadow-sm"
                  title="Open Admin Console"
                >
                  <Terminal className="size-3.5 text-[#bb9af7]" />
                  <span className="hidden md:inline">Admin</span>
                </Link>
              )}
              <ThemeToggleButton />
              <UserProfileMenu compact />
            </div>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden bg-[#EEF1F6] dark:bg-[#0E1320] select-none">
            {isGeneratedReady && groundedNodes.length > 0 ? (
              <RoadmapCanvas
                roadmapNodes={groundedNodes}
                selectedNodeId={selectedNodeId || ungroundedModalNodeId}
                onSelectNode={handleSelectCanvasNode}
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
                      handleStagePdfFiles(e.target.files)
                    }
                    e.target.value = ""
                  }}
                  className="hidden"
                />

                <div className="w-full rounded-2xl border border-[#D1D8E3] bg-[#FFFFFF] p-3 shadow-xl dark:border-[#292e42] dark:bg-[#16161e]">
                  {stagedFiles.length === 0 ? (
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
                          handleStagePdfFiles(e.dataTransfer.files)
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

                      <p className="mb-5 max-w-sm text-xs leading-relaxed text-[#4B5563] dark:text-[#787c99]">
                        Drop multiple PDFs (Syllabus &amp; Lecture slides) to stage files for this course group, then build your isolated Skill Tree.
                      </p>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          stageFileInputRef.current?.click()
                        }}
                        className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-5 py-2 text-xs font-semibold whitespace-nowrap text-white shadow-sm transition-colors dark:bg-[#7aa2f7] dark:hover:bg-[#89b4fa] dark:text-[#16161e]"
                      >
                        <CloudUpload className="size-3.5 stroke-[2]" />
                        <span>Choose Syllabus / Lecture PDFs</span>
                      </button>

                      <p className="mt-3.5 text-xs text-[#4B5563] dark:text-[#787c99]">
                        Or load{" "}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleAddSampleCourses()
                          }}
                          className="cursor-pointer font-mono text-xs text-[#4F46E5] hover:text-[#4338CA] dark:text-[#7aa2f7] dark:hover:text-[#89b4fa] underline underline-offset-4 transition-colors"
                        >
                          sample CS101 DSA &amp; CS102 OOP groups
                        </button>
                      </p>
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
                          handleStagePdfFiles(e.dataTransfer.files)
                        }
                      }}
                      className={`rounded-xl border p-4 transition-colors ${
                        isDraggingFile
                          ? "border-[#7aa2f7] bg-[#7aa2f7]/10"
                          : "border-[#D1D8E3] dark:border-[#292e42] bg-[#F8FAFC] dark:bg-[#1a1b26]"
                      }`}
                    >
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <h2 className="text-sm font-bold text-[#111827] dark:text-[#c0caf5]">
                            Staged Files ({stagedFiles.length})
                          </h2>
                          <p className="text-[11px] text-[#4B5563] dark:text-[#787c99]">
                            Click role badge to switch between Syllabus and Lecture before generating.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setStagedFiles([])}
                          className="cursor-pointer font-mono text-[10.5px] text-[#4B5563] dark:text-[#787c99] hover:text-red-400"
                        >
                          Clear all
                        </button>
                      </div>

                      <div className="max-h-[210px] space-y-2 overflow-y-auto pr-1 custom-description-scrollbar">
                        {stagedFiles.map((item) => {
                          const isSyllabus = item.role === "syllabus"
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e] px-3 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <FileText className="size-4 shrink-0 text-[#4F46E5] dark:text-[#7aa2f7]" />
                                <div className="min-w-0">
                                  <span className="block truncate text-xs font-semibold text-[#111827] dark:text-[#c0caf5]">
                                    {item.name}
                                  </span>
                                  <span className="font-mono text-[10px] text-[#4B5563] dark:text-[#565f89]">
                                    {item.sizeLabel} • ~{item.pages} pages
                                  </span>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStagedFiles((prev) =>
                                      prev.map((f) =>
                                        f.id === item.id
                                          ? {
                                              ...f,
                                              role: f.role === "syllabus" ? "lecture" : "syllabus",
                                            }
                                          : f
                                      )
                                    )
                                  }
                                  className={`cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase transition-colors ${
                                    isSyllabus
                                      ? "border-[#bb9af7]/50 bg-[#bb9af7]/15 text-[#7c3aed] dark:text-[#bb9af7]"
                                      : "border-[#7aa2f7]/50 bg-[#7aa2f7]/15 text-[#1d4ed8] dark:text-[#7aa2f7]"
                                  }`}
                                >
                                  {isSyllabus ? "Syllabus" : "Lecture"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStagedFiles((prev) => prev.filter((f) => f.id !== item.id))
                                  }
                                  aria-label={`Remove ${item.name}`}
                                  className="cursor-pointer rounded p-1 text-[#4B5563] dark:text-[#565f89] hover:bg-red-500/15 hover:text-red-400"
                                >
                                  <X className="size-3.5" />
                                </button>
                              </div>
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
                          onClick={() => stageFileInputRef.current?.click()}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-[#3b4261] bg-[#FFFFFF] dark:bg-[#24283b] px-3 text-xs font-semibold text-[#111827] dark:text-[#c0caf5] hover:border-[#7aa2f7] transition-colors"
                        >
                          <Plus className="size-3.5" />
                          <span>Add more PDFs</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleGenerateFromStaged}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] dark:bg-[#7aa2f7] dark:hover:bg-[#89b4fa] px-4 text-xs font-bold text-white dark:text-[#16161e] shadow-sm transition-colors"
                        >
                          <span>Generate Skill Tree</span>
                          <ArrowRight className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {isGenerating && (
              <div className="absolute top-1/2 left-1/2 z-30 w-[92%] max-w-[440px] -translate-x-1/2 -translate-y-1/2">
                <div className="rounded-xl border border-[#292e42] bg-[#16161e] p-5 shadow-2xl text-[#c0caf5]">
                  <div className="flex items-center gap-3 border-b border-[#292e42] pb-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 text-[#7aa2f7]">
                      <Sparkles className="size-4.5 animate-spin" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-white">
                        Dual-Lane Skill Tree Pipeline
                      </h2>
                      <p className="truncate font-mono text-[10.5px] text-[#787c99]">
                        {generatingLabel}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {SSE_GENERATION_STEPS.map((label, idx) => {
                      const isDone = sseStepIndex > idx
                      const isActive = sseStepIndex === idx
                      return (
                        <div
                          key={label}
                          className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 font-mono text-xs transition-colors ${
                            isDone
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : isActive
                              ? "border-[#7aa2f7]/50 bg-[#7aa2f7]/10 text-[#c0caf5]"
                              : "border-[#292e42] bg-[#1a1b26]/60 text-[#565f89]"
                          }`}
                        >
                          {isDone ? (
                            <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
                          ) : isActive ? (
                            <Loader2 className="size-4 shrink-0 animate-spin text-[#7aa2f7]" />
                          ) : (
                            <span className="size-4 shrink-0 rounded-full border border-[#3b4261]" />
                          )}
                          <span>{label}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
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
              <button
                type="button"
                onClick={handleResetActiveGroup}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-surface px-2.5 py-1 text-[11px] font-medium text-text-muted transition-colors hover:text-text-primary"
              >
                <RotateCcw className="size-3 text-primary" />
                <span>Reset Group</span>
              </button>
            )}
          </div>
        </section>

        <aside className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-[#C5DCEF] bg-[#F8FBFE] dark:border-[#292e42] dark:bg-[#1a1b26] lg:col-span-4 xl:col-span-3 shadow-sm dark:shadow-xl transition-colors">
          <div className="shrink-0 border-b border-[#C5DCEF] bg-[#F5FAFE]/90 dark:border-[#292e42] dark:bg-[#16161e]/70 p-3.5 transition-colors">
            <div className="flex items-center justify-between gap-2.5">
              <div
                onClick={() =>
                  setRightSidebarTab((prev) => (prev === "rag" ? "progress" : "rag"))
                }
                className="flex items-center gap-2.5 min-w-0 cursor-pointer group"
                title="Toggle Learning Progress / RAG Sources"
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

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setRightSidebarTab((prev) => (prev === "rag" ? "progress" : "rag"))
                  }
                  className={`size-7 rounded-md border flex items-center justify-center transition-colors cursor-pointer ${
                    rightSidebarTab === "rag"
                      ? "border-[#1D6FA5] bg-[#D8EEFA] text-[#0F4C75] dark:border-[#7aa2f7] dark:bg-[#7aa2f7]/20 dark:text-[#7aa2f7]"
                      : "border-[#C5DCEF] bg-[#FFFFFF] text-[#4B6B88] hover:text-[#0F2942] dark:border-[#292e42] dark:bg-[#16161e] dark:text-[#565f89] dark:hover:text-[#c0caf5]"
                  }`}
                  title={rightSidebarTab === "rag" ? "Back to Learning Progress" : "Manage RAG Sources"}
                >
                  <CloudUpload className="size-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 rounded-lg border border-[#C5DCEF] bg-[#E3F0FA] dark:border-[#292e42] dark:bg-[#16161e] p-1 gap-1">
              <button
                type="button"
                onClick={() => setRightSidebarTab("progress")}
                className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  rightSidebarTab === "progress"
                    ? "bg-[#FFFFFF] text-[#1D6FA5] shadow-sm border border-[#8EC5E8] dark:bg-[#7aa2f7] dark:text-[#16161e] dark:border-transparent"
                    : "text-[#4B6B88] hover:text-[#0F2942] dark:text-[#565f89] dark:hover:text-[#c0caf5]"
                }`}
              >
                <BarChart2 className="size-3.5" />
                <span>Learning Progress</span>
              </button>

              <button
                type="button"
                onClick={() => setRightSidebarTab("rag")}
                className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  rightSidebarTab === "rag"
                    ? "bg-[#FFFFFF] text-[#1D6FA5] shadow-sm border border-[#8EC5E8] dark:bg-[#bb9af7] dark:text-[#16161e] dark:border-transparent"
                    : "text-[#4B6B88] hover:text-[#0F2942] dark:text-[#565f89] dark:hover:text-[#c0caf5]"
                }`}
              >
                <Database className="size-3.5" />
                <span>RAG Sources ({activeGroup?.files.length || 0})</span>
              </button>
            </div>
          </div>

          {rightSidebarTab === "progress" && (
            <div className="flex flex-1 flex-col min-h-0 px-4 py-3 overflow-hidden bg-[#F8FBFE] dark:bg-transparent">
              <div className="shrink-0 mb-3 rounded-xl border border-[#C5DCEF] bg-[#FFFFFF] dark:border-[#292e42] dark:bg-[#16161e]/60 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#4B6B88] dark:text-[#565f89] uppercase tracking-wider">
                    Tree Mastery
                  </span>
                  <span className="font-mono text-base font-extrabold text-[#1D6FA5] dark:text-[#7aa2f7] tabular-nums">
                    {completionPercent}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E3F0FA] dark:bg-[#16161e] border border-[#C5DCEF] dark:border-[#292e42]">
                  <div
                    className="h-full rounded-full bg-[#1D6FA5] dark:bg-[#7aa2f7] transition-all duration-500"
                    style={{ width: `${completionPercent}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-[#4B6B88] dark:text-[#565f89]">
                  <span>{activeGroup?.name || "No active course"}</span>
                  <span className="font-mono font-bold text-[#0F2942] dark:text-white tabular-nums">
                    {unlockedCount}/{totalCount} Unlocked
                  </span>
                </div>
              </div>

              <div className="shrink-0 mb-2.5 flex items-center justify-between gap-1">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#4B6B88] dark:text-[#565f89]">
                  Nodes
                </span>
                <div className="flex items-center gap-1 bg-[#E3F0FA] dark:bg-[#16161e] p-0.5 rounded-lg border border-[#C5DCEF] dark:border-[#292e42]">
                  {(
                    [
                      { key: "in_progress", label: `Active (${inProgressNodes.length})` },
                      { key: "completed", label: `Done (${completedNodes.length})` },
                      { key: "all", label: `All (${mergedActiveNodes.length})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setNodeFilter(item.key)}
                      className={`px-2 py-0.5 text-[10px] font-bold rounded font-mono transition-colors cursor-pointer ${
                        nodeFilter === item.key
                          ? "bg-[#FFFFFF] text-[#1D6FA5] border border-[#8EC5E8] dark:bg-[#7aa2f7] dark:text-[#16161e] dark:border-transparent"
                          : "text-[#4B6B88] hover:text-[#0F2942] dark:text-[#565f89] dark:hover:text-[#c0caf5]"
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
                    return (
                      <div
                        key={node.id}
                        onClick={() => {
                          setSelectedResumeNodeId(node.id)
                          handleSelectCanvasNode(node.id)
                        }}
                        className={`group flex items-center justify-between rounded-xl p-3 transition-all cursor-pointer border ${
                          isSelected
                            ? "border-[#1D6FA5] bg-[#D8EEFA] dark:border-[#7aa2f7] dark:bg-[#24283b]"
                            : "border-[#C5DCEF] bg-[#FFFFFF] hover:border-[#1D6FA5]/50 dark:border-[#292e42] dark:bg-[#16161e]/80 dark:hover:border-[#3b4261]"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={`flex size-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${
                              isCompleted
                                ? "bg-[#DCFCE7] text-[#15803D] border border-[#86EFAC] dark:bg-emerald-500/20 dark:text-emerald-400 dark:border-emerald-500/40"
                                : isCurrent
                                ? "bg-[#D8EEFA] text-[#0F4C75] border border-[#8EC5E8] dark:bg-[#60a5fa]/20 dark:text-[#60a5fa] dark:border-[#60a5fa]/40"
                                : "bg-[#F1F5F9] text-[#6B8DAA] border border-[#C5DCEF] dark:bg-[#24283b] dark:text-[#565f89] dark:border-[#292e42]"
                            }`}
                          >
                            {node.shortCode || "01"}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs font-bold leading-snug line-clamp-1 text-[#0F2942] dark:text-[#c0caf5]">
                              {node.label}
                            </h4>
                            <div className="mt-1 flex items-center gap-2 text-[10.5px] font-mono text-[#6B8DAA] dark:text-[#565f89]">
                              <span>{node.target_complexity || node.complexity || "O(N)"}</span>
                              <span>•</span>
                              <span>
                                {node.completedTasks}/{node.totalTasks || 3} Tasks
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="ml-2 shrink-0">
                          {isCompleted ? (
                            <CheckCircle2 className="size-4 text-[#15803D] dark:text-emerald-400" />
                          ) : isCurrent ? (
                            <div className="size-3.5 rounded-full border-2 border-[#1D6FA5] dark:border-[#60a5fa]" />
                          ) : (
                            <Lock className="size-3.5 text-[#6B8DAA] dark:text-[#565f89]" />
                          )}
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-[#6B8DAA] dark:text-[#565f89]">
                    <p>No roadmap generated for this group yet.</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {rightSidebarTab === "rag" && (
            <RagGroupsSidebar
              activeGroup={activeGroup}
              nodeOptions={nodeOptions}
              isProcessing={isGenerating}
              uploadError={uploadError}
              onUploadFilesToActiveGroup={handleUploadFilesToActiveGroup}
              onAddSampleCourses={handleAddSampleCourses}
              onToggleFileRole={handleToggleFileRole}
              onUpdateFilePins={handleUpdateFilePins}
              onDeleteFile={handleDeleteFile}
            />
          )}

          <div className="shrink-0 p-3.5 border-t border-[#D1D8E3] bg-[#F8FAFC] dark:border-[#292e42] dark:bg-[#16161e]/90">
            {isGeneratedReady && targetResumeNode ? (
              <Link
                href={getWorkspaceRouteForNode(targetResumeNode)}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-3 text-xs font-bold text-white shadow-sm transition-all dark:bg-[#7aa2f7] dark:hover:bg-[#89b4fa] dark:text-[#16161e]"
              >
                <span className="truncate">
                  Resume: {targetResumeNode.shortCode ? `${targetResumeNode.shortCode} ` : ""}
                  {targetResumeNode.label}
                </span>
                <ArrowRight className="size-4 stroke-[2.2] shrink-0" />
              </Link>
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
        </aside>
      </main>

      <input
        ref={pinUploadInputRef}
        type="file"
        multiple
        accept=".pdf,application/pdf"
        onChange={(e) => {
          if (ungroundedModalNodeId && e.target.files && e.target.files.length > 0) {
            handleUploadSlideForNode(ungroundedModalNodeId, e.target.files)
          }
          e.target.value = ""
        }}
        className="hidden"
      />

      {refreshToast && (
        <div className="fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-lg border border-[#bb9af7]/50 bg-[#16161e] px-3.5 py-2 font-mono text-xs text-[#c0caf5] shadow-xl">
          <CheckCircle2 className="size-4 text-emerald-400" />
          <span>{refreshToast}</span>
        </div>
      )}

      {isGeneratedReady && ungroundedModalNode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
          onClick={() => {
            setUngroundedModalNodeId(null)
            setShowExistingLinkList(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] overflow-hidden rounded-2xl border border-white/10 bg-[#0d1220]/95 backdrop-blur-md shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3.5">
              <div className="min-w-0">
                <span className="inline-block font-mono text-[10.5px] font-medium text-amber-300/75">
                  No slide linked · {ungroundedModalNode.shortCode || "01"}
                </span>
                <h2 className="mt-1 text-base font-bold tracking-tight text-white">
                  {ungroundedModalNode.label}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Listed in your syllabus, but no lecture slide in{" "}
                  <span className="text-slate-200 font-medium">{activeGroup?.name}</span>{" "}
                  covers this topic yet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUngroundedModalNodeId(null)
                  setShowExistingLinkList(false)
                }}
                aria-label="Close modal"
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-white transition-colors"
              >
                <X className="size-3.5" />
              </button>
            </div>

            <div className="space-y-2.5 px-5 pb-4">
              <button
                type="button"
                onClick={() => pinUploadInputRef.current?.click()}
                className="flex w-full cursor-pointer items-start gap-3 rounded-xl border border-[#7aa2f7]/35 bg-[#7aa2f7]/12 hover:bg-[#7aa2f7]/20 p-3.5 text-left transition-colors"
              >
                <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/15 text-[#7aa2f7]">
                  <CloudUpload className="size-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">
                    Upload Slide for this Node
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-300/85">
                    Attach a lecture PDF to generate grounded theory, quiz &amp; coding tasks.
                  </p>
                </div>
              </button>

              <Link
                href={`${ungroundedModalNode.workspaceHref}?unverified=1`}
                onClick={() => {
                  setUngroundedModalNodeId(null)
                  setShowExistingLinkList(false)
                }}
                className="flex w-full items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] hover:border-white/20 p-3.5 text-left transition-colors"
              >
                <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300">
                  <Sparkles className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      Generate with AI Knowledge
                    </span>
                    <span className="shrink-0 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9.5px] text-amber-300/75">
                      Unverified
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                    Build temporary lessons from base model without slide citations.
                  </p>
                </div>
              </Link>

              {showExistingLinkList && activeGroup && (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5 space-y-1">
                  <span className="block px-1.5 pb-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    Select a PDF in {activeGroup.name} to link:
                  </span>
                  {activeGroup.files
                    .filter((f) => f.role === "lecture")
                    .map((file) => (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() =>
                          handleLinkExistingFileToNode(file.id, ungroundedModalNode.id)
                        }
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/[0.06] transition-colors"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <FileText className="size-3.5 shrink-0 text-[#7aa2f7]" />
                          <span className="truncate">{file.name}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#7aa2f7]">
                          Link
                        </span>
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 bg-white/[0.02] px-5 py-2.5">
              <button
                type="button"
                onClick={() => {
                  const id = ungroundedModalNode.id
                  setUngroundedModalNodeId(null)
                  setShowExistingLinkList(false)
                  setSelectedNodeId(id)
                }}
                className="cursor-pointer font-mono text-[10.5px] text-slate-400 hover:text-slate-200 transition-colors"
              >
                View full node details
              </button>

              {activeGroup &&
                activeGroup.files.some((f) => f.role === "lecture") && (
                  <button
                    type="button"
                    onClick={() => setShowExistingLinkList((prev) => !prev)}
                    className="cursor-pointer font-mono text-[10.5px] text-[#7aa2f7]/85 hover:text-[#7aa2f7] transition-colors"
                  >
                    {showExistingLinkList
                      ? "Hide existing PDFs"
                      : "Or link an existing PDF in this group"}
                  </button>
                )}
            </div>
          </div>
        </div>
      )}

      {isGeneratedReady && popupNode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
          onClick={() => setSelectedNodeId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="popup-node-title"
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[540px] overflow-hidden rounded-xl border bg-surface shadow-2xl ${
              popupNode.status === "locked" ? "border-border" : "border-primary/50"
            }`}
          >
            <div className="flex items-start justify-between gap-4 border-b border-border-subtle bg-surface px-5 py-3.5">
              <div className="flex items-center gap-3.5">
                <div
                  className={`flex size-11 shrink-0 items-center justify-center rounded-full border-2 bg-surface ${
                    popupNode.status === "completed"
                      ? "border-success text-success"
                      : popupNode.status === "current"
                      ? "border-cyan font-mono text-sm font-extrabold text-cyan"
                      : "border-border text-text-muted"
                  }`}
                >
                  {popupNode.status === "completed" && <Check className="size-5 stroke-[2.75]" />}
                  {popupNode.status === "current" && (popupNode.shortCode || "01")}
                  {popupNode.status === "locked" && <Lock className="size-4" />}
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      id="popup-node-title"
                      className="text-lg font-bold tracking-tight text-text-primary"
                    >
                      {popupNode.label}
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        popupNode.status === "completed"
                          ? "bg-success/15 text-success"
                          : popupNode.status === "current"
                          ? "bg-cyan/15 text-cyan"
                          : "bg-border/40 text-text-secondary"
                      }`}
                    >
                      {popupNode.status}
                    </span>
                    {(popupNode.target_complexity || popupNode.complexity) && (
                      <span className="rounded-md border border-border-subtle bg-surface-secondary px-2 py-0.5 font-mono text-[10px] text-cyan">
                        {popupNode.target_complexity || popupNode.complexity}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                    {popupNode.description}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                aria-label="Close pop-up"
                className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border-subtle bg-surface-secondary text-text-secondary transition-colors hover:border-primary hover:text-text-primary"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="px-6 py-4">
              {popupNode.groundingStatus === "update_available" && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-[#bb9af7]/50 bg-[#bb9af7]/10 px-3 py-2 text-xs">
                  <span className="font-medium text-[#bb9af7]">
                    New Lecture document added for this topic.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRefreshNodeWithNewDoc(popupNode.id)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[#bb9af7] px-2.5 py-1 font-mono text-[10.5px] font-bold text-[#16161e] hover:bg-[#bb9af7]/90"
                  >
                    <RefreshCw className="size-3" />
                    <span>Refresh with new doc</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border-subtle bg-surface-secondary/85 p-3 sm:grid-cols-2">
                <div className="flex flex-col justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-text-muted">
                    <GitBranch className="size-3.5 text-primary" />
                    <span>Prerequisites</span>
                  </span>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {popupNode.prerequisiteLabels && popupNode.prerequisiteLabels.length > 0 ? (
                      popupNode.prerequisiteLabels.map((prereqLabel: string) => (
                        <span
                          key={prereqLabel}
                          className="rounded-md border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[10px] font-medium text-primary"
                        >
                          {prereqLabel}
                        </span>
                      ))
                    ) : (
                      <span className="font-mono text-[11px] font-medium text-success">
                        None (Foundation Topic)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-text-secondary">
                      Learning Progress ({popupNode.completedTasks}/{popupNode.totalTasks} Tasks)
                    </span>
                    <span className="font-mono font-bold text-cyan">{popupNode.progress}%</span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface p-0.5">
                    <div
                      className="h-full rounded-full bg-[#7AA2F7] transition-all duration-300"
                      style={{ width: `${popupNode.progress}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3.5 space-y-2 select-none">
                {popupNode.tasks.map(
                  (
                    task: {
                      id: string
                      title: string
                      description: string
                      status: string
                      type: string
                    },
                    idx: number
                  ) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-secondary/75 px-3.5 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            task.status === "completed"
                              ? "bg-success text-surface-secondary"
                              : task.status === "current"
                              ? "bg-cyan text-surface-secondary"
                              : "border border-border bg-surface text-text-muted"
                          }`}
                        >
                          {task.status === "locked" ? <Lock className="size-3" /> : idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`truncate text-xs font-bold sm:text-[13px] ${
                              task.status === "locked" ? "text-text-secondary" : "text-text-primary"
                            }`}
                          >
                            {task.title}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-text-muted">
                            {task.description}
                          </p>
                        </div>
                      </div>

                      <span className="shrink-0 rounded-md border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-cyan">
                        {task.type}
                      </span>
                    </div>
                  )
                )}
              </div>

              {popupNode.status === "locked" ? (
                <button
                  type="button"
                  disabled
                  className="mt-4 flex h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-border-subtle bg-surface-secondary px-4 text-xs font-semibold text-text-muted select-none sm:text-sm"
                >
                  <Lock className="size-4 shrink-0 text-text-muted" />
                  <span className="truncate">
                    Locked — Complete{" "}
                    {popupNode.prerequisiteLabels && popupNode.prerequisiteLabels.length > 0
                      ? popupNode.prerequisiteLabels.join(" & ")
                      : "Prerequisites"}{" "}
                    to Unlock
                  </span>
                </button>
              ) : (
                <Link
                  href={popupNode.workspaceHref}
                  className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-bold text-surface-secondary transition-all hover:bg-primary-hover"
                >
                  <ArrowRight className="size-4 stroke-[2.5]" />
                  <span>Enter Workspace</span>
                </Link>
              )}
            </div>
          </div>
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
