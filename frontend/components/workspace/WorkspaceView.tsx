"use client"

import * as React from "react"
import Link from "next/link"
import { WorkspaceOnboardingTip } from "@/components/OnboardingTour"
import { WorkspacePageSkeleton } from "@/components/PageSkeletons"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import Editor, { loader, type OnMount, type BeforeMount } from "@monaco-editor/react"

if (typeof window !== "undefined") {
  loader.config({ paths: { vs: "/monaco/vs" } })
}
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  BarChart2,
  BookOpen,
  Bot,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  FileText,
  HelpCircle,
  History,
  Layers,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Target,
  Terminal,
  X,
} from "lucide-react"
import { UserProfileMenu } from "@/components/user-profile-menu"
import { ActionButton } from "@/components/ui/action-button"
import { useTheme } from "next-themes"
import themeConfig from "@/config/theme.config.json"
import { SocraticTutorPanel } from "@/components/workspace/SocraticTutorPanel"
import { ProblemDescriptionPanel } from "@/components/workspace/ProblemDescriptionPanel"
import { SubmissionsHistoryPanel } from "@/components/workspace/SubmissionsHistoryPanel"
import { SubmissionReviewModal } from "@/components/workspace/SubmissionReviewModal"
import { CodeAnalysisPanel } from "@/components/workspace/CodeAnalysisPanel"
import { GridVisualizerCanvas } from "@/components/workspace/GridVisualizerCanvas"
import { TraceInspectorPanel } from "@/components/workspace/TraceInspectorPanel"
import { PlaybackConsolePanel } from "@/components/workspace/PlaybackConsolePanel"
import {
  TheoryInlineText,
  TheoryMarkdownView,
} from "@/components/workspace/TheoryMarkdownView"
import type { ExecutionTrace } from "@/lib/visualizerTypes"
import { normalizeTaskToProblemDetail } from "@/lib/problemDetail"
import {
  runCode,
  submitCode,
  fetchNodeSubmissions,
  fetchTaskProblemVersion,
  fetchVisualizerTrace,
  resolveWorkspaceSession,
  fetchNodeWithTasks,
  fetchTaskDetail,
  generateNodeTasks,
  regenerateNodeQuiz,
  regenerateNodeCoding,
  evaluateQuizAnswer,
  submitQuizAttempt,
  syncTaskProgressToSupabase,
  updateUserProgress,
  type ExecutionResult,
  type NodeProblemVersion,
  type SubmissionRecord,
} from "@/services"
import { isCapstoneRoadmapNode } from "@/lib/graphLayout"
import { dispatchGamificationRewards } from "@/services/gamificationService"
import type { ZeroCodingContext, ZeroQuizContext } from "@/services/tutorService"
import { useAuth, useUserProgress, useCodeRunner, useNodeVitality } from "@/hooks"
import { cn } from "@/lib"
import { triggerTaskCelebration } from "@/lib/celebration"
import {
  getCachedWorkspaceNode,
  markCachedWorkspaceTaskCompleted,
  setCachedWorkspaceNode,
} from "@/lib/roadmapCache"
import {
  buildWorkspaceUrl,
  resolveDbNodeId,
  resolveTaskBySegment,
} from "@/lib/workspaceUrl"
import { BRAND } from "@/config/brand"
import { BrandLogo } from "@/components/brand-logo"
import { ThemeToggleButton } from "@/components/theme-toggle-button"
import { getSocraticTutorProfile } from "@/mocks/socraticTutorData"

/**
 * Cáº¥u hÃ¬nh cÃ¡c Ä‘Æ°á»ng dáº«n Ä‘iá»u hÆ°á»›ng (href) trong trang Workspace.
 */
export const WORKSPACE_LINKS = {
  brand: "/",
  backToSkillTree: "/roadmap",
  profile: "/?auth=login",
} as const

export type WorkspaceMode = "theory" | "quiz" | "coding"

/**
 * HÃ m tÃ­nh tá»a Ä‘á»™ Ä‘oáº¡n tháº³ng ná»‘i tÃ¢m 2 Ä‘Æ°á»ng trÃ²n (luÃ´n tháº³ng vÃ  vuÃ´ng gÃ³c 90Â° vá»›i tiáº¿p tuyáº¿n).
 */
function getCircleEdge(
  x1: number,
  y1: number,
  r1: number,
  x2: number,
  y2: number,
  r2: number
) {
  const dx = x2 - x1
  const dy = y2 - y1
  const dist = Math.hypot(dx, dy)
  if (dist === 0) return { x1, y1, x2, y2 }
  const ux = dx / dist
  const uy = dy / dist
  return {
    x1: x1 + ux * r1,
    y1: y1 + uy * r1,
    x2: x2 - ux * r2,
    y2: y2 - uy * r2,
  }
}

/**
 * Cáº¥u hÃ¬nh báº£ng mÃ u Tokyo Night chuáº©n VSCode cho Monaco Editor.
 */
const handleEditorBeforeMount: BeforeMount = (monaco) => {
  // 1. OffByOne Tokyo Night Dark Theme
  monaco.editor.defineTheme("offbyone-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "BB9AF7" },
      { token: "keyword.directive", foreground: "BB9AF7" },
      { token: "type", foreground: "7AA2F7" },
      { token: "type.identifier", foreground: "73DACA" },
      { token: "identifier", foreground: "C0CAF5" },
      { token: "number", foreground: "FF9E64" },
      { token: "string", foreground: "9ECE6A" },
      { token: "comment", foreground: "565F89", fontStyle: "italic" },
      { token: "delimiter", foreground: "89DDFF" },
      { token: "operator", foreground: "89DDFF" },
    ],
    colors: {
      "editor.background": themeConfig.dark.monaco.background,
      "editor.foreground": themeConfig.dark.monaco.foreground,
      "editor.lineHighlightBackground": themeConfig.dark.monaco.lineHighlightBackground,
      "editor.selectionBackground": themeConfig.dark.monaco.selectionBackground,
      "editorLineNumber.foreground": themeConfig.dark.monaco.lineNumber,
      "editorLineNumber.activeForeground": themeConfig.dark.monaco.lineNumberActive,
      "editorCursor.foreground": themeConfig.dark.monaco.cursor,
      "editorGutter.background": themeConfig.dark.monaco.gutterBackground,
      "scrollbarSlider.background": themeConfig.dark.monaco.scrollbarSlider,
      "scrollbarSlider.hoverBackground": themeConfig.dark.monaco.scrollbarSliderHover,
      "scrollbarSlider.activeBackground": themeConfig.dark.monaco.scrollbarSliderActive,
    },
  })

  // 2. OffByOne Crisp Developer Slate Light Theme
  monaco.editor.defineTheme("offbyone-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "7C3AED" },
      { token: "keyword.directive", foreground: "7C3AED" },
      { token: "type", foreground: "4F46E5" },
      { token: "type.identifier", foreground: "0284C7" },
      { token: "identifier", foreground: "0F172A" },
      { token: "number", foreground: "D97706" },
      { token: "string", foreground: "059669" },
      { token: "comment", foreground: "64748B", fontStyle: "italic" },
      { token: "delimiter", foreground: "0284C7" },
      { token: "operator", foreground: "0284C7" },
    ],
    colors: {
      "editor.background": themeConfig.light.monaco.background,
      "editor.foreground": themeConfig.light.monaco.foreground,
      "editor.lineHighlightBackground": themeConfig.light.monaco.lineHighlightBackground,
      "editor.selectionBackground": themeConfig.light.monaco.selectionBackground,
      "editorLineNumber.foreground": themeConfig.light.monaco.lineNumber,
      "editorLineNumber.activeForeground": themeConfig.light.monaco.lineNumberActive,
      "editorCursor.foreground": themeConfig.light.monaco.cursor,
      "editorGutter.background": themeConfig.light.monaco.gutterBackground,
      "scrollbarSlider.background": themeConfig.light.monaco.scrollbarSlider,
      "scrollbarSlider.hoverBackground": themeConfig.light.monaco.scrollbarSliderHover,
      "scrollbarSlider.activeBackground": themeConfig.light.monaco.scrollbarSliderActive,
    },
  })

  // Backwards compatibility alias
  monaco.editor.defineTheme("tokyo-night", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: { "editor.background": themeConfig.dark.monaco.background },
  })
}

interface WorkspaceViewProps {
  nodeId?: string
  taskId?: string
}

function WorkspaceViewInner({
  nodeId: propNodeId,
  taskId: propTaskId,
}: WorkspaceViewProps) {
  const router = useRouter()
  const params = useParams<{ nodeId?: string; taskId?: string }>()
  const searchParams = useSearchParams()
  const { currentUser, isAuthenticated, isInitializing } = useAuth()
  const { resolvedTheme } = useTheme()
  const monacoTheme = resolvedTheme === "light" ? "offbyone-light" : "offbyone-dark"
  const {
    userProgress,
    isProgressLoaded,
    saveQuizAnswer,
    saveCodeDraft,
    saveHints,
    completeTask,
  } = useUserProgress()

  const rawNodeParam = propNodeId || params?.nodeId || "avl-tree"
  const rawTaskParam = propTaskId || params?.taskId || ""
  const groupPrefixParam = searchParams.get("g")
  const resolvedNodeId = resolveDbNodeId(rawNodeParam, groupPrefixParam)
  const resolvedTaskId = rawTaskParam

  // Protected Route: YÃªu cáº§u phiÃªn ngÆ°á»i dÃ¹ng hoáº·c Guest. Admin redirect vá» /admin.
  React.useEffect(() => {
    if (!isInitializing && !isAuthenticated) {
      router.replace("/?auth=login")
      return
    }
    if (!isInitializing && isAuthenticated && currentUser?.role === "admin") {
      router.replace("/admin")
    }
  }, [isInitializing, isAuthenticated, currentUser, router])

  const cachedWorkspaceNode = React.useMemo(
    () => getCachedWorkspaceNode(currentUser?.id, resolvedNodeId),
    [currentUser?.id, resolvedNodeId]
  )

  const [dynamicNode, setDynamicNode] = React.useState<any>(() => cachedWorkspaceNode)
  const [isLoadingNode, setIsLoadingNode] = React.useState<boolean>(() => !cachedWorkspaceNode)
  const [nodeLoadError, setNodeLoadError] = React.useState<string | null>(null)
  const [nodeRetryNonce, setNodeRetryNonce] = React.useState<number>(0)
  const [dynamicTaskDetail, setDynamicTaskDetail] = React.useState<any>(null)

  React.useEffect(() => {
    if (isInitializing || !isAuthenticated) return
    let isCancelled = false

    const cached = getCachedWorkspaceNode(currentUser?.id, resolvedNodeId)
    if (cached && nodeRetryNonce === 0) {
      setDynamicNode(cached)
      setNodeLoadError(null)
      setIsLoadingNode(false)
    } else {
      setIsLoadingNode(true)
      setNodeLoadError(null)
    }

    fetchNodeWithTasks(resolvedNodeId)
      .then((fetched) => {
        if (isCancelled) return
        if (fetched) {
          setDynamicNode(fetched)
          setCachedWorkspaceNode(currentUser?.id, resolvedNodeId, fetched)
          if (currentUser?.id && Array.isArray(fetched.tasks)) {
            const serverDoneIds = fetched.tasks
              .filter(
                (t: any) =>
                  t?.id && (t.status === "completed" || t.completed === true)
              )
              .map((t: any) => String(t.id))
            if (serverDoneIds.length > 0) {
              updateUserProgress(currentUser, (prev) => {
                const missing = serverDoneIds.filter(
                  (id: string) => !prev.completedTasks?.[id]
                )
                if (missing.length === 0) return prev
                const nextCompleted = { ...(prev.completedTasks || {}) }
                for (const id of missing) {
                  nextCompleted[id] = true
                }
                return {
                  ...prev,
                  completedTasks: nextCompleted,
                }
              })
            }
          }
          setNodeLoadError(null)
        } else if (!cached) {
          setDynamicNode(null)
          setNodeLoadError("This lesson could not be found.")
        }
        setIsLoadingNode(false)
      })
      .catch((err: any) => {
        if (isCancelled) return
        if (!cached) {
          setDynamicNode(null)
          setNodeLoadError(
            err?.message || "Failed to load lesson data from the server. Please try again."
          )
        }
        setIsLoadingNode(false)
      })
    return () => {
      isCancelled = true
    }
  }, [resolvedNodeId, currentUser?.id, isInitializing, isAuthenticated, nodeRetryNonce])

  const { node, activeTask, taskDetail: fallbackTaskDetail } = React.useMemo(
    () =>
      resolveWorkspaceSession(
        resolvedNodeId,
        resolvedTaskId,
        userProgress,
        dynamicNode ? [dynamicNode] : null
      ),
    [resolvedNodeId, resolvedTaskId, userProgress, dynamicNode]
  )

  const hasLoadedRealNode = Boolean(dynamicNode && dynamicNode.id === resolvedNodeId)
  const vitality = useNodeVitality(currentUser?.id, node.id)
  const [dismissedStuckTasks, setDismissedStuckTasks] = React.useState<Record<string, boolean>>({})
  const [quizFailedAttempts, setQuizFailedAttempts] = React.useState<number>(0)
  const [codingLocalFailedAttempts, setCodingLocalFailedAttempts] = React.useState<number>(0)

  React.useEffect(() => {
    if (typeof window === "undefined") return
    const uid = currentUser?.id || "anon"
    try {
      const qRaw = window.localStorage.getItem(`offbyone_quiz_attempts_${uid}_${node.id}`)
      const qParsed = qRaw ? parseInt(qRaw, 10) : 0
      setQuizFailedAttempts(Number.isFinite(qParsed) && qParsed > 0 ? qParsed : 0)
    } catch {
      setQuizFailedAttempts(0)
    }
    try {
      const cRaw = window.localStorage.getItem(`offbyone_coding_attempts_${uid}_${node.id}`)
      const cParsed = cRaw ? parseInt(cRaw, 10) : 0
      setCodingLocalFailedAttempts(Number.isFinite(cParsed) && cParsed > 0 ? cParsed : 0)
    } catch {
      setCodingLocalFailedAttempts(0)
    }
  }, [currentUser?.id, node.id])

  const incrementQuizFailedAttempts = React.useCallback(() => {
    setQuizFailedAttempts((prev) => {
      const next = prev + 1
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(
            `offbyone_quiz_attempts_${currentUser?.id || "anon"}_${node.id}`,
            String(next)
          )
        } catch {}
      }
      return next
    })
  }, [currentUser?.id, node.id])

  const incrementCodingFailedAttempts = React.useCallback(() => {
    setCodingLocalFailedAttempts((prev) => {
      const next = prev + 1
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(
            `offbyone_coding_attempts_${currentUser?.id || "anon"}_${node.id}`,
            String(next)
          )
        } catch {}
      }
      return next
    })
  }, [currentUser?.id, node.id])
  const expectedTaskTypes = React.useMemo<WorkspaceMode[]>(() => {
    const rawExpected =
      (dynamicNode as any)?.expectedTaskTypes ||
      (dynamicNode as any)?.expected_task_types ||
      (node as any)?.expectedTaskTypes ||
      (node as any)?.socraticProfile?.expected_task_types
    if (Array.isArray(rawExpected) && rawExpected.length > 0) {
      const cleaned = rawExpected
        .map((t: any) => String(t).toLowerCase())
        .filter((t: string): t is WorkspaceMode => t === "theory" || t === "quiz" || t === "coding")
      if (cleaned.length > 0) return cleaned
    }
    const explicitHasCoding =
      typeof (dynamicNode as any)?.hasCoding === "boolean"
        ? (dynamicNode as any).hasCoding
        : typeof (node as any)?.hasCoding === "boolean"
        ? (node as any).hasCoding
        : typeof (node as any)?.socraticProfile?.has_coding === "boolean"
        ? (node as any).socraticProfile.has_coding
        : null
    if (explicitHasCoding !== null) {
      return explicitHasCoding ? ["theory", "quiz", "coding"] : ["theory", "quiz"]
    }
    return node.tasks.some((t) => t.type === "coding")
      ? ["theory", "quiz", "coding"]
      : ["theory", "quiz"]
  }, [dynamicNode, node])

  const nodeExpectsCoding = expectedTaskTypes.includes("coding")

  const [pendingTabMode, setPendingTabMode] = React.useState<"quiz" | "coding" | null>(() => {
    const seg = String(rawTaskParam || "").toLowerCase()
    return seg === "quiz" || seg === "coding" ? seg : null
  })

  React.useEffect(() => {
    const seg = String(rawTaskParam || "").toLowerCase()
    if (!hasLoadedRealNode) return
    if (seg === "coding" && !nodeExpectsCoding) {
      setPendingTabMode(null)
      return
    }
    if (seg === "quiz" || seg === "coding") {
      const exists = node.tasks.some((t) => t.type === seg)
      setPendingTabMode(exists ? null : seg)
    } else if (pendingTabMode === "coding" && !nodeExpectsCoding) {
      setPendingTabMode(null)
    } else if (pendingTabMode && node.tasks.some((t) => t.type === pendingTabMode)) {
      const arrived = node.tasks.find((t) => t.type === pendingTabMode)
      setPendingTabMode(null)
      if (arrived) {
        router.replace(buildWorkspaceUrl(resolvedNodeId, arrived))
      }
    }
  }, [hasLoadedRealNode, rawTaskParam, node.tasks, pendingTabMode, nodeExpectsCoding, resolvedNodeId, router])

  React.useEffect(() => {
    if (!hasLoadedRealNode || !resolvedNodeId) return
    const isCourseNode = Boolean(dynamicNode?.groupId || resolvedNodeId.includes("_"))
    if (!isCourseNode) return
    const presentTypes = new Set(node.tasks.map((t) => t.type))
    const hasTheory = presentTypes.has("theory")
    const missingExpected = expectedTaskTypes.some((t) => !presentTypes.has(t))
    const needsPoll = Boolean(pendingTabMode) || (hasTheory && missingExpected)
    if (!needsPoll) return

    let isCancelled = false
    let ticks = 0
    const maxTicks = 25

    const timer = window.setInterval(() => {
      if (isCancelled || ticks >= maxTicks) {
        window.clearInterval(timer)
        return
      }
      ticks += 1
      fetchNodeWithTasks(resolvedNodeId)
        .then((fetched) => {
          if (isCancelled || !fetched) return
          setDynamicNode(fetched)
          setCachedWorkspaceNode(currentUser?.id, resolvedNodeId, fetched)
          const fetchedTypes = new Set((fetched.tasks || []).map((t: any) => t.type))
          if (pendingTabMode && fetchedTypes.has(pendingTabMode)) {
            const arrived = (fetched.tasks || []).find((t: any) => t.type === pendingTabMode)
            setPendingTabMode(null)
            if (arrived) {
              router.replace(buildWorkspaceUrl(resolvedNodeId, arrived))
            }
          }
          if (expectedTaskTypes.every((t) => fetchedTypes.has(t))) {
            window.clearInterval(timer)
          }
        })
        .catch(() => {})
    }, 3500)

    return () => {
      isCancelled = true
      window.clearInterval(timer)
    }
  }, [
    hasLoadedRealNode,
    resolvedNodeId,
    dynamicNode?.groupId,
    node.tasks,
    expectedTaskTypes,
    pendingTabMode,
    currentUser?.id,
    router,
  ])

  React.useEffect(() => {
    if (!hasLoadedRealNode || !activeTask?.id) return
    const isLegacyNode = rawNodeParam.includes("_")
    const isLegacyTask = !rawTaskParam || rawTaskParam.includes("-task-")
    if (!isLegacyNode && !isLegacyTask) return

    const extraParams: Record<string, string> = {}
    searchParams.forEach((value, key) => {
      if (key !== "g") extraParams[key] = value
    })
    const matchedTask = resolveTaskBySegment(node.tasks, rawTaskParam) || activeTask
    const cleanUrl = buildWorkspaceUrl(resolvedNodeId, matchedTask, extraParams)
    router.replace(cleanUrl)
  }, [
    hasLoadedRealNode,
    activeTask,
    node.tasks,
    rawNodeParam,
    rawTaskParam,
    resolvedNodeId,
    searchParams,
    router,
  ])

  React.useEffect(() => {
    if (isProgressLoaded && !isLoadingNode && !hasLoadedRealNode && !nodeLoadError && node?.status === "locked") {
      router.replace("/roadmap")
    }
  }, [isProgressLoaded, isLoadingNode, hasLoadedRealNode, nodeLoadError, node?.status, router])

  const [isLoadingTaskDetail, setIsLoadingTaskDetail] = React.useState(false)
  const [taskDetailError, setTaskDetailError] = React.useState<string | null>(null)
  const [isTransitioningToQuiz, setIsTransitioningToQuiz] = React.useState(false)
  const [quizTransitionError, setQuizTransitionError] = React.useState<string | null>(null)
  const pendingTheoryCompletionIdRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    let isCancelled = false
    setDynamicTaskDetail(null)
    setTaskDetailError(null)
    if (!hasLoadedRealNode || !activeTask?.id) {
      setIsLoadingTaskDetail(false)
      return
    }
    setIsLoadingTaskDetail(true)
    fetchTaskDetail(activeTask.id)
      .then((detail) => {
        if (!isCancelled && detail) {
          setDynamicTaskDetail(detail)
        }
      })
      .catch((err) => {
        if (!isCancelled) {
          setTaskDetailError(
            err instanceof Error
              ? err.message
              : "Failed to load lesson data. Please try again."
          )
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoadingTaskDetail(false)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [hasLoadedRealNode, node.id, activeTask?.id, nodeRetryNonce])

  const taskDetail = dynamicTaskDetail || fallbackTaskDetail

  const rawMode = String(
    activeTask?.type || taskDetail?.type || "theory"
  ).toLowerCase()
  const activeMode: WorkspaceMode =
    rawMode === "quiz" || rawMode === "coding" ? rawMode : "theory"

  const [isRegeneratingNodeTasks, setIsRegeneratingNodeTasks] = React.useState(false)

  // á»ž Task Quiz, lÆ°u trá»¯ vÃ  khÃ´i phá»¥c tráº¡ng thÃ¡i tá»«ng cÃ¢u há»i (Q1, Q2, Q3)
  const [quizQuestionsMap, setQuizQuestionsMap] = React.useState<
    Record<
      string,
      {
        selected: string | null
        checked: boolean
        isCorrect: boolean
        correctOption?: string | number | null
        explanation?: string | null
      }
    >
  >({})
  const [isEvaluatingQuiz, setIsEvaluatingQuiz] = React.useState<boolean>(false)
  const [quizQuestionIndex, setQuizQuestionIndex] = React.useState<number>(0)
  const [quizShuffleNonce, setQuizShuffleNonce] = React.useState<number>(0)
  const [isQuizSubmitted, setIsQuizSubmitted] = React.useState<boolean>(false)
  const [showUnansweredConfirm, setShowUnansweredConfirm] = React.useState<boolean>(false)
  const [copiedTheoryCode, setCopiedTheoryCode] = React.useState<boolean>(false)

  // Ref theo dÃµi Task ID hiá»‡n táº¡i Ä‘á»ƒ chá»‘ng reset káº¿t quáº£ executionResult khi Alt-Tab / focus láº¡i
  const activeTaskIdRef = React.useRef(activeTask.id)
  const activeTaskVersionRef = React.useRef<string>("")

  const taskContentVersion = React.useMemo(() => {
    const updatedTag = String(
      taskDetail?.updatedAt || taskDetail?.updated_at || taskDetail?.createdAt || ""
    )
    let signature = `${activeTask.id}|${updatedTag}|`
    if (activeMode === "quiz") {
      const qs = Array.isArray(taskDetail?.questions) ? taskDetail.questions : []
      signature += qs
        .map(
          (q: any) =>
            `${q?.question || q?.questionPrompt || q?.prompt || ""}:${
              Array.isArray(q?.options)
                ? q.options.map((o: any) => `${o?.id || ""}=${o?.text || ""}`).join(",")
                : ""
            }`
        )
        .join("||")
    } else if (activeMode === "coding") {
      signature += [
        taskDetail?.problemStatement || "",
        taskDetail?.problem?.description || "",
        typeof taskDetail?.description === "string" ? taskDetail.description : "",
        taskDetail?.starterCode || taskDetail?.initialCode || "",
      ].join("|")
    } else {
      signature += String(taskDetail?.markdownContent || taskDetail?.title || "")
    }
    let hash = 2166136261
    for (let i = 0; i < signature.length; i += 1) {
      hash ^= signature.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(36)
  }, [activeTask.id, activeMode, taskDetail])

  // Helper kiá»ƒm tra má»™t task Ä‘Ã£ hoÃ n thÃ nh chÆ°a (bá»n vá»¯ng qua completedTasks hoáº·c initial status)
  const isTaskCompleted = React.useCallback(
    (taskId: string, initialStatus?: string, initialCompleted?: boolean) => {
      return (
        initialStatus === "completed" ||
        initialCompleted === true ||
        Boolean(userProgress?.completedTasks?.[taskId])
      )
    },
    [userProgress?.completedTasks]
  )

  // Topic tasks progress count: chá»‰ Ä‘áº¿m cÃ¡c task thá»±c sá»± Ä‘Ã£ hoÃ n thÃ nh
  const completedTasksCount = React.useMemo(() => {
    const counted = node.tasks.filter((t) =>
      isTaskCompleted(t.id, t.status, (t as any).completed)
    ).length
    if (
      counted === 0 &&
      dynamicNode?.id === node.id &&
      typeof dynamicNode?.completedTasks === "number" &&
      dynamicNode.completedTasks > 0
    ) {
      return Math.min(dynamicNode.completedTasks, node.tasks.length)
    }
    return counted
  }, [node.id, node.tasks, isTaskCompleted, dynamicNode?.id, dynamicNode?.completedTasks])

  // Connected Stepper items resolver with strict "No Reverse Lock" guarantees
  const stepperTasks = React.useMemo(() => {
    const items = node.tasks.map((taskItem, idx) => {
      const isActive = !pendingTabMode && taskItem.id === activeTask.id
      const isDone = isTaskCompleted(taskItem.id, taskItem.status, (taskItem as any).completed)

      // Äiá»u kiá»‡n má»Ÿ khÃ³a (Unlock):
      // - Task 0 (Theory): LuÃ´n luÃ´n má»Ÿ
      // - Task > 0: Má»Ÿ náº¿u táº¥t cáº£ task trÆ°á»›c Ä‘Ã³ Ä‘Ã£ hoÃ n thÃ nh (allPreviousDone)
      //   HOáº¶C chÃ­nh task nÃ y Ä‘Ã£ tá»«ng hoÃ n thÃ nh (isDone)
      //   HOáº¶C báº¥t ká»³ task nÃ o sau Ä‘Ã³ Ä‘Ã£ hoÃ n thÃ nh (anyLaterDone)
      //   HOáº¶C ngÆ°á»i dÃ¹ng Ä‘ang Ä‘á»©ng xem chÃ­nh task nÃ y (isActive)
      const allPreviousDone = node.tasks
        .slice(0, idx)
        .every((prev) => isTaskCompleted(prev.id, prev.status, (prev as any).completed))
      const anyLaterDone = node.tasks
        .slice(idx + 1)
        .some((later) => isTaskCompleted(later.id, later.status, (later as any).completed))

      const isLocked = !isDone && !isActive && !allPreviousDone && !anyLaterDone
      const isAvailable = !isLocked && !isDone && !isActive

      let taskIcon = <BookOpen className="size-3" />
      let typeLabel = "Theory"
      if (taskItem.type === "quiz") {
        taskIcon = <HelpCircle className="size-3" />
        typeLabel = "Quiz"
      } else if (taskItem.type === "coding") {
        taskIcon = <Code2 className="size-3" />
        typeLabel = "Coding"
      }

      return {
        ...taskItem,
        idx,
        isActive,
        isDone,
        isLocked,
        isAvailable,
        isPending: false,
        taskIcon,
        typeLabel,
      }
    })

    if (hasLoadedRealNode && (dynamicNode?.groupId || resolvedNodeId.includes("_"))) {
      const presentTypes = new Set(items.map((item) => item.type))
      if (expectedTaskTypes.includes("quiz") && !presentTypes.has("quiz")) {
        items.push({
          id: "__pending_quiz__",
          title: "Quiz",
          description: "",
          type: "quiz",
          status: "locked",
          idx: items.length,
          isActive: pendingTabMode === "quiz",
          isDone: false,
          isLocked: false,
          isAvailable: pendingTabMode !== "quiz",
          isPending: true,
          taskIcon: <Loader2 className="size-3 animate-spin text-[#7aa2f7]" />,
          typeLabel: "Quiz",
        })
      }
      if (nodeExpectsCoding && !presentTypes.has("coding")) {
        items.push({
          id: "__pending_coding__",
          title: "Coding",
          description: "",
          type: "coding",
          status: "locked",
          idx: items.length,
          isActive: pendingTabMode === "coding",
          isDone: false,
          isLocked: false,
          isAvailable: pendingTabMode !== "coding",
          isPending: true,
          taskIcon: <Loader2 className="size-3 animate-spin text-[#7aa2f7]" />,
          typeLabel: "Coding",
        })
      }
    }

    const TASK_TYPE_ORDER: Record<string, number> = { theory: 0, quiz: 1, coding: 2 }
    return items
      .sort(
        (a, b) =>
          (TASK_TYPE_ORDER[String(a.type).toLowerCase()] ?? 99) -
          (TASK_TYPE_ORDER[String(b.type).toLowerCase()] ?? 99)
      )
      .map((item, canonicalIdx) => ({ ...item, idx: canonicalIdx }))
  }, [
    node.tasks,
    activeTask.id,
    isTaskCompleted,
    pendingTabMode,
    hasLoadedRealNode,
    dynamicNode?.groupId,
    resolvedNodeId,
    expectedTaskTypes,
    nodeExpectsCoding,
  ])

  React.useEffect(() => {
    setQuizQuestionIndex(0)
    setQuizShuffleNonce(0)
    setShowUnansweredConfirm(false)
  }, [resolvedNodeId, activeTask?.id])

  const quizQuestions = React.useMemo(() => {
    if (activeMode !== "quiz") return []
    if (Array.isArray(taskDetail?.questions) && taskDetail.questions.length > 0) {
      return taskDetail.questions
        .map((q: any, idx: number) => {
          const rawOpts = Array.isArray(q?.options)
            ? q.options
            : Array.isArray(q?.choices)
            ? q.choices
            : []
          const normalizedOpts = rawOpts
            .filter((o: any) => o && (typeof o === "object" || typeof o === "string"))
            .map((o: any, oIdx: number) =>
              typeof o === "string"
                ? { id: ["A", "B", "C", "D"][oIdx] || String(oIdx + 1), text: o }
                : {
                    ...o,
                    id: String(o.id || ["A", "B", "C", "D"][oIdx] || oIdx + 1),
                    text: String(o.text ?? o.label ?? ""),
                  }
            )
          if (quizShuffleNonce > 0 && normalizedOpts.length > 1) {
            for (let i = normalizedOpts.length - 1; i > 0; i -= 1) {
              const j = Math.floor(Math.random() * (i + 1))
              const tmp = normalizedOpts[i]
              normalizedOpts[i] = normalizedOpts[j]
              normalizedOpts[j] = tmp
            }
          }
          return {
            prompt:
              q?.question ||
              q?.prompt ||
              q?.questionPrompt ||
              `Question ${idx + 1} for ${node.label}`,
            options: normalizedOpts,
            explanation: q?.explanation || q?.hints?.correct || "",
            clue:
              q?.hint ||
              q?.clue ||
              q?.hints?.incorrect ||
              "Please review the theory notes and lecture slide references.",
          }
        })
        .filter((q: any) => Array.isArray(q.options) && q.options.length >= 2)
    }
    return []
  }, [activeMode, taskDetail, node.label, quizShuffleNonce])

  const currentQ = quizQuestions[quizQuestionIndex] || quizQuestions[0]
  const currentQKey = `Q${quizQuestionIndex + 1}`
  const currentQState = quizQuestionsMap[currentQKey] || {
    selected: null,
    checked: false,
    isCorrect: false,
  }
  const currentQSelectedOption = currentQState.selected
  const isCurrentQChecked = currentQState.checked
  const isCurrentQCorrect = currentQState.isCorrect

  const correctQuizQuestionsCount = React.useMemo(() => {
    return quizQuestions.filter((_: any, idx: number) => quizQuestionsMap[`Q${idx + 1}`]?.isCorrect === true).length
  }, [quizQuestions, quizQuestionsMap])

  const answeredQuizQuestionsCount = React.useMemo(() => {
    return quizQuestions.filter((_: any, idx: number) => Boolean(quizQuestionsMap[`Q${idx + 1}`]?.selected)).length
  }, [quizQuestions, quizQuestionsMap])

  const unansweredQuizIndices = React.useMemo(() => {
    return quizQuestions
      .map((_: any, idx: number) => idx)
      .filter((idx: number) => !quizQuestionsMap[`Q${idx + 1}`]?.selected)
  }, [quizQuestions, quizQuestionsMap])

  const allQuizQuestionsSelected =
    quizQuestions.length > 0 && unansweredQuizIndices.length === 0
  const quizRequiredCorrectCount = Math.ceil(quizQuestions.length * 0.75)
  const isQuizFullyCompleted =
    isQuizSubmitted &&
    quizQuestions.length > 0 &&
    correctQuizQuestionsCount >= quizRequiredCorrectCount
  const isQuizFailed =
    isQuizSubmitted &&
    quizQuestions.length > 0 &&
    correctQuizQuestionsCount < quizRequiredCorrectCount

  const [activeProblemOverride, setActiveProblemOverride] = React.useState<{
    problemId: string
    title: string
    isArchived: boolean
    taskPayload: any
  } | null>(null)
  const effectiveTaskDetail = activeProblemOverride?.taskPayload || taskDetail
  const activeProblemId: string | null =
    activeProblemOverride?.problemId || effectiveTaskDetail?.problemId || null
  const activeDraftKey = activeProblemOverride
    ? `${activeTask.id}__${activeProblemOverride.problemId}`
    : activeTask.id

  const [codingLeftTab, setCodingLeftTab] = React.useState<"description" | "submissions">(
    () => (searchParams.get("tab") === "submissions" ? "submissions" : "description")
  )
  const [nodeSubmissions, setNodeSubmissions] = React.useState<SubmissionRecord[]>([])
  const [nodeProblems, setNodeProblems] = React.useState<NodeProblemVersion[]>([])
  const [isLoadingSubmissions, setIsLoadingSubmissions] = React.useState<boolean>(false)
  const [submissionsError, setSubmissionsError] = React.useState<string | null>(null)
  const [selectedProblemFilter, setSelectedProblemFilter] = React.useState<string>("all")
  const [reviewingSubmission, setReviewingSubmission] =
    React.useState<SubmissionRecord | null>(null)

  const failedSubmissionsCount = React.useMemo(
    () =>
      nodeSubmissions.filter(
        (s) =>
          String(s.verdict || "").toUpperCase() !== "AC" &&
          String(s.status || "").toLowerCase() !== "success"
      ).length,
    [nodeSubmissions]
  )
  const codingFailedAttempts = Math.max(codingLocalFailedAttempts, failedSubmissionsCount)

  const isQuizTaskCompleted = React.useMemo(() => {
    const quizTask = node.tasks.find((t) => t.type === "quiz")
    return quizTask
      ? isTaskCompleted(quizTask.id, quizTask.status, (quizTask as any).completed)
      : false
  }, [node.tasks, isTaskCompleted])

  const isCodingTaskCompleted = React.useMemo(() => {
    const codingTask = node.tasks.find((t) => t.type === "coding")
    return codingTask
      ? isTaskCompleted(codingTask.id, codingTask.status, (codingTask as any).completed)
      : false
  }, [node.tasks, isTaskCompleted])

  const isCurrentTaskCompleted =
    activeMode === "quiz"
      ? isQuizTaskCompleted
      : activeMode === "coding"
      ? isCodingTaskCompleted
      : isTaskCompleted(activeTask.id, activeTask.status, (activeTask as any).completed)

  const activeTaskFailedAttempts =
    activeMode === "quiz"
      ? quizFailedAttempts
      : activeMode === "coding"
      ? codingFailedAttempts
      : 0

  const isStuck =
    (activeMode === "quiz" || activeMode === "coding") &&
    !isCurrentTaskCompleted &&
    activeTaskFailedAttempts >= 3 &&
    !dismissedStuckTasks[activeTask.id]

  const resolvedStarterCode =
    effectiveTaskDetail?.starterCode || effectiveTaskDetail?.initialCode || ""
  const [code, setCode] = React.useState<string>(resolvedStarterCode)
  const [isCodeSavedBadge, setIsCodeSavedBadge] = React.useState<boolean>(false)
  const [isRunningCode, setIsRunningCode] = React.useState<boolean>(false)
  const [codeRunOutcome, setCodeRunOutcome] = React.useState<
    "initial" | "warning" | "passed"
  >("initial")
  const [lastRunMetrics, setLastRunMetrics] = React.useState<{
    runtimeMs: number
    memoryMb: string
  } | null>(null)
  const [executionResult, setExecutionResult] = React.useState<ExecutionResult | null>(null)
  const [executionStatus, setExecutionStatus] = React.useState<
    "idle" | "running" | "success" | "failed"
  >("idle")
  const [activeAction, setActiveAction] = React.useState<"run" | "submit" | null>(null)
  const [isOutdated, setIsOutdated] = React.useState<boolean>(false)
  const executedCodeRef = React.useRef<string>("")
  const [cursorPos, setCursorPos] = React.useState<{
    line: number
    col: number
  }>({
    line: 18,
    col: 1,
  })
  const [chatFocusNonce, setChatFocusNonce] = React.useState<number>(0)

  // State dÃ¹ng chung quáº£n lÃ½ cÃ´ng cá»¥ (táº¡i 1 thá»i Ä‘iá»ƒm chá»‰ má»Ÿ "tutor" hoáº·c "visualization")
  const [activeTool, setActiveTool] = React.useState<
    "tutor" | "visualization" | null
  >(null)
  const [codingMode, setCodingMode] = React.useState<"code" | "visualize">("code")
  const [vizRightTab, setVizRightTab] = React.useState<
    "inspector" | "problem" | "zero"
  >("inspector")
  const [activeTrace, setActiveTrace] = React.useState<ExecutionTrace | null>(null)
  const [isTracing, setIsTracing] = React.useState<boolean>(false)
  const [traceError, setTraceError] = React.useState<{
    message: string
    line: number
    errorType: string
  } | null>(null)
  const [runtimeError, setRuntimeError] = React.useState<{
    message: string
    line: number
  } | null>(null)

  const zeroLiveStderr = React.useMemo(() => {
    const execAny = executionResult as any
    return (
      traceError?.message ||
      runtimeError?.message ||
      execAny?.compileError ||
      execAny?.stderr ||
      execAny?.errorMessage ||
      ""
    )
  }, [traceError, runtimeError, executionResult])

  const zeroLiveTestResults = React.useMemo(() => {
    const execAny = executionResult as any
    const rawTests =
      execAny?.testCases || execAny?.testResults || execAny?.tests || execAny?.cases
    if (!Array.isArray(rawTests) || rawTests.length === 0) return undefined
    return rawTests.slice(0, 6).map((tc: any, idx: number) => {
      const hidden = Boolean(tc?.hidden)
      if (hidden) {
        return {
          index: idx + 1,
          label: tc?.label || `Hidden Test #${idx + 1}`,
          passed: Boolean(tc?.passed ?? tc?.status === "passed"),
          hidden: true,
          ...(tc?.error ? { error: tc.error } : {}),
        }
      }
      return {
        index: idx + 1,
        label: tc?.label || `Test Case #${idx + 1}`,
        passed: Boolean(tc?.passed ?? tc?.status === "passed"),
        input: tc?.input,
        expected: tc?.expected ?? tc?.expectedOutput,
        actual: tc?.actual ?? tc?.actualOutput ?? tc?.stdout,
        error: tc?.error ?? tc?.stderr,
      }
    })
  }, [executionResult])

  const zeroCodingContext = React.useMemo<ZeroCodingContext | null>(() => {
    if (activeMode !== "coding") return null
    if (!executionResult && !zeroLiveStderr) return null
    const verdict =
      executionResult?.verdict ??
      (executionResult?.status === "success" ? "AC" : null)
    const passedAll =
      verdict === "AC" ||
      (executionResult?.status === "success" &&
        (executionResult.totalCount === 0 ||
          executionResult.passedCount >= executionResult.totalCount))
    return {
      verdict,
      status: executionResult?.status ?? null,
      passedAll,
      passedCount: executionResult?.passedCount,
      totalCount: executionResult?.totalCount,
      stderr: zeroLiveStderr || undefined,
      testResults: zeroLiveTestResults,
      runtimeMs: executionResult?.metrics?.runtimeMs,
      memoryMb: executionResult?.metrics?.memoryMb,
    }
  }, [activeMode, executionResult, zeroLiveStderr, zeroLiveTestResults])

  const displayedQuizOptions = React.useMemo<
    Array<{ rawId: string; displayId: string; text: string }>
  >(() => {
    if (activeMode !== "quiz" || !currentQ || !Array.isArray(currentQ.options)) return []
    return currentQ.options.map((o: any, optIdx: number) => ({
      rawId: String(o.id || ""),
      displayId: ["A", "B", "C", "D"][optIdx] || String(o.id || optIdx + 1),
      text: String(o.text || ""),
    }))
  }, [activeMode, currentQ])

  const displayedSelectedOption = React.useMemo(() => {
    if (!currentQSelectedOption) return null
    const matched = displayedQuizOptions.find((o) => o.rawId === currentQSelectedOption)
    return matched ? matched.displayId : currentQSelectedOption
  }, [currentQSelectedOption, displayedQuizOptions])

  const zeroSafeQuizQuestion = React.useMemo(() => {
    if (activeMode !== "quiz" || !currentQ) return null
    return {
      prompt: String(currentQ.prompt || ""),
      options: displayedQuizOptions.map((o) => ({
        id: o.displayId,
        text: o.text,
      })),
      selectedOption: displayedSelectedOption,
    }
  }, [activeMode, currentQ, displayedQuizOptions, displayedSelectedOption])

  const zeroQuizContext = React.useMemo<ZeroQuizContext | null>(() => {
    if (activeMode !== "quiz" || !currentQ) return null
    return {
      questionIndex: quizQuestionIndex,
      questionText: String(currentQ.prompt || ""),
      options: displayedQuizOptions.map((o) => ({
        id: o.displayId,
        text: o.text,
      })),
      selectedOption: displayedSelectedOption,
      isAnswered: Boolean(isQuizSubmitted && displayedSelectedOption),
      isCorrect: Boolean(isQuizSubmitted && isCurrentQCorrect),
      quizCompleted: Boolean(isQuizFullyCompleted),
    }
  }, [
    activeMode,
    currentQ,
    quizQuestionIndex,
    displayedQuizOptions,
    displayedSelectedOption,
    isQuizSubmitted,
    isCurrentQCorrect,
    isQuizFullyCompleted,
  ])

  const zeroTheoryContext = React.useMemo(() => {
    if (activeMode !== "theory") return ""
    const parts = [
      taskDetail?.headerTitle || activeTask?.title || "",
      taskDetail?.summaryLead || taskDetail?.description || "",
    ].filter(Boolean)
    return parts.join("\n")
  }, [activeMode, taskDetail, activeTask?.title])
  const [isTraceStale, setIsTraceStale] = React.useState<boolean>(false)
  const [vizStepIndex, setVizStepIndex] = React.useState<number>(0)
  const [isPlaying, setIsPlaying] = React.useState<boolean>(false)
  const [playbackSpeed, setPlaybackSpeed] = React.useState<0.5 | 1 | 2>(1)
  const [selectedHeapObjectId, setSelectedHeapObjectId] = React.useState<string | null>(null)
  const [hasNewHintAlert, setHasNewHintAlert] = React.useState<boolean>(false)
  const [isPdfModalOpen, setIsPdfModalOpen] = React.useState<boolean>(false)

  const PROBLEM_MIN_PX = 260
  const PROBLEM_DEFAULT_PX = 380
  const PROBLEM_MAX_RATIO = 0.45
  const ZERO_MIN_PX = 300
  const ZERO_DEFAULT_PX = 360
  const ZERO_MAX_PX = 480
  const EDITOR_MIN_PX = 380
  const SPLITTER_W = 8
  const STORAGE_KEY_PROBLEM_W = "offbyone_coding_problem_width_px"
  const STORAGE_KEY_ZERO_W = "offbyone_coding_zero_width_px"

  const [problemWidthPx, setProblemWidthPx] = React.useState<number>(PROBLEM_DEFAULT_PX)
  const [zeroWidthPx, setZeroWidthPx] = React.useState<number>(ZERO_DEFAULT_PX)
  const [isXlViewport, setIsXlViewport] = React.useState<boolean>(true)
  const [vizCol1Percent, setVizCol1Percent] = React.useState<number>(32)
  const [vizCol2Percent, setVizCol2Percent] = React.useState<number>(42)
  const [vizCanvasHeightPercent, setVizCanvasHeightPercent] = React.useState<number>(56)
  const [editorHeightPercent, setEditorHeightPercent] = React.useState<number>(68)
  const [isDraggingCol, setIsDraggingCol] = React.useState<boolean>(false)
  const [isDraggingCol2, setIsDraggingCol2] = React.useState<boolean>(false)
  const [isDraggingZeroCol, setIsDraggingZeroCol] = React.useState<boolean>(false)
  const [isDraggingRow, setIsDraggingRow] = React.useState<boolean>(false)
  const [isDraggingMidRow, setIsDraggingMidRow] = React.useState<boolean>(false)

  const isAnyDragging =
    isDraggingCol ||
    isDraggingCol2 ||
    isDraggingZeroCol ||
    isDraggingRow ||
    isDraggingMidRow

  const clampCodingWidths = React.useCallback(
    (rawProblemPx: number, rawZeroPx: number, containerW: number, zeroInlineOpen: boolean) => {
      const safeW = Math.max(containerW, PROBLEM_MIN_PX + EDITOR_MIN_PX + SPLITTER_W)
      let nextZero = Math.min(ZERO_MAX_PX, Math.max(ZERO_MIN_PX, Math.round(rawZeroPx)))
      const reservedRight = zeroInlineOpen ? nextZero + SPLITTER_W : 0
      const maxProblem = Math.max(
        PROBLEM_MIN_PX,
        Math.min(
          Math.floor(safeW * PROBLEM_MAX_RATIO),
          safeW - EDITOR_MIN_PX - SPLITTER_W - reservedRight
        )
      )
      const nextProblem = Math.min(maxProblem, Math.max(PROBLEM_MIN_PX, Math.round(rawProblemPx)))
      if (zeroInlineOpen) {
        const maxZero = Math.max(
          ZERO_MIN_PX,
          Math.min(ZERO_MAX_PX, safeW - nextProblem - EDITOR_MIN_PX - SPLITTER_W * 2)
        )
        nextZero = Math.min(maxZero, Math.max(ZERO_MIN_PX, nextZero))
      }
      return { problemPx: nextProblem, zeroPx: nextZero }
    },
    []
  )

  React.useEffect(() => {
    if (typeof window === "undefined") return
    const savedProblem = Number(window.localStorage.getItem(STORAGE_KEY_PROBLEM_W))
    const savedZero = Number(window.localStorage.getItem(STORAGE_KEY_ZERO_W))
    const initialProblem = Number.isFinite(savedProblem) && savedProblem >= PROBLEM_MIN_PX
      ? savedProblem
      : PROBLEM_DEFAULT_PX
    const initialZero = Number.isFinite(savedZero) && savedZero >= ZERO_MIN_PX
      ? savedZero
      : ZERO_DEFAULT_PX
    const xl = window.innerWidth >= 1280
    setIsXlViewport(xl)
    const containerW = window.innerWidth - 20
    const clamped = clampCodingWidths(initialProblem, initialZero, containerW, xl && activeTool === "tutor")
    setProblemWidthPx(clamped.problemPx)
    setZeroWidthPx(clamped.zeroPx)
  }, [clampCodingWidths])

  React.useEffect(() => {
    if (typeof window === "undefined") return
    const handleWindowResize = () => {
      const xl = window.innerWidth >= 1280
      setIsXlViewport(xl)
      const containerW = window.innerWidth - 20
      setProblemWidthPx((prevP) => {
        const { problemPx } = clampCodingWidths(prevP, zeroWidthPx, containerW, xl && activeTool === "tutor")
        return problemPx
      })
      setZeroWidthPx((prevZ) => {
        const { zeroPx } = clampCodingWidths(problemWidthPx, prevZ, containerW, xl && activeTool === "tutor")
        return zeroPx
      })
      requestAnimationFrame(() => editorRef.current?.layout())
    }
    window.addEventListener("resize", handleWindowResize)
    return () => window.removeEventListener("resize", handleWindowResize)
  }, [clampCodingWidths, problemWidthPx, zeroWidthPx, activeTool])

  React.useEffect(() => {
    if (activeMode !== "coding" || codingMode !== "code" || typeof window === "undefined") return
    const containerW = window.innerWidth - 20
    const { problemPx, zeroPx } = clampCodingWidths(
      problemWidthPx,
      zeroWidthPx,
      containerW,
      isXlViewport && activeTool === "tutor"
    )
    if (problemPx !== problemWidthPx) setProblemWidthPx(problemPx)
    if (zeroPx !== zeroWidthPx) setZeroWidthPx(zeroPx)
    const raf = requestAnimationFrame(() => editorRef.current?.layout())
    return () => cancelAnimationFrame(raf)
  }, [activeMode, codingMode, activeTool, isXlViewport, clampCodingWidths, problemWidthPx, zeroWidthPx])

  const ideContainerRef = React.useRef<HTMLDivElement>(null)
  const middleClusterRef = React.useRef<HTMLDivElement>(null)
  const rightClusterRef = React.useRef<HTMLDivElement>(null)

  const isVisualizing =
    activeMode === "coding" && codingMode === "visualize" && Boolean(activeTrace)
  const currentTraceStep = React.useMemo(() => {
    if (!activeTrace || !activeTrace.steps.length) return null
    const safeIdx = Math.min(Math.max(0, vizStepIndex), activeTrace.steps.length - 1)
    return activeTrace.steps[safeIdx]
  }, [activeTrace, vizStepIndex])

  const nextTraceLine = currentTraceStep?.line ?? null
  const prevTraceStep = React.useMemo(() => {
    if (!activeTrace || !activeTrace.steps.length || vizStepIndex <= 0) return null
    const prevIdx = Math.min(vizStepIndex - 1, activeTrace.steps.length - 1)
    return activeTrace.steps[prevIdx] || null
  }, [activeTrace, vizStepIndex])
  const prevTraceLine = prevTraceStep?.line ?? null

  const handleStartVisualize = React.useCallback(async () => {
    if (isTracing) return
    const rawLang = String(effectiveTaskDetail?.language || "cpp").toLowerCase()
    const language: "cpp" | "python" = rawLang.includes("python") ? "python" : "cpp"
    const sampleStdin =
      (Array.isArray(effectiveTaskDetail?.problem?.examples) &&
        effectiveTaskDetail.problem.examples[0]?.input) ||
      (Array.isArray(effectiveTaskDetail?.testCases) &&
        effectiveTaskDetail.testCases[0]?.input) ||
      ""

    setIsTracing(true)
    setTraceError(null)
    setRuntimeError(null)
    try {
      const res = await fetchVisualizerTrace({
        code,
        language,
        stdin: typeof sampleStdin === "string" ? sampleStdin : "",
      })
      if (!res.ok || !res.trace) {
        setCodingMode("code")
        setTraceError({
          message: res.message || "Failed to trace execution.",
          line: res.line || 1,
          errorType: res.error_type || "compile",
        })
        return
      }
      setActiveTrace(res.trace)
      setRuntimeError(res.runtime_error || null)
      setIsTraceStale(false)
      setVizStepIndex(0)
      setIsPlaying(false)
      setSelectedHeapObjectId(null)
      setVizRightTab("inspector")
      setCodingMode("visualize")
    } finally {
      setIsTracing(false)
    }
  }, [isTracing, code, effectiveTaskDetail])

  const handleBackToCode = React.useCallback(() => {
    setIsPlaying(false)
    setCodingMode("code")
  }, [])

  const handleSelectHeapObject = React.useCallback((objectId: string | null) => {
    setSelectedHeapObjectId(objectId)
    if (objectId) {
      setVizRightTab("inspector")
    }
  }, [])

  React.useEffect(() => {
    if (!isPlaying || !isVisualizing || !activeTrace) return
    const total = activeTrace.steps.length
    if (vizStepIndex >= total - 1) {
      setIsPlaying(false)
      return
    }
    const timer = window.setInterval(() => {
      setVizStepIndex((prev) => {
        if (prev >= total - 1) {
          setIsPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, Math.round(1000 / playbackSpeed))
    return () => window.clearInterval(timer)
  }, [isPlaying, isVisualizing, activeTrace, playbackSpeed, vizStepIndex])

  const handleStartResizeCol = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      setIsDraggingCol(true)
      let latestProblemPx = problemWidthPx

      const handleMouseMove = (moveEvent: MouseEvent) => {
        if (!ideContainerRef.current) return
        const rect = ideContainerRef.current.getBoundingClientRect()
        if (codingMode === "visualize") {
          const percent = ((moveEvent.clientX - rect.left) / rect.width) * 100
          const maxCol1 = Math.min(48, 80 - vizCol2Percent)
          setVizCol1Percent(Math.min(Math.max(percent, 20), maxCol1))
        } else {
          const rawPx = moveEvent.clientX - rect.left
          const { problemPx } = clampCodingWidths(
            rawPx,
            zeroWidthPx,
            window.innerWidth - 20,
            isXlViewport && activeTool === "tutor"
          )
          latestProblemPx = problemPx
          setProblemWidthPx(problemPx)
          requestAnimationFrame(() => editorRef.current?.layout())
        }
      }

      const handleMouseUp = () => {
        setIsDraggingCol(false)
        window.removeEventListener("mousemove", handleMouseMove)
        window.removeEventListener("mouseup", handleMouseUp)
        if (codingMode === "code" && typeof window !== "undefined") {
          try {
            window.localStorage.setItem(STORAGE_KEY_PROBLEM_W, String(latestProblemPx))
          } catch {}
        }
        setTimeout(() => editorRef.current?.layout(), 50)
      }

      window.addEventListener("mousemove", handleMouseMove)
      window.addEventListener("mouseup", handleMouseUp)
    },
    [codingMode, vizCol2Percent, problemWidthPx, zeroWidthPx, isXlViewport, activeTool, clampCodingWidths]
  )

  const handleResetProblemWidth = React.useCallback(() => {
    const containerW = ideContainerRef.current?.getBoundingClientRect().width || window.innerWidth - 20
    const { problemPx } = clampCodingWidths(
      PROBLEM_DEFAULT_PX,
      zeroWidthPx,
      containerW,
      isXlViewport && activeTool === "tutor"
    )
    setProblemWidthPx(problemPx)
    try {
      window.localStorage.setItem(STORAGE_KEY_PROBLEM_W, String(problemPx))
    } catch {}
    requestAnimationFrame(() => editorRef.current?.layout())
  }, [clampCodingWidths, zeroWidthPx, isXlViewport, activeTool])

  const handleStartResizeZeroCol = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      setIsDraggingZeroCol(true)
      let latestZeroPx = zeroWidthPx

      const handleMouseMove = (moveEvent: MouseEvent) => {
        const rawZeroPx = window.innerWidth - moveEvent.clientX
        const { zeroPx } = clampCodingWidths(
          problemWidthPx,
          rawZeroPx,
          window.innerWidth - 20,
          true
        )
        latestZeroPx = zeroPx
        setZeroWidthPx(zeroPx)
        requestAnimationFrame(() => editorRef.current?.layout())
      }

      const handleMouseUp = () => {
        setIsDraggingZeroCol(false)
        window.removeEventListener("mousemove", handleMouseMove)
        window.removeEventListener("mouseup", handleMouseUp)
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(STORAGE_KEY_ZERO_W, String(latestZeroPx))
          } catch {}
        }
        setTimeout(() => editorRef.current?.layout(), 50)
      }

      window.addEventListener("mousemove", handleMouseMove)
      window.addEventListener("mouseup", handleMouseUp)
    },
    [problemWidthPx, zeroWidthPx, clampCodingWidths]
  )

  const handleResetZeroWidth = React.useCallback(() => {
    const containerW = ideContainerRef.current?.getBoundingClientRect().width || window.innerWidth - 20
    const { zeroPx } = clampCodingWidths(problemWidthPx, ZERO_DEFAULT_PX, containerW, true)
    setZeroWidthPx(zeroPx)
    try {
      window.localStorage.setItem(STORAGE_KEY_ZERO_W, String(zeroPx))
    } catch {}
    requestAnimationFrame(() => editorRef.current?.layout())
  }, [clampCodingWidths, problemWidthPx])

  const handleStartResizeCol2 = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      setIsDraggingCol2(true)

      const handleMouseMove = (moveEvent: MouseEvent) => {
        if (!ideContainerRef.current) return
        const rect = ideContainerRef.current.getBoundingClientRect()
        const offsetPercent = ((moveEvent.clientX - rect.left) / rect.width) * 100
        const nextCol2 = offsetPercent - vizCol1Percent
        const maxCol2 = Math.max(26, 80 - vizCol1Percent)
        setVizCol2Percent(Math.min(Math.max(nextCol2, 26), maxCol2))
      }

      const handleMouseUp = () => {
        setIsDraggingCol2(false)
        window.removeEventListener("mousemove", handleMouseMove)
        window.removeEventListener("mouseup", handleMouseUp)
        setTimeout(() => editorRef.current?.layout(), 50)
      }

      window.addEventListener("mousemove", handleMouseMove)
      window.addEventListener("mouseup", handleMouseUp)
    },
    [vizCol1Percent]
  )

  const handleStartResizeMidRow = React.useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsDraggingMidRow(true)

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!middleClusterRef.current) return
      const rect = middleClusterRef.current.getBoundingClientRect()
      const percent = ((moveEvent.clientY - rect.top) / rect.height) * 100
      setVizCanvasHeightPercent(Math.min(Math.max(percent, 28), 78))
    }

    const handleMouseUp = () => {
      setIsDraggingMidRow(false)
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
    }

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)
  }, [])

  const handleStartResizeRow = React.useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsDraggingRow(true)

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!rightClusterRef.current) return
      const rect = rightClusterRef.current.getBoundingClientRect()
      const percent = ((moveEvent.clientY - rect.top) / rect.height) * 100
      setEditorHeightPercent(Math.min(Math.max(percent, 30), 85))
    }

    const handleMouseUp = () => {
      setIsDraggingRow(false)
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
      setTimeout(() => editorRef.current?.layout(), 50)
    }

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)
  }, [])

  React.useEffect(() => {
    const timer = setTimeout(() => {
      editorRef.current?.layout()
    }, 60)
    return () => clearTimeout(timer)
  }, [codingMode, problemWidthPx, zeroWidthPx, vizCol1Percent, vizCol2Percent, editorHeightPercent])

  // Refs tá»›i Monaco Editor Ä‘á»ƒ Ä‘iá»u khiá»ƒn highlight dÃ²ng lá»—i & dÃ²ng Ä‘ang cháº¡y Visualization
  const editorRef = React.useRef<any>(null)
  const monacoRef = React.useRef<any>(null)
  const decorationIdsRef = React.useRef<string[]>([])
  const vizDecorationIdsRef = React.useRef<string[]>([])

  const socraticProfile = React.useMemo(
    () =>
      getSocraticTutorProfile(
        node.id,
        node.label,
        node.complexity || "O(N)"
      ),
    [node.id, node.label, node.complexity]
  )

  const handleOpenTutorChat = React.useCallback(() => {
    setActiveTool("tutor")
    setChatFocusNonce((prev) => prev + 1)
  }, [])

  const realEditorError = React.useMemo<{ line: number | null; message: string } | null>(() => {
    if (traceError) {
      return {
        line: traceError.line > 0 ? traceError.line : null,
        message: traceError.message.split("\n")[0].slice(0, 140),
      }
    }
    if (runtimeError) {
      return {
        line: runtimeError.line > 0 ? runtimeError.line : null,
        message: runtimeError.message.split("\n")[0].slice(0, 140),
      }
    }
    if (executionResult?.faultyLine) {
      return {
        line: executionResult.faultyLine.line > 0 ? executionResult.faultyLine.line : null,
        message:
          executionResult.faultyLine.shortReason ||
          executionResult.faultyLine.codeToken ||
          executionResult.errorTitle ||
          "Execution error",
      }
    }
    if (codeRunOutcome === "warning" && zeroLiveStderr.trim()) {
      const firstLine = zeroLiveStderr.trim().split("\n")[0].slice(0, 140)
      const lineMatch =
        zeroLiveStderr.match(/(?:main\.cpp|solution\.cpp|\.cpp|\.c):(\d+)/i) ||
        zeroLiveStderr.match(/\bline\s+(\d+)\b/i)
      const parsedLine = lineMatch ? Number.parseInt(lineMatch[1], 10) : NaN
      return {
        line: Number.isFinite(parsedLine) && parsedLine > 0 ? parsedLine : null,
        message: firstLine,
      }
    }
    return null
  }, [traceError, runtimeError, executionResult, codeRunOutcome, zeroLiveStderr])

  const handleFocusFaultyLine = React.useCallback(
    (targetLine?: number) => {
      const lineToFocus = targetLine || realEditorError?.line
      if (!lineToFocus || !editorRef.current) return
      editorRef.current.revealLineInCenter(lineToFocus)
      editorRef.current.setPosition({ lineNumber: lineToFocus, column: 1 })
      editorRef.current.focus()
    },
    [realEditorError?.line]
  )

  // Äá»“ng bá»™ Monaco line decoration (vá»‡t má» + con trá» trá» tá»›i dÃ²ng lá»—i) khi Run Code bá»‹ warning
  React.useEffect(() => {
    const editor = editorRef.current
    const monaco = monacoRef.current
    if (!editor || !monaco) return

    if (activeMode === "coding" && realEditorError?.line) {
      const targetLine = realEditorError.line
      const reasonText = realEditorError.message.slice(0, 80)
      const model = editor.getModel()
      const maxLine = model ? model.getLineCount() : targetLine
      const safeLine = Math.min(Math.max(1, targetLine), maxLine)

      decorationIdsRef.current = editor.deltaDecorations(
        decorationIdsRef.current,
        [
          {
            range: new monaco.Range(safeLine, 1, safeLine, 1),
            options: {
              isWholeLine: true,
              className: "algopath-faulty-line-bg",
              linesDecorationsClassName: "algopath-faulty-line-gutter",
              after: {
                content: `  <- [ERROR] ${reasonText}`,
                inlineClassName: "algopath-faulty-inline-pointer",
              },
            },
          },
        ]
      )
      editor.revealLineInCenter(safeLine)
      editor.setPosition({ lineNumber: safeLine, column: 1 })
    } else {
      decorationIdsRef.current = editor.deltaDecorations(
        decorationIdsRef.current,
        []
      )
    }
  }, [activeMode, codeRunOutcome, socraticProfile, traceError])

  // Äá»“ng bá»™ highlight dÃ²ng code Ä‘ang thá»±c thi khi Visualization Split View Ä‘ang báº­t
  React.useEffect(() => {
    const editor = editorRef.current
    const monaco = monacoRef.current
    if (!editor || !monaco) return

    if (isVisualizing && !isTraceStale && nextTraceLine !== null) {
      const model = editor.getModel()
      const maxLine = model ? model.getLineCount() : nextTraceLine
      const safeNextLine = Math.min(Math.max(1, nextTraceLine), maxLine)
      const decorations = []

      if (prevTraceLine !== null && prevTraceLine !== nextTraceLine) {
        const safePrevLine = Math.min(Math.max(1, prevTraceLine), maxLine)
        decorations.push({
          range: new monaco.Range(safePrevLine, 1, safePrevLine, 1),
          options: {
            isWholeLine: true,
            className: "algopath-viz-prev-line-bg",
            linesDecorationsClassName: "algopath-viz-prev-line-gutter",
            glyphMarginClassName: "algopath-viz-prev-line-glyph",
          },
        })
      }

      decorations.push({
        range: new monaco.Range(safeNextLine, 1, safeNextLine, 1),
        options: {
          isWholeLine: true,
          className: "algopath-viz-active-line-bg",
          linesDecorationsClassName: "algopath-viz-active-line-gutter",
          glyphMarginClassName: "algopath-viz-active-line-glyph",
        },
      })

      vizDecorationIdsRef.current = editor.deltaDecorations(
        vizDecorationIdsRef.current,
        decorations
      )
      editor.revealLineInCenter(safeNextLine, 0)
    } else {
      vizDecorationIdsRef.current = editor.deltaDecorations(
        vizDecorationIdsRef.current,
        []
      )
    }
  }, [isVisualizing, isTraceStale, nextTraceLine, prevTraceLine])

  // Äá»“ng bá»™ Ä‘Ã¡p Ã¡n Quiz, báº£n nhÃ¡p Code vÃ  sá»‘ lÆ°á»£t Hint tá»« bá»™ nhá»› cá»§a User khi Ä‘á»•i Task hoáº·c khi F5
  React.useEffect(() => {
    const versionKey = `${activeTask.id}:${taskContentVersion}`
    const isNewTask = activeTaskIdRef.current !== activeTask.id
    const isNewVersion = activeTaskVersionRef.current !== versionKey
    activeTaskIdRef.current = activeTask.id
    activeTaskVersionRef.current = versionKey

    // 1. KhÃ´i phá»¥c tráº¡ng thÃ¡i cÃ¡c cÃ¢u há»i Quiz
    const savedQuiz = userProgress.quizAnswers?.[activeTask.id] as any
    const savedQuizMatchesVersion =
      !savedQuiz?.contentVersion || savedQuiz.contentVersion === taskContentVersion
    if (savedQuizMatchesVersion && savedQuiz?.questionsMap && typeof savedQuiz.questionsMap === "object") {
      setQuizQuestionsMap(savedQuiz.questionsMap)
      const mapValues = Object.values(savedQuiz.questionsMap as Record<string, any>)
      const restoredSubmitted =
        Boolean(savedQuiz.quizSubmitted) ||
        Boolean(savedQuiz.isSubmitted) ||
        (mapValues.length > 0 && mapValues.every((v: any) => Boolean(v?.checked)))
      setIsQuizSubmitted(restoredSubmitted)
    } else if (savedQuizMatchesVersion && savedQuiz?.selectedOption) {
      setQuizQuestionsMap({
        Q1: {
          selected: savedQuiz.selectedOption,
          checked: true,
          isCorrect: Boolean(savedQuiz.isSubmitted),
        },
      })
      setIsQuizSubmitted(true)
    } else if (isNewTask || isNewVersion) {
      setQuizQuestionsMap({})
      setQuizQuestionIndex(0)
      setIsQuizSubmitted(false)
      setShowUnansweredConfirm(false)
    }

  // 2. Chống reset code & executionResult khi Alt-Tab / visibilitychange
    if (isNewTask) {
      setActiveProblemOverride(null)
      setReviewingSubmission(null)
      setSelectedProblemFilter("all")
    }
    if (isNewTask || isNewVersion) {
      const savedCodeObj = userProgress.codeDrafts?.[activeDraftKey] as any
      const savedCodeMatchesVersion =
        !savedCodeObj?.contentVersion || savedCodeObj.contentVersion === taskContentVersion
      const savedCode = savedCodeMatchesVersion
        ? typeof savedCodeObj === "string"
          ? savedCodeObj
          : savedCodeObj?.code
        : undefined
      if (typeof savedCode === "string") {
        setCode(savedCode)
      } else if (resolvedStarterCode) {
        setCode(resolvedStarterCode)
      }

      // Khôi phục kết quả chạy code từ sessionStorage nếu có
      const cachedRaw =
        typeof window !== "undefined"
          ? window.sessionStorage.getItem(
              `offbyone_exec_result_${activeTask.id}_${activeProblemId || taskContentVersion}`
            )
          : null

      if (cachedRaw) {
        try {
          const cached = JSON.parse(cachedRaw)
          setExecutionResult(cached.executionResult || null)
          setExecutionStatus(cached.executionStatus || "idle")
          setCodeRunOutcome(cached.codeRunOutcome || "initial")
          setLastRunMetrics(cached.lastRunMetrics || null)
          setActiveAction(cached.activeAction || null)
          if (cached.code) setCode(cached.code)
        } catch {
          setExecutionResult(null)
          setExecutionStatus("idle")
          setCodeRunOutcome("initial")
          setLastRunMetrics(null)
          setActiveAction(null)
        }
      } else if (savedCodeMatchesVersion && savedCodeObj?.isSubmitted) {
        setCodeRunOutcome("passed")
        setLastRunMetrics({ runtimeMs: 12, memoryMb: "4.1 MB" })
        setExecutionStatus("success")
        setActiveAction("submit")
        setIsOutdated(false)
        setExecutionResult({
          action: "submit",
          status: "success",
          metrics: { runtimeMs: 12, memoryMb: "4.1 MB" },
          passedCount: 8,
          totalCount: 8,
          testCases: [],
          complexity: {
            timeComplexity: taskDetail?.analysis?.timeComplexity || "O(1)",
            spaceComplexity: taskDetail?.analysis?.spaceComplexity || "O(1)",
            optimal: true,
            optimalNote: taskDetail?.analysis?.optimalNote || "Meets optimal bounds.",
          },
        })
        executedCodeRef.current = typeof savedCode === "string" ? savedCode : resolvedStarterCode
      } else {
        setCodeRunOutcome("initial")
        setLastRunMetrics(null)
        setExecutionStatus("idle")
        setActiveAction(null)
        setIsOutdated(false)
        setExecutionResult(null)
        executedCodeRef.current = ""
      }
    }

    setIsCodeSavedBadge(false)
    setHasNewHintAlert(false)
    setActiveTool((prev) => (activeMode !== "coding" && prev === "visualization" ? null : prev))
  }, [
    activeTask.id,
    taskContentVersion,
    activeMode,
    activeDraftKey,
    activeProblemId,
    resolvedStarterCode,
    isProgressLoaded,
    userProgress.userId,
    userProgress.quizAnswers,
    userProgress.codeDrafts,
    taskDetail?.analysis,
  ])

  const handleSelectQuizOption = React.useCallback(
    (optionId: string) => {
      if (isQuizSubmitted) return
      setQuizQuestionsMap((prev) => ({
        ...prev,
        [currentQKey]: {
          selected: optionId,
          checked: false,
          isCorrect: false,
        },
      }))
    },
    [currentQKey, isQuizSubmitted]
  )

  const handleSaveAndNextQuestion = React.useCallback(() => {
    if (isQuizSubmitted || !currentQSelectedOption) return
    saveQuizAnswer(activeTask.id, {
      questionsMap: quizQuestionsMap,
      selectedOption: currentQSelectedOption,
      isSubmitted: false,
      quizSubmitted: false,
      contentVersion: taskContentVersion,
    } as any)
    if (quizQuestionIndex < quizQuestions.length - 1) {
      setQuizQuestionIndex((prev) => Math.min(quizQuestions.length - 1, prev + 1))
    }
  }, [
    isQuizSubmitted,
    currentQSelectedOption,
    activeTask.id,
    quizQuestionsMap,
    taskContentVersion,
    quizQuestionIndex,
    quizQuestions.length,
    saveQuizAnswer,
  ])

  const handleRetryQuiz = React.useCallback(() => {
    setQuizQuestionsMap({})
    setQuizQuestionIndex(0)
    setIsQuizSubmitted(false)
    setShowUnansweredConfirm(false)
    setQuizShuffleNonce((prev) => prev + 1)
    setHasNewHintAlert(false)
    saveQuizAnswer(activeTask.id, {
      questionsMap: {},
      selectedOption: null,
      isSubmitted: false,
      quizSubmitted: false,
      contentVersion: taskContentVersion,
    } as any)
  }, [activeTask.id, saveQuizAnswer, taskContentVersion])

  const executeSubmitQuiz = React.useCallback(async () => {
    if (isQuizSubmitted || isEvaluatingQuiz || quizQuestions.length === 0) return
    setShowUnansweredConfirm(false)
    setIsEvaluatingQuiz(true)

    const wasQuizAlreadyDone = isTaskCompleted(activeTask.id, activeTask.status)
    const wasNodeCompletedBeforeSubmit =
      node.tasks.length > 0 &&
      node.tasks.every((t) =>
        isTaskCompleted(t.id, t.status, (t as any).completed)
      )

    const answersPayload: Record<string, string | null> = {}
    quizQuestions.forEach((_: any, idx: number) => {
      const qKey = `Q${idx + 1}`
      answersPayload[qKey] = quizQuestionsMap[qKey]?.selected || null
    })

    const evalRes = await submitQuizAttempt(
      activeTask.id,
      answersPayload,
      vitality.nodeMetrics
    )

    const serverResults =
      evalRes && typeof evalRes.results === "object" && evalRes.results
        ? evalRes.results
        : null

    const evaluatedEntries = quizQuestions.map((q: any, idx: number) => {
      const qKey = `Q${idx + 1}`
      const selected = answersPayload[qKey]
      const qRes = serverResults ? serverResults[qKey] : null
      if (!selected) {
        return [
          qKey,
          {
            selected: null,
            checked: true,
            isCorrect: false,
            correctOption: null,
            explanation: null,
          },
        ] as const
      }
      const isCorrect = Boolean(qRes?.isCorrect)
      const explanation =
        isCorrect && typeof qRes?.explanation === "string" && qRes.explanation.trim()
          ? qRes.explanation.trim()
          : null

      return [
        qKey,
        {
          selected,
          checked: true,
          isCorrect,
          correctOption: isCorrect ? (qRes?.correctOption ?? null) : null,
          explanation,
        },
      ] as const
    })

    const nextMap = Object.fromEntries(evaluatedEntries)
    setIsEvaluatingQuiz(false)
    setQuizQuestionsMap(nextMap)
    setIsQuizSubmitted(true)

    const correctCount =
      typeof evalRes?.correctCount === "number"
        ? evalRes.correctCount
        : quizQuestions.filter(
            (_: any, idx: number) => nextMap[`Q${idx + 1}`]?.isCorrect === true
          ).length
    const requiredPass =
      typeof evalRes?.requiredPass === "number"
        ? evalRes.requiredPass
        : Math.ceil(quizQuestions.length * 0.75)
    const passedQuiz =
      typeof evalRes?.passed === "boolean"
        ? evalRes.passed
        : quizQuestions.length > 0 && correctCount >= requiredPass

    saveQuizAnswer(activeTask.id, {
      questionsMap: nextMap,
      selectedOption: currentQSelectedOption,
      isSubmitted: passedQuiz,
      quizSubmitted: true,
      contentVersion: taskContentVersion,
    } as any)

    const wrongCount = quizQuestions.length - correctCount
    if (!wasQuizAlreadyDone && (wrongCount > 0 || !passedQuiz)) {
      vitality.loseHeart(1)
      incrementQuizFailedAttempts()
    }

    if (passedQuiz) {
      if (wrongCount === 0) {
        vitality.resetConsecutiveFailures()
      }
      markCachedWorkspaceTaskCompleted(currentUser?.id, node.id, activeTask.id)

      const isFinalTaskOfNode = node.tasks.every(
        (t) =>
          t.id === activeTask.id ||
          isTaskCompleted(t.id, t.status, (t as any).completed)
      )
      const serverNodeCompleted = Boolean(
        evalRes?.newlyCompleted ?? evalRes?.newly_completed ?? evalRes?.nodeCompleted
      )

      if (!wasNodeCompletedBeforeSubmit && serverNodeCompleted) {
        const activeGroupIdForModal =
          (node as any).groupId ||
          (node as any).group_id ||
          evalRes?.completedNode?.groupId ||
          null
        dispatchGamificationRewards({
          newlyUnlocked: evalRes?.newlyUnlocked || [],
          xpEarned: evalRes?.xpEarned || 0,
          tokensEarned: Number(evalRes?.tokensEarned ?? evalRes?.tokens_earned ?? 0),
          hintTokens: evalRes?.hintTokens ?? evalRes?.hint_tokens,
          levelUp: Boolean(evalRes?.levelUp),
          newLevel: evalRes?.newLevel,
          nodeCompleted: true,
          newlyCompleted: true,
          completedNode: evalRes?.completedNode
            ? {
                ...evalRes.completedNode,
                groupId: evalRes.completedNode.groupId || activeGroupIdForModal,
              }
            : {
                id: node.id,
                shortCode: node.shortCode || "01",
                label: node.label,
                groupId: activeGroupIdForModal,
              },
          nextNodes: evalRes?.nextNodes || [],
          nodeEvaluation: evalRes?.nodeEvaluation || null,
          courseCompleted: Boolean(evalRes?.courseCompleted),
          capstoneJustUnlocked: Boolean(evalRes?.capstoneJustUnlocked),
          nextTargetKind: evalRes?.nextTargetKind ?? null,
          capstoneProgress: evalRes?.capstoneProgress ?? null,
        })
      } else if (!wasQuizAlreadyDone) {
        if (!isFinalTaskOfNode) {
          triggerTaskCelebration()
        }
        dispatchGamificationRewards({
          newlyUnlocked: evalRes?.newlyUnlocked || [],
          xpEarned: evalRes?.xpEarned || 0,
          tokensEarned: Number(evalRes?.tokensEarned ?? evalRes?.tokens_earned ?? 0),
          hintTokens: evalRes?.hintTokens ?? evalRes?.hint_tokens,
          levelUp: Boolean(evalRes?.levelUp),
          newLevel: evalRes?.newLevel,
          nodeCompleted: false,
          newlyCompleted: false,
        })
      }

      if (!wasQuizAlreadyDone) {
        const nextMetrics = {
          ...vitality.nodeMetrics,
          heartsLeft: wrongCount > 0 ? Math.max(0, vitality.hearts - 1) : vitality.hearts,
          heartsLost: vitality.heartsLostTotal + (wrongCount > 0 ? 1 : 0),
          quizAccuracy:
            quizQuestions.length > 0
              ? Math.round((correctCount / quizQuestions.length) * 100)
              : 100,
        }
        completeTask(activeTask.id, { questionsMap: nextMap }, nextMetrics)
      }
      setHasNewHintAlert(false)
    } else {
      setHasNewHintAlert(activeTool !== "tutor")
    }
  }, [
    isQuizSubmitted,
    isEvaluatingQuiz,
    quizQuestions,
    quizQuestionsMap,
    activeTask.id,
    activeTask.status,
    currentUser?.id,
    node,
    isTaskCompleted,
    currentQSelectedOption,
    taskContentVersion,
    saveQuizAnswer,
    completeTask,
    activeTool,
    vitality,
    incrementQuizFailedAttempts,
  ])

  const handleRequestSubmitQuiz = React.useCallback(() => {
    if (isQuizSubmitted || isEvaluatingQuiz) return
    if (unansweredQuizIndices.length > 0) {
      setShowUnansweredConfirm(true)
      return
    }
    void executeSubmitQuiz()
  }, [isQuizSubmitted, isEvaluatingQuiz, unansweredQuizIndices.length, executeSubmitQuiz])

  const [isRegeneratingQuiz, setIsRegeneratingQuiz] = React.useState(false)
  const [isRegeneratingCoding, setIsRegeneratingCoding] = React.useState(false)
  const [practiceError, setPracticeError] = React.useState<string | null>(null)
  const [isPracticeModeQuiz, setIsPracticeModeQuiz] = React.useState(false)
  const [isPracticeModeCoding, setIsPracticeModeCoding] = React.useState(false)
  const [quizVersion, setQuizVersion] = React.useState(0)

  const isCurrentNodeCapstone = React.useMemo(
    () => isCapstoneRoadmapNode(dynamicNode || node),
    [dynamicNode, node]
  )

  const syncRegeneratedTaskIntoNodeState = React.useCallback(
    (nextTaskPayload: any) => {
      if (!nextTaskPayload) return
      const normalizedDetail = {
        ...(typeof nextTaskPayload.content === "object" && nextTaskPayload.content
          ? nextTaskPayload.content
          : {}),
        ...nextTaskPayload,
        updatedAt: nextTaskPayload.updatedAt || new Date().toISOString(),
      }
      setDynamicTaskDetail(normalizedDetail)
      setDynamicNode((prev: any) => {
        if (!prev || !Array.isArray(prev.tasks)) return prev
        const targetId = String(normalizedDetail.id || activeTask.id || "")
        const targetType = String(normalizedDetail.type || normalizedDetail.taskType || "").toLowerCase()
        const updatedTasks = prev.tasks.map((t: any) => {
          const matches =
            (targetId && String(t?.id || "") === targetId) ||
            (targetType && String(t?.type || t?.task_type || "").toLowerCase() === targetType)
          if (!matches) return t
          return {
            ...t,
            title: normalizedDetail.title || t.title,
            description: normalizedDetail.description ?? t.description,
            content: normalizedDetail.content || normalizedDetail,
            updatedAt: normalizedDetail.updatedAt,
          }
        })
        const nextNode = { ...prev, tasks: updatedTasks }
        setCachedWorkspaceNode(currentUser?.id, resolvedNodeId, nextNode)
        return nextNode
      })
    },
    [activeTask.id, currentUser?.id, resolvedNodeId]
  )

  React.useEffect(() => {
    setPracticeError(null)
  }, [activeTask.id, activeMode])

  const handleGenerateNewQuiz = React.useCallback(async () => {
    if (isRegeneratingQuiz || isEvaluatingQuiz) return
    setPracticeError(null)
    setIsRegeneratingQuiz(true)
    const wasCompleted = isTaskCompleted(activeTask.id, activeTask.status)
    try {
      const res = await regenerateNodeQuiz(node.id)
      const freshTask = res?.task
      syncRegeneratedTaskIntoNodeState(freshTask)
      setQuizQuestionsMap({})
      setQuizQuestionIndex(0)
      setIsQuizSubmitted(false)
      setShowUnansweredConfirm(false)
      setHasNewHintAlert(false)
      setQuizShuffleNonce((prev) => prev + 1)
      setQuizVersion((prev) => prev + 1)
      saveQuizAnswer(activeTask.id, {
        questionsMap: {},
        selectedOption: null,
        isSubmitted: false,
        quizSubmitted: false,
        contentVersion: String(Date.now()),
      } as any)
      setIsPracticeModeQuiz(Boolean(res?.isPracticeMode || wasCompleted))
    } catch (err: any) {
      setPracticeError(err?.message || "Failed to generate a new quiz. Please try again.")
    } finally {
      setIsRegeneratingQuiz(false)
    }
  }, [
    isRegeneratingQuiz,
    isEvaluatingQuiz,
    isTaskCompleted,
    activeTask.id,
    activeTask.status,
    node.id,
    syncRegeneratedTaskIntoNodeState,
    saveQuizAnswer,
  ])

  const loadNodeSubmissions = React.useCallback(async () => {
    if (!hasLoadedRealNode || !isAuthenticated || !node.id || activeMode !== "coding") {
      return
    }
    setIsLoadingSubmissions(true)
    setSubmissionsError(null)
    try {
      const res = await fetchNodeSubmissions(node.id, { limit: 50 })
      setNodeSubmissions(res.submissions)
      setNodeProblems(res.problems)
    } catch (err: any) {
      setSubmissionsError(err?.message || "Failed to load submission history.")
    } finally {
      setIsLoadingSubmissions(false)
    }
  }, [hasLoadedRealNode, isAuthenticated, node.id, activeMode])

  React.useEffect(() => {
    if (activeMode === "coding" && hasLoadedRealNode && isAuthenticated) {
      void loadNodeSubmissions()
    }
  }, [activeMode, hasLoadedRealNode, isAuthenticated, loadNodeSubmissions])

  const handleBackToCurrentProblem = React.useCallback(() => {
    setActiveProblemOverride(null)
    setExecutionResult(null)
    setExecutionStatus("idle")
    setCodeRunOutcome("initial")
    setLastRunMetrics(null)
    setActiveAction(null)
    setIsOutdated(false)
    setTraceError(null)
    setActiveTrace(null)
    setIsTraceStale(false)
    executedCodeRef.current = ""
    const savedObj = userProgress.codeDrafts?.[activeTask.id] as any
    const savedCode = typeof savedObj === "string" ? savedObj : savedObj?.code
    const fallbackStarter = taskDetail?.starterCode || taskDetail?.initialCode || ""
    setCode(typeof savedCode === "string" ? savedCode : fallbackStarter)
  }, [activeTask.id, taskDetail, userProgress.codeDrafts])

  const handleRedoProblem = React.useCallback(
    async (problemId: string, mode: "fresh" | "code", submittedCode?: string) => {
      setPracticeError(null)
      const currentPid = taskDetail?.problemId
      const isCurrent = Boolean(currentPid && problemId === currentPid)

      let nextStarter = taskDetail?.starterCode || taskDetail?.initialCode || ""
      if (isCurrent) {
        setActiveProblemOverride(null)
      } else {
        const cachedProb = nodeProblems.find((p) => p.problemId === problemId)
        let probPayload = cachedProb?.problem || null
        let probTitle = cachedProb?.title || "Archived Problem"
        if (!probPayload || !probPayload.problemStatement) {
          try {
            const loaded = await fetchTaskProblemVersion(activeTask.id, problemId)
            probPayload = loaded.problem
            probTitle = loaded.title
          } catch (err: any) {
            setPracticeError(err?.message || "Could not load this problem version.")
            return
          }
        }
        nextStarter = probPayload?.starterCode || probPayload?.initialCode || ""
        setActiveProblemOverride({
          problemId,
          title: probTitle,
          isArchived: true,
          taskPayload: {
            ...probPayload,
            id: activeTask.id,
            nodeId: node.id,
            type: "coding",
            title: probTitle,
          },
        })
      }

      const nextCode =
        mode === "code" && typeof submittedCode === "string" ? submittedCode : nextStarter
      setCode(nextCode)
      setExecutionResult(null)
      setExecutionStatus("idle")
      setCodeRunOutcome("initial")
      setLastRunMetrics(null)
      setActiveAction(null)
      setIsOutdated(false)
      setTraceError(null)
      setActiveTrace(null)
      setIsTraceStale(false)
      executedCodeRef.current = ""
      if (codingMode === "visualize") {
        setCodingMode("code")
      }
      setCodingLeftTab("description")
      setReviewingSubmission(null)
    },
    [activeTask.id, codingMode, node.id, nodeProblems, taskDetail]
  )

  const handleGenerateNewCoding = React.useCallback(async () => {
    if (isRegeneratingCoding || executionStatus === "running") return
    setPracticeError(null)
    setIsRegeneratingCoding(true)
    const wasCompleted = isTaskCompleted(activeTask.id, activeTask.status)
    try {
      const res = await regenerateNodeCoding(node.id)
      const freshTask = res?.task
      const newStarter =
        typeof freshTask?.starterCode === "string"
          ? freshTask.starterCode
          : typeof freshTask?.content?.starterCode === "string"
          ? freshTask.content.starterCode
          : ""
      setActiveProblemOverride(null)
      syncRegeneratedTaskIntoNodeState(freshTask)
      setExecutionResult(null)
      setExecutionStatus("idle")
      setTraceError(null)
      setActiveTrace(null)
      setIsTraceStale(false)
      setIsOutdated(false)
      executedCodeRef.current = ""
      if (codingMode === "visualize") {
        setCodingMode("code")
      }
      if (newStarter) {
        setCode(newStarter)
        saveCodeDraft(activeTask.id, {
          code: newStarter,
          language: freshTask?.language || freshTask?.content?.language || taskDetail?.language || "C++",
          contentVersion: String(Date.now()),
        } as any)
      }
      setIsPracticeModeCoding(Boolean(res?.isPracticeMode || wasCompleted))
      void loadNodeSubmissions()
    } catch (err: any) {
      setPracticeError(err?.message || "Failed to generate a new problem. Please try again.")
    } finally {
      setIsRegeneratingCoding(false)
    }
  }, [
    isRegeneratingCoding,
    executionStatus,
    isTaskCompleted,
    activeTask.id,
    activeTask.status,
    node.id,
    syncRegeneratedTaskIntoNodeState,
    codingMode,
    saveCodeDraft,
    taskDetail?.language,
    loadNodeSubmissions,
  ])

  const handleRegenerateNodeTasks = React.useCallback(async () => {
    const groupId = (dynamicNode?.groupId || (node as any)?.groupId || "") as string
    if (!groupId || isRegeneratingNodeTasks) return
    setIsRegeneratingNodeTasks(true)
    try {
      await generateNodeTasks(groupId, node.id, true)
      setCachedWorkspaceNode(currentUser?.id, node.id, null)
      setNodeRetryNonce((n) => n + 1)
    } catch {
    } finally {
      setIsRegeneratingNodeTasks(false)
    }
  }, [dynamicNode?.groupId, node, isRegeneratingNodeTasks, currentUser?.id])

  const handleNextQuizQuestion = React.useCallback(() => {
    if (quizQuestionIndex < quizQuestions.length - 1) {
      setQuizQuestionIndex((prev) => prev + 1)
    }
  }, [quizQuestionIndex, quizQuestions.length])

  const handleCodeChange = React.useCallback(
    (nextValue: string | undefined) => {
      const nextCode = nextValue ?? ""
      setCode(nextCode)
      saveCodeDraft(activeDraftKey, {
        code: nextCode,
        language: effectiveTaskDetail?.language || "C++",
        contentVersion: taskContentVersion,
      } as any)
      setIsCodeSavedBadge(true)

      if (traceError) {
        setTraceError(null)
      }
      if (codingMode === "visualize" && activeTrace) {
        setIsTraceStale(true)
        setIsPlaying(false)
      }

      if (executedCodeRef.current && nextCode !== executedCodeRef.current) {
        setIsOutdated(true)
      }
    },
    [activeDraftKey, saveCodeDraft, effectiveTaskDetail?.language, taskContentVersion, codingMode, activeTrace, traceError]
  )

  const handleCompleteAndAdvance = React.useCallback(
    (targetTaskId?: string) => {
      if (targetTaskId) {
        const targetTask =
          node.tasks.find((t) => t.id === targetTaskId) || targetTaskId
        router.push(buildWorkspaceUrl(node.id, targetTask))
      }
    },
    [router, node.id, node.tasks]
  )

  const handleRunCode = React.useCallback(async () => {
    if (executionStatus === "running") return
    setExecutionStatus("running")
    setIsRunningCode(true)
    setActiveAction("run")
    setIsOutdated(false)

    saveCodeDraft(activeDraftKey, {
      code,
      language: effectiveTaskDetail?.language || "C++",
      contentVersion: taskContentVersion,
    } as any)

    try {
      const result = await runCode(
        activeTask.id,
        code,
        effectiveTaskDetail?.language || "C++",
        effectiveTaskDetail,
        activeProblemId
      )
      executedCodeRef.current = code
      setExecutionResult(result)
      setExecutionStatus(result.status)
      setIsRunningCode(false)

      const isPass = result.status === "success"
      setCodeRunOutcome(isPass ? "passed" : "warning")
      setLastRunMetrics(result.metrics)
      setHasNewHintAlert(!isPass && activeTool !== "tutor")
      setIsCodeSavedBadge(true)

      // Lưu kết quả vào sessionStorage để chống reset khi Alt-Tab
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.setItem(
            `offbyone_exec_result_${activeTask.id}_${activeProblemId || taskContentVersion}`,
            JSON.stringify({
              executionResult: result,
              executionStatus: result.status,
              codeRunOutcome: isPass ? "passed" : "warning",
              lastRunMetrics: result.metrics,
              activeAction: "run",
              code,
            })
          )
        } catch {}
      }
    } catch {
      setExecutionStatus("failed")
      setIsRunningCode(false)
    }
  }, [
    executionStatus,
    activeTask.id,
    activeDraftKey,
    activeProblemId,
    code,
    effectiveTaskDetail,
    taskContentVersion,
    saveCodeDraft,
    activeTool,
  ])

  const handleSubmitCode = React.useCallback(async () => {
    if (executionStatus === "running") return
    const wasNodeCompletedBeforeSubmit =
      node.tasks.length > 0 &&
      node.tasks.every((t) =>
        isTaskCompleted(t.id, t.status, (t as any).completed)
      )
    const activeGroupIdForModal =
      String(
        (dynamicNode as any)?.group_id ||
          (dynamicNode as any)?.groupId ||
          (node as any)?.groupId ||
          searchParams.get("g") ||
          ""
      ).trim() || null

    setExecutionStatus("running")
    setIsRunningCode(true)
    setActiveAction("submit")
    setIsOutdated(false)

    try {
      const result = await submitCode(
        activeTask.id,
        code,
        effectiveTaskDetail?.language || "C++",
        effectiveTaskDetail,
        vitality.nodeMetrics,
        activeProblemId
      )
      executedCodeRef.current = code
      setExecutionResult(result)
      setExecutionStatus(result.status)
      setIsRunningCode(false)

      const isPass = result.status === "success" || result.verdict === "AC"
      if (isPass) {
        vitality.resetConsecutiveFailures()
        const isFinalTaskOfNode =
          Boolean(result.nodeCompleted) ||
          node.tasks.every(
            (t) =>
              t.id === activeTask.id ||
              isTaskCompleted(t.id, t.status, (t as any).completed)
          )
        if (!isFinalTaskOfNode) {
          triggerTaskCelebration()
        } else if (!wasNodeCompletedBeforeSubmit) {
          dispatchGamificationRewards({
            newlyUnlocked: result.newlyUnlocked || [],
            xpEarned: result.xpEarned || 0,
            tokensEarned: result.tokensEarned || 0,
            hintTokens: result.hintTokens,
            levelUp: Boolean(result.levelUp),
            newLevel: result.newLevel,
            nodeCompleted: true,
            newlyCompleted: true,
            completedNode: result.completedNode
              ? {
                  ...result.completedNode,
                  groupId: result.completedNode.groupId || activeGroupIdForModal,
                }
              : {
                  id: node.id,
                  shortCode: node.shortCode || "01",
                  label: node.label,
                  groupId: activeGroupIdForModal,
                },
            nextNodes: result.nextNodes || [],
            nodeEvaluation: result.nodeEvaluation || null,
            courseCompleted: Boolean(result.courseCompleted),
            capstoneJustUnlocked: Boolean(result.capstoneJustUnlocked),
            nextTargetKind: result.nextTargetKind ?? null,
            capstoneProgress: result.capstoneProgress ?? null,
          })
        }
        completeTask(activeTask.id, null, vitality.nodeMetrics)
        if (currentUser?.id) {
          syncTaskProgressToSupabase(
            currentUser.id,
            activeTask.id,
            true,
            null,
            vitality.nodeMetrics
          ).catch(() => {})
        }
        saveCodeDraft(activeDraftKey, {
          code,
          language: effectiveTaskDetail?.language || "C++",
          isSubmitted: true,
          contentVersion: taskContentVersion,
        } as any)
        setCodeRunOutcome("passed")
        setHasNewHintAlert(false)
      } else {
        if (!isCodingTaskCompleted) {
          vitality.loseHeart(1)
          incrementCodingFailedAttempts()
        }
        setCodeRunOutcome("warning")
        setHasNewHintAlert(activeTool !== "tutor")
      }
      setLastRunMetrics(result.metrics)
      setIsCodeSavedBadge(true)
      void loadNodeSubmissions()

      // Lưu kết quả vào sessionStorage để chống reset khi Alt-Tab
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.setItem(
            `offbyone_exec_result_${activeTask.id}_${activeProblemId || taskContentVersion}`,
            JSON.stringify({
              executionResult: result,
              executionStatus: result.status,
              codeRunOutcome: isPass ? "passed" : "warning",
              lastRunMetrics: result.metrics,
              activeAction: "submit",
              code,
            })
          )
        } catch {}
      }
    } catch {
      setExecutionStatus("failed")
      setIsRunningCode(false)
    }
  }, [
    executionStatus,
    activeTask.id,
    activeDraftKey,
    activeProblemId,
    code,
    effectiveTaskDetail,
    taskContentVersion,
    completeTask,
    saveCodeDraft,
    activeTool,
    currentUser?.id,
    loadNodeSubmissions,
  ])

  const [isCompletingTheory, setIsCompletingTheory] = React.useState(false)
  const [isAdvancingFromQuiz, setIsAdvancingFromQuiz] = React.useState(false)
  const [navigatingTaskId, setNavigatingTaskId] = React.useState<string | null>(null)

  React.useEffect(() => {
    setIsCompletingTheory(false)
    setIsAdvancingFromQuiz(false)
    setNavigatingTaskId(null)
  }, [activeTask.id])

  const handleSelectTask = React.useCallback(
    (targetTaskId: string) => {
      if (targetTaskId === activeTask.id) return
      setNavigatingTaskId(targetTaskId)
      const targetTask =
        node.tasks.find((t) => t.id === targetTaskId) || targetTaskId
      router.push(buildWorkspaceUrl(node.id, targetTask))
    },
    [router, node.id, node.tasks, activeTask.id]
  )

  // TÃ¬m Task káº¿ tiáº¿p trong cÃ¹ng Node Ä‘á»ƒ Ä‘iá»u hÆ°á»›ng khi báº¥m nÃºt "Next: Take Quiz" hoáº·c "Submit"
  const nextTask = React.useMemo(() => {
    const currentIndex = node.tasks.findIndex((t) => t.id === activeTask.id)
    if (currentIndex >= 0 && currentIndex + 1 < node.tasks.length) {
      return node.tasks[currentIndex + 1]
    }
    return null
  }, [node.tasks, activeTask.id])

  const isTask1Completed = isTaskCompleted(node.tasks[0]?.id || "", node.tasks[0]?.status)

  const handleCompleteTask1AndProceed = React.useCallback(async () => {
    if (isCompletingTheory || isTransitioningToQuiz) return
    const theoryTaskId = activeTask.id
    const isFinalTaskOfNode = node.tasks.every(
      (t) =>
        t.id === theoryTaskId ||
        isTaskCompleted(t.id, t.status, (t as any).completed)
    )

    if (nextTask) {
      setQuizTransitionError(null)
      setTaskDetailError(null)
      setIsTransitioningToQuiz(true)
      pendingTheoryCompletionIdRef.current = theoryTaskId
      handleCompleteAndAdvance(nextTask.id)
      try {
        await completeTask(theoryTaskId)
        markCachedWorkspaceTaskCompleted(currentUser?.id, node.id, theoryTaskId)
        pendingTheoryCompletionIdRef.current = null
        if (!isFinalTaskOfNode) {
          triggerTaskCelebration()
        }
      } catch (err) {
        setQuizTransitionError(
          err instanceof Error
            ? err.message
            : "Could not save Theory progress. Please check your connection and try again."
        )
      } finally {
        setIsTransitioningToQuiz(false)
      }
      return
    }

    setIsCompletingTheory(true)
    try {
      await completeTask(theoryTaskId)
      markCachedWorkspaceTaskCompleted(currentUser?.id, node.id, theoryTaskId)
      if (!isFinalTaskOfNode) {
        triggerTaskCelebration()
      }
    } catch {
      return
    } finally {
      setIsCompletingTheory(false)
    }
  }, [
    isCompletingTheory,
    isTransitioningToQuiz,
    activeTask.id,
    currentUser?.id,
    node.id,
    node.tasks,
    isTaskCompleted,
    completeTask,
    nextTask,
    handleCompleteAndAdvance,
  ])

  const handleRetryQuizTransition = React.useCallback(async () => {
    setQuizTransitionError(null)
    setTaskDetailError(null)
    setIsTransitioningToQuiz(true)
    const pendingId = pendingTheoryCompletionIdRef.current || node.tasks[0]?.id || null
    try {
      if (pendingId && !isTaskCompleted(pendingId, node.tasks[0]?.status)) {
        await completeTask(pendingId)
        markCachedWorkspaceTaskCompleted(currentUser?.id, node.id, pendingId)
        pendingTheoryCompletionIdRef.current = null
      }
      setNodeRetryNonce((n) => n + 1)
    } catch (err) {
      setQuizTransitionError(
        err instanceof Error
          ? err.message
          : "Could not save Theory progress or load Quiz. Please try again."
      )
    } finally {
      setIsTransitioningToQuiz(false)
    }
  }, [completeTask, currentUser?.id, isTaskCompleted, node.id, node.tasks])

  const handleCompleteQuizAndOpenCode = React.useCallback(async () => {
    if (!isQuizFullyCompleted || isAdvancingFromQuiz) return
    setIsAdvancingFromQuiz(true)
    let didNavigate = false
    try {
      markCachedWorkspaceTaskCompleted(currentUser?.id, node.id, activeTask.id)
      if (nextTask) {
        didNavigate = true
        handleCompleteAndAdvance(nextTask.id)
      }
    } finally {
      if (!didNavigate) {
        setIsAdvancingFromQuiz(false)
      }
    }
  }, [
    isQuizFullyCompleted,
    isAdvancingFromQuiz,
    activeTask.id,
    currentUser?.id,
    node.id,
    nextTask,
    handleCompleteAndAdvance,
  ])

  const handleCopyTheoryCode = React.useCallback((text: string) => {
    if (!text) return
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedTheoryCode(true)
    setTimeout(() => setCopiedTheoryCode(false), 2000)
  }, [])

  const handleEditorDidMount: OnMount = (editor, monaco) => {
    editorRef.current = editor
    monacoRef.current = monaco
    const defaultLine = socraticProfile.faultyLine.line || 18
    editor.setPosition({ lineNumber: defaultLine, column: 1 })
    editor.onDidChangeCursorPosition((e) => {
      setCursorPos({
        line: e.position.lineNumber,
        col: e.position.column,
      })
    })
  }

  const selectedQuizOptionObj = React.useMemo(() => {
    if (!currentQSelectedOption || !Array.isArray(currentQ?.options)) return null
    return (
      currentQ.options.find(
        (opt: any) => opt.id === currentQSelectedOption
      ) || null
    )
  }, [currentQSelectedOption, currentQ])

  const resolvedProblem = React.useMemo(
    () => normalizeTaskToProblemDetail(effectiveTaskDetail, activeTask.title),
    [effectiveTaskDetail, activeTask.title]
  )

  if (isInitializing || !isAuthenticated || isLoadingNode) {
    return <WorkspacePageSkeleton />
  }

  if (nodeLoadError || !hasLoadedRealNode) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#EEF1F6] dark:bg-[#0b0d14] p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] p-6 shadow-xl text-center space-y-4">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/10 text-amber-500">
            <AlertTriangle className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#111827] dark:text-slate-100">
              Unable to load lesson
            </h2>
            <p className="text-xs leading-relaxed text-[#4B5563] dark:text-slate-400">
              {nodeLoadError || "Lesson data is not ready or has been removed."}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <Link
              href="/roadmap"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D1D8E3] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/70 px-3.5 text-xs font-semibold text-[#111827] dark:text-slate-200 hover:bg-[#E2E8F0] dark:hover:bg-slate-800 transition-colors"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Roadmap</span>
            </Link>
            <button
              type="button"
              onClick={() => setNodeRetryNonce((n) => n + 1)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white hover:bg-[#4338CA] transition-colors"
            >
              <RotateCcw className="size-3.5" />
              <span>Retry</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#EEF1F6] dark:bg-[#0b0d14] font-sans text-[#111827] dark:text-slate-300 selection:bg-indigo-500/30 selection:text-white transition-opacity duration-200">
      <WorkspaceOnboardingTip />
      {/* ==================== 1. UNIFIED STICKY TOPBAR (STICKY TOP-0 Z-40) ==================== */}
      <header className="flex h-14 w-full shrink-0 items-center justify-between gap-3 lg:gap-4 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC]/95 dark:bg-[#0b0d14]/90 px-4 sm:px-6 z-40 backdrop-blur-md">
        {/* Left cluster */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={
              (() => {
                const gid =
                  String(
                    (dynamicNode as any)?.group_id ||
                      (dynamicNode as any)?.groupId ||
                      (node as any)?.groupId ||
                      searchParams.get("g") ||
                      ""
                  ).trim()
                return gid
                  ? `${WORKSPACE_LINKS.backToSkillTree}?g=${encodeURIComponent(gid)}`
                  : WORKSPACE_LINKS.backToSkillTree
              })()
            }
            className="inline-flex h-8 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] px-2.5 text-xs font-semibold text-[#111827] dark:text-slate-300 transition-colors hover:border-[#CBD5E1] dark:hover:border-slate-700 hover:text-black dark:hover:text-white hover:bg-[#F1F5F9] dark:hover:bg-[#181d2c]"
            title="Back to Learning Roadmap"
          >
            <ArrowLeft className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
            <span className="hidden sm:inline">Roadmap</span>
          </Link>

          <div className="h-4 w-px shrink-0 bg-[#D1D8E3] dark:bg-slate-800 hidden sm:block" />

          <div className="flex items-center gap-2 min-w-0">
            <span
              className="max-w-[180px] xl:max-w-[240px] truncate text-xs sm:text-sm font-bold text-[#111827] dark:text-slate-100"
              title={`${node.shortCode ? `${node.shortCode} ` : ""}${node.label}`}
            >
              {node.shortCode ? `${node.shortCode} ` : ""}{node.label}
            </span>
            <span className="rounded-full bg-[#EEF2FF] border border-[#C7D2FE] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5] dark:bg-indigo-500/10 dark:border-indigo-500/30 dark:text-indigo-400 shrink-0">
              {completedTasksCount}/{Math.max(node.tasks.length, stepperTasks.length)}
            </span>
          </div>
        </div>

        {/* Center cluster (3-Step Segmented Stepper) */}
        <div
          data-tour="workspace-tabs"
          className="hidden md:flex shrink-0 items-center rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#E4E9F2] dark:bg-[#0d0f17] p-1 gap-1"
        >
          {stepperTasks.map((st) => (
            <button
              key={st.id}
              type="button"
              disabled={st.isLocked}
              onClick={() => {
                if (st.isLocked) return
                if (st.isPending && (st.type === "quiz" || st.type === "coding")) {
                  setPendingTabMode(st.type)
                  return
                }
                setPendingTabMode(null)
                handleSelectTask(st.id)
              }}
              className={cn(
                "inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-all",
                st.isActive
                  ? "border border-[#C7D2FE] bg-[#FFFFFF] text-[#4F46E5] shadow-xs font-bold dark:border-indigo-500/50 dark:bg-indigo-500/20 dark:text-white"
                  : st.isDone
                  ? "text-[#4B5563] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white hover:bg-[#FFFFFF]/70 dark:hover:bg-slate-800/50 cursor-pointer"
                  : st.isAvailable
                  ? "text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200 hover:bg-[#FFFFFF]/40 dark:hover:bg-slate-800/30 cursor-pointer"
                  : "text-[#94A3B8] dark:text-slate-600 opacity-50 cursor-not-allowed"
              )}
            >
              {st.isDone ? (
                <Check className="size-3 text-[#059669] dark:text-emerald-400 stroke-[3]" />
              ) : st.isLocked ? (
                <Lock className="size-2.5 text-slate-500 dark:text-slate-600" />
              ) : (
                st.taskIcon
              )}
              <span>{`0${st.idx + 1} ${st.typeLabel}`}</span>
              {st.isDone && (
                <span className="size-1.5 rounded-full bg-[#059669] dark:bg-emerald-400" />
              )}
            </button>
          ))}
        </div>

        {/* Right cluster */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Zero AI Assistant Toggle Button */}
          <button
            type="button"
            onClick={() => {
              setHasNewHintAlert(false)
              if (activeMode === "coding" && codingMode === "visualize") {
                setVizRightTab((prev) => (prev === "zero" ? "inspector" : "zero"))
              } else {
                setActiveTool((prev) => (prev === "tutor" ? null : "tutor"))
              }
            }}
            className={cn(
              "inline-flex h-8 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-all shadow-xs cursor-pointer",
              (
                activeMode === "coding" && codingMode === "visualize"
                  ? vizRightTab === "zero"
                  : activeTool === "tutor"
              )
                ? "border-[#4F46E5] bg-[#E0E7FF] text-[#3730A3] dark:border-indigo-400 dark:bg-indigo-500/30 dark:text-white"
                : "border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] hover:bg-[#E0E7FF] dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
            )}
            title="Toggle OffByOne AI Socratic Companion"
          >
            <span className="relative flex size-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            <Sparkles className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
            <span>OffByOne AI</span>
          </button>

          <div className="h-4 w-px bg-[#D1D8E3] dark:bg-slate-800 hidden sm:block" />

          <ThemeToggleButton />
          <UserProfileMenu xpCompact hideUserMetaBelow2xl triggerTourId="workspace-user-menu" />
        </div>
      </header>

      {/* Mobile Stepper bar (< md) */}
      <div className="flex md:hidden border-b border-[#D1D8E3] dark:border-slate-800 bg-[#E4E9F2] dark:bg-[#0d0f17] px-4 py-1.5 gap-1 overflow-x-auto">
        {stepperTasks.map((st) => (
          <button
            key={st.id}
            type="button"
            disabled={st.isLocked}
            onClick={() => {
              if (st.isLocked) return
              if (st.isPending && (st.type === "quiz" || st.type === "coding")) {
                setPendingTabMode(st.type)
                return
              }
              setPendingTabMode(null)
              handleSelectTask(st.id)
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold shrink-0 transition-all",
              st.isActive
                ? "border border-[#C7D2FE] bg-[#FFFFFF] text-[#4F46E5] font-bold dark:border-indigo-500/50 dark:bg-indigo-500/20 dark:text-white"
                : st.isDone
                ? "text-[#4B5563] dark:text-slate-300 hover:text-black dark:hover:text-white"
                : "text-[#94A3B8] dark:text-slate-600 opacity-50"
            )}
          >
            {st.isDone ? (
              <Check className="size-3 text-[#059669] dark:text-emerald-400 stroke-[3]" />
            ) : st.isLocked ? (
              <Lock className="size-2.5 text-slate-500 dark:text-slate-600" />
            ) : (
              st.taskIcon
            )}
            <span>{`0${st.idx + 1} ${st.typeLabel}`}</span>
          </button>
        ))}
      </div>

      {/* Main Workspace Body */}
      <main className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* -------------------- Cá»˜T 2 (GIá»®A): VÃ™NG LÃ€M VIá»†C CHÃNH (THEORY / QUIZ / CODING) -------------------- */}
        <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
          {pendingTabMode ? (
            <section className="flex min-h-0 flex-1 items-center justify-center bg-[#EEF1F6] dark:bg-[#0b0d14] p-6">
              <div className="w-full max-w-md rounded-2xl border border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e] p-6 text-center shadow-lg space-y-4">
                <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-[#7aa2f7]/35 bg-[#7aa2f7]/10 text-[#4F46E5] dark:text-[#7aa2f7]">
                  <Loader2 className="size-5 animate-spin" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-sm font-bold text-[#111827] dark:text-white">
                    {pendingTabMode === "quiz"
                      ? "Generating interactive quiz..."
                      : "Crafting coding challenge & test cases..."}
                  </h3>
                  <p className="font-mono text-[11px] text-[#4B5563] dark:text-[#787c99]">
                    This tab will load automatically as soon as it is ready.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingTabMode(null)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-[#3b4261] bg-[#F8FAFC] dark:bg-[#1a1b26] px-3 font-mono text-[11px] font-semibold text-[#111827] dark:text-[#c0caf5] hover:border-[#4F46E5] dark:hover:border-[#7aa2f7] transition-colors"
                >
                  <BookOpen className="size-3.5" />
                  <span>Back to Theory</span>
                </button>
              </div>
            </section>
          ) : activeMode !== "coding" ? (
            <section className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#EEF1F6] dark:bg-[#0b0d14] custom-description-scrollbar">
              {/* Main Content Area: Max-W-1440px Centered Full-Width */}
              <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-between px-4 sm:px-6 py-6 space-y-6">
                {/* ==================== TRáº NG THÃI 1: INTERACTIVE TECH DOCS (THEORY) ==================== */}
                {activeMode === "theory" && (
                  <div className="space-y-6">
                    <div className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-5 sm:p-6 shadow-sm space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#4F46E5] dark:text-indigo-400 uppercase tracking-wider">
                          Task 1 of {Math.max(1, node.tasks.length)} • Theory
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {taskDetail?.slideReference && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5] dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300">
                              <FileText className="size-3" />
                              <span>{taskDetail.slideReference}</span>
                            </span>
                          )}
                          {((node as any).target_complexity || node.complexity) && (
                            <span className="rounded-md border border-[#D1D8E3] bg-[#F1F5F9] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4B5563] dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                              {(node as any).target_complexity || node.complexity}
                            </span>
                          )}
                        </div>
                      </div>
                      <h3 className="text-xl sm:text-2xl font-bold text-[#111827] dark:text-slate-100">
                        <TheoryInlineText text={taskDetail?.title || node.label || ""} />
                      </h3>
                      {node.description && (
                        <p className="text-sm leading-relaxed text-[#4B5563] dark:text-slate-400">
                          <TheoryInlineText text={node.description} />
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                      <div className="lg:col-span-8 rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-6 sm:p-7 shadow-sm">
                        {taskDetail?.markdownContent ? (
                          <TheoryMarkdownView
                            content={taskDetail.markdownContent}
                            onOpenPdfSlides={() => setIsPdfModalOpen(true)}
                          />
                        ) : (
                          <p className="text-sm leading-7 text-[#4B5563] dark:text-slate-400">
                            <TheoryInlineText
                              text={taskDetail?.summaryLead || node.description || "Theory content is being updated."}
                              onOpenPdfSlides={() => setIsPdfModalOpen(true)}
                            />
                          </p>
                        )}
                      </div>

                      <div className="lg:col-span-4 lg:sticky lg:top-20 self-start space-y-4">
                        {Array.isArray(taskDetail?.keyTakeaways) && taskDetail.keyTakeaways.length > 0 && (
                          <div className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-4 shadow-sm space-y-2.5">
                            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#111827] dark:text-slate-200">
                              <BookOpen className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                              <span>Key Takeaways</span>
                            </div>
                            <ul className="space-y-2">
                              {taskDetail.keyTakeaways.map((point: string, kIdx: number) => (
                                <li
                                  key={kIdx}
                                  className="flex items-start gap-2 rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0d0f17] px-3 py-2 text-xs leading-relaxed text-[#374151] dark:text-slate-300"
                                >
                                  <Check className="mt-0.5 size-3.5 shrink-0 text-[#059669] dark:text-emerald-400" />
                                  <span>
                                    <TheoryInlineText
                                      text={point}
                                      onOpenPdfSlides={() => setIsPdfModalOpen(true)}
                                    />
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-4 shadow-sm space-y-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#4B5563] dark:text-slate-400 font-medium">Progress Status</span>
                            {isTask1Completed ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F4EE] border border-[#A7F3D0] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#059669] dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-400">
                                <Check className="size-3 stroke-[3]" /> Theory Completed
                              </span>
                            ) : (
                              <span className="font-mono text-[#4B5563] dark:text-slate-400 text-[11px]">Ready to advance</span>
                            )}
                          </div>

                          {isTask1Completed ? (
                            nextTask && (
                              <ActionButton
                                isLoading={navigatingTaskId === nextTask.id}
                                loadingText="Opening..."
                                trailingIcon={<ArrowRight className="size-4" />}
                                onClick={() => handleSelectTask(nextTask.id)}
                                className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] text-xs font-bold text-[#4F46E5] shadow-xs transition-all hover:bg-[#E0E7FF] dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-indigo-300 dark:hover:bg-indigo-500/30 active:scale-[0.99]"
                              >
                                <span>Continue to Task 2: Quiz</span>
                              </ActionButton>
                            )
                          ) : (
                            nextTask && (
                              <ActionButton
                                isLoading={isCompletingTheory}
                                loadingText="Saving..."
                                trailingIcon={<ArrowRight className="size-4" />}
                                onClick={handleCompleteTask1AndProceed}
                                className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#4F46E5] text-xs font-bold text-white shadow-md shadow-[#4F46E5]/30 transition-all hover:bg-[#4338CA] active:scale-[0.99]"
                              >
                                <span>Mark as Completed &amp; Take Quiz</span>
                              </ActionButton>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ==================== TRáº NG THÃI 2: INTERACTIVE QUIZ (2 Cá»˜T 8/4) ==================== */}
                {activeMode === "quiz" && (isTransitioningToQuiz || (isLoadingTaskDetail && (!currentQ || !Array.isArray(currentQ.options) || currentQ.options.length === 0))) && (
                  <div className="mx-auto max-w-lg rounded-2xl border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] p-8 text-center shadow-sm space-y-3">
                    <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-indigo-400/30 bg-indigo-500/10 text-indigo-400">
                      <Loader2 className="size-5 animate-spin" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-[#111827] dark:text-slate-100">
                        Preparing Quiz...
                      </h3>
                      <p className="text-xs text-[#4B5563] dark:text-slate-400">
                        Saving your Theory progress and loading quiz questions.
                      </p>
                    </div>
                  </div>
                )}

                {activeMode === "quiz" && !isTransitioningToQuiz && !isLoadingTaskDetail && (quizTransitionError || (taskDetailError && (!currentQ || !Array.isArray(currentQ.options) || currentQ.options.length === 0))) && (
                  <div className="mx-auto max-w-lg rounded-2xl border border-rose-300/60 dark:border-rose-500/30 bg-[#FFFFFF] dark:bg-[#121520] p-6 text-center shadow-sm space-y-4">
                    <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/10 text-rose-500">
                      <AlertTriangle className="size-5" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-[#111827] dark:text-slate-100">
                        Unable to load Quiz
                      </h3>
                      <p className="text-xs text-[#4B5563] dark:text-slate-400">
                        {quizTransitionError || taskDetailError}
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-2.5">
                      {node.tasks[0] && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuizTransitionError(null)
                            setTaskDetailError(null)
                            handleSelectTask(node.tasks[0].id)
                          }}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#D1D8E3] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/70 px-3.5 text-xs font-semibold text-[#111827] dark:text-slate-200 hover:bg-[#E2E8F0] dark:hover:bg-slate-800 transition-colors"
                        >
                          <ArrowLeft className="size-3.5" />
                          <span>Back to Theory</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRetryQuizTransition()}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white hover:bg-[#4338CA] transition-colors"
                      >
                        <RotateCcw className="size-3.5" />
                        <span>Retry</span>
                      </button>
                    </div>
                  </div>
                )}

                {activeMode === "quiz" && !isTransitioningToQuiz && !isLoadingTaskDetail && !quizTransitionError && !taskDetailError && (!currentQ || !Array.isArray(currentQ.options) || currentQ.options.length === 0) && (
                  <div className="mx-auto max-w-lg rounded-2xl border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] p-6 text-center shadow-sm space-y-4">
                    <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/10 text-amber-500">
                      <AlertTriangle className="size-5" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-[#111827] dark:text-slate-100">
                        No valid quiz questions available for this lesson
                      </h3>
                      <p className="text-xs text-[#4B5563] dark:text-slate-400">
                        Quiz data is empty or malformed. You can regenerate this lesson now.
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-2.5">
                      <Link
                        href="/roadmap"
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#D1D8E3] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/70 px-3.5 text-xs font-semibold text-[#111827] dark:text-slate-200 hover:bg-[#E2E8F0] dark:hover:bg-slate-800 transition-colors"
                      >
                        <ArrowLeft className="size-3.5" />
                        <span>Back to Roadmap</span>
                      </Link>
                      {(dynamicNode?.groupId || (node as any)?.groupId) && (
                        <ActionButton
                          isLoading={isRegeneratingNodeTasks}
                          loadingText="Regenerating..."
                          icon={<RotateCcw className="size-3.5" />}
                          onClick={handleRegenerateNodeTasks}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#4F46E5] px-4 text-xs font-bold text-white hover:bg-[#4338CA] transition-colors"
                        >
                          <span>Regenerate Tasks</span>
                        </ActionButton>
                      )}
                    </div>
                  </div>
                )}

                {activeMode === "quiz" && !isTransitioningToQuiz && !quizTransitionError && currentQ && Array.isArray(currentQ.options) && currentQ.options.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Cá»™t TrÃ¡i (lg:col-span-8) â€” Active Question Stage */}
                    <div className="lg:col-span-8 space-y-5">
                      {isQuizSubmitted && (
                        isQuizFullyCompleted ? (
                          <div className="flex items-start gap-3 rounded-xl border border-emerald-300 border-l-4 border-l-emerald-500 bg-emerald-50 px-4 py-3.5 shadow-sm dark:border-emerald-500/40 dark:border-l-emerald-400 dark:bg-emerald-500/15">
                            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300">
                              <CheckCircle2 className="size-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                                Quiz Passed — Score {correctQuizQuestionsCount}/{quizQuestions.length} ({Math.round((correctQuizQuestionsCount / quizQuestions.length) * 100)}%)
                              </p>
                              <p className="mt-0.5 text-xs sm:text-sm text-emerald-900/90 dark:text-emerald-100/90">
                                {nextTask
                                  ? "Great work! Coding is now unlocked. Review your answers or proceed below."
                                  : "Great work! You passed this quiz. Review your answers or complete the module below."}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start gap-3 rounded-xl border border-amber-300 border-l-4 border-l-amber-500 bg-amber-50 px-4 py-3.5 shadow-sm dark:border-amber-500/40 dark:border-l-amber-400 dark:bg-amber-500/15">
                            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-700 dark:bg-amber-500/25 dark:text-amber-300">
                              <AlertTriangle className="size-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                                Quiz Not Passed — Score {correctQuizQuestionsCount}/{quizQuestions.length} ({Math.round((correctQuizQuestionsCount / quizQuestions.length) * 100)}%)
                              </p>
                              <p className="mt-0.5 text-xs sm:text-sm text-amber-900/90 dark:text-amber-100/90">
                                {isPracticeModeQuiz || isTaskCompleted(activeTask.id, activeTask.status)
                                  ? "Practice attempt finished — score below 75%. Review your answers or try again."
                                  : `Need at least 75% to unlock ${nextTask ? "Coding" : "completion"}. Review your answers or retry.`}
                              </p>
                            </div>
                          </div>
                        )
                      )}

                      {practiceError && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 border-l-4 border-l-rose-500 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-500 dark:text-rose-400" />
                          <span>{practiceError}</span>
                        </div>
                      )}

                      {/* Question Prompt Card */}
                      <div
                        key={`quiz-card-${quizVersion}-${quizQuestionIndex}`}
                        className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-5 sm:p-6 shadow-sm space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-mono text-[10.5px] font-bold text-[#4F46E5] dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-400 uppercase tracking-wider">
                              Question {quizQuestionIndex + 1} of {quizQuestions.length}
                            </span>
                            {isPracticeModeQuiz && (
                              <span className="rounded-md border border-amber-400/50 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-300">
                                Practice Mode
                              </span>
                            )}
                            <span className="font-mono text-[11px] text-[#4B5563] dark:text-slate-400">
                              Select the best answer below
                            </span>
                          </div>
                          <div className="flex items-center gap-2 font-mono text-xs">
                            {isQuizSubmitted ? (
                              isCurrentQCorrect ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-[#A7F3D0] bg-[#E6F4EE] px-2.5 py-0.5 font-bold text-[#059669] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                                  <Check className="size-3 stroke-[3]" /> Correct
                                </span>
                              ) : currentQSelectedOption ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-0.5 font-bold text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-400">
                                  <X className="size-3 stroke-[3]" /> Incorrect
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-bold text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                                  Unanswered
                                </span>
                              )
                            ) : currentQSelectedOption ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-0.5 font-bold text-[#4F46E5] dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-300">
                                Answered
                              </span>
                            ) : (
                              <span className="text-[#94A3B8] dark:text-slate-500">Unanswered</span>
                            )}
                          </div>
                        </div>

                        <h3 className="text-base sm:text-lg font-bold text-[#111827] dark:text-slate-100 leading-snug">
                          <TheoryInlineText
                            text={String(currentQ.prompt || "")}
                            onOpenPdfSlides={() => setIsPdfModalOpen(true)}
                          />
                        </h3>
                      </div>

                      <div className="space-y-3">
                        {currentQ.options.map((option: any, optIdx: number) => {
                          const isSelected = currentQSelectedOption === option.id
                          const isSelectedCorrect = isQuizSubmitted && isSelected && isCurrentQCorrect
                          const isSelectedIncorrect = isQuizSubmitted && isSelected && !isCurrentQCorrect

                          return (
                            <button
                              key={`${quizQuestionIndex}-${optIdx}-${option.id}`}
                              type="button"
                              disabled={isEvaluatingQuiz || isQuizSubmitted}
                              onClick={() => handleSelectQuizOption(option.id)}
                              className={cn(
                                "relative flex w-full items-center rounded-xl border p-4 text-left transition-all shadow-sm",
                                isQuizSubmitted ? "cursor-default" : "cursor-pointer",
                                isSelectedCorrect && "border-[#059669] bg-[#E6F4EE] ring-1 ring-[#059669] dark:border-emerald-500/80 dark:bg-emerald-500/15 dark:ring-emerald-500/50",
                                isSelectedIncorrect && "border-rose-500 bg-rose-50 ring-1 ring-rose-400 dark:border-rose-500/80 dark:bg-rose-500/15 dark:ring-rose-500/50",
                                !isQuizSubmitted && isSelected && "border-[#4F46E5] bg-[#EEF2FF] ring-1 ring-[#4F46E5] dark:border-indigo-500 dark:bg-indigo-500/15 dark:ring-indigo-500",
                                !isSelectedCorrect && !isSelectedIncorrect && !(!isQuizSubmitted && isSelected) && (
                                  isQuizSubmitted
                                    ? "border-[#D1D8E3]/70 bg-[#FFFFFF]/70 opacity-75 dark:border-slate-800/60 dark:bg-[#121520]/60"
                                    : "border-[#D1D8E3] bg-[#FFFFFF] hover:border-[#4F46E5]/40 hover:bg-[#F8FAFC] dark:border-slate-800/80 dark:bg-[#121520] dark:hover:border-indigo-500/40 dark:hover:bg-[#161a29]"
                                )
                              )}
                            >
                              <span
                                className={cn(
                                  "flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-colors",
                                  isSelectedCorrect && "bg-[#059669] text-white dark:bg-emerald-500 dark:text-[#0b0d14]",
                                  isSelectedIncorrect && "bg-rose-500 text-white",
                                  !isQuizSubmitted && isSelected && "bg-[#4F46E5] text-white dark:bg-indigo-500",
                                  !isSelectedCorrect && !isSelectedIncorrect && !(!isQuizSubmitted && isSelected) && "bg-[#E4E9F2] text-[#111827] dark:bg-[#1e2336] dark:text-slate-300"
                                )}
                              >
                                {["A", "B", "C", "D"][optIdx] || option.id}
                              </span>

                              <span
                                className={cn(
                                  "flex-1 px-4 text-xs font-medium sm:text-sm leading-relaxed",
                                  isSelectedCorrect
                                    ? "text-[#059669] dark:text-emerald-200 font-semibold"
                                    : isSelectedIncorrect
                                    ? "text-rose-700 dark:text-rose-200 font-semibold"
                                    : isSelected
                                    ? "text-[#4F46E5] dark:text-white font-semibold"
                                    : "text-[#111827] dark:text-slate-300"
                                )}
                              >
                                <TheoryInlineText text={String(option.text || "")} />
                              </span>

                              {isSelectedCorrect && (
                                <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-[#059669] px-2.5 py-1 text-[11px] font-bold text-white shadow-sm dark:bg-emerald-500 dark:text-[#0b0d14]">
                                  <Check className="size-3 stroke-[3]" />
                                  <span>Correct</span>
                                </span>
                              )}

                              {isSelectedIncorrect && (
                                <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-rose-500 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
                                  <X className="size-3 stroke-[3]" />
                                  <span>Incorrect</span>
                                </span>
                              )}
                            </button>
                          )
                        })}
                      </div>

                      {isQuizSubmitted && (
                        isCurrentQCorrect ? (
                          <div className="flex items-start gap-3 rounded-xl border border-emerald-300 border-l-4 border-l-emerald-500 bg-emerald-50 px-4 py-3 text-xs sm:text-sm shadow-xs dark:border-emerald-500/40 dark:border-l-emerald-400 dark:bg-emerald-500/15">
                            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
                            <p className="leading-relaxed">
                              <span className="font-semibold text-emerald-950 dark:text-emerald-200">
                                Correct:{" "}
                              </span>
                              <span className="text-emerald-900/90 dark:text-emerald-100/90">
                                {currentQState.explanation || currentQ.explanation ? (
                                  <TheoryInlineText
                                    text={String(currentQState.explanation || currentQ.explanation)}
                                  />
                                ) : (
                                  "Great job! You selected the right answer."
                                )}
                              </span>
                            </p>
                          </div>
                        ) : (
                          <div className="flex items-start gap-3 rounded-xl border border-rose-300 border-l-4 border-l-rose-500 bg-rose-50 px-4 py-3 text-xs sm:text-sm shadow-xs dark:border-rose-500/40 dark:border-l-rose-500 dark:bg-rose-500/15">
                            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                            <p className="leading-relaxed">
                              <span className="font-semibold text-rose-950 dark:text-rose-200">
                                {currentQSelectedOption ? "Incorrect: " : "Unanswered: "}
                              </span>
                              <span className="text-rose-900/90 dark:text-rose-100/90">
                                {currentQSelectedOption
                                  ? "Try reviewing Theory or asking OffByOne for a hint before retrying."
                                  : "This question was left unanswered. Review Theory or ask OffByOne for a hint before retrying."}
                              </span>
                            </p>
                          </div>
                        )
                      )}

                      {showUnansweredConfirm && (
                        <div className="rounded-xl border border-amber-400/60 bg-amber-50 p-4 shadow-sm dark:border-amber-500/40 dark:bg-amber-500/10 space-y-3">
                          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                            <p className="leading-relaxed font-medium">
                              You still have {unansweredQuizIndices.length} unanswered{" "}
                              {unansweredQuizIndices.length === 1 ? "question" : "questions"} (
                              {unansweredQuizIndices.map((i: number) => `Q${i + 1}`).join(", ")}). Complete them before submitting?
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setShowUnansweredConfirm(false)
                                if (unansweredQuizIndices.length > 0) {
                                  setQuizQuestionIndex(unansweredQuizIndices[0])
                                }
                              }}
                              className="inline-flex h-8 cursor-pointer items-center rounded-lg bg-[#4F46E5] px-3.5 text-xs font-bold text-white hover:bg-[#4338CA] transition-colors"
                            >
                              Complete Remaining
                            </button>
                            <ActionButton
                              isLoading={isEvaluatingQuiz}
                              loadingText="Submitting..."
                              onClick={() => void executeSubmitQuiz()}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400/70 bg-white px-3.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-[#121520] dark:text-amber-200 dark:hover:bg-amber-500/20 transition-colors"
                            >
                              <span>Submit Anyway</span>
                            </ActionButton>
                          </div>
                        </div>
                      )}

                      {/* Grounded Action Bar at Bottom of Quiz */}
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-4 shadow-sm">
                        <div className="flex items-center gap-2">
                          {/* Prev / Next Question Buttons */}
                          <button
                            type="button"
                            disabled={quizQuestionIndex === 0}
                            onClick={() => setQuizQuestionIndex((prev) => Math.max(0, prev - 1))}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#F1F5F9] dark:bg-[#0d0f17] px-3 text-xs font-semibold text-[#111827] dark:text-slate-300 hover:bg-[#FFFFFF] dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          >
                            <ArrowLeft className="size-3.5" />
                            <span>Prev</span>
                          </button>

                          <button
                            type="button"
                            disabled={quizQuestionIndex === quizQuestions.length - 1}
                            onClick={() => setQuizQuestionIndex((prev) => Math.min(quizQuestions.length - 1, prev + 1))}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#F1F5F9] dark:bg-[#0d0f17] px-3 text-xs font-semibold text-[#111827] dark:text-slate-300 hover:bg-[#FFFFFF] dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                          >
                            <span>Next</span>
                            <ArrowRight className="size-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          {(isQuizSubmitted || isTaskCompleted(activeTask.id, activeTask.status)) && (
                            <ActionButton
                              isLoading={isRegeneratingQuiz}
                              disabled={isEvaluatingQuiz}
                              loadingText={
                                isCurrentNodeCapstone
                                  ? "Generating 15 new questions..."
                                  : "Generating new quiz..."
                              }
                              icon={<Sparkles className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />}
                              onClick={() => void handleGenerateNewQuiz()}
                              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-3.5 text-xs font-semibold text-[#4F46E5] hover:bg-[#E0E7FF] dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25 transition-colors"
                            >
                              <span>New Quiz</span>
                            </ActionButton>
                          )}
                          {isQuizFullyCompleted ? (
                            <>
                              <button
                                type="button"
                                disabled={isRegeneratingQuiz}
                                onClick={handleRetryQuiz}
                                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#D1D8E3] dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#161a29] px-3.5 text-xs font-semibold text-[#374151] dark:text-slate-200 hover:border-[#4F46E5] dark:hover:border-indigo-500/60 disabled:opacity-50 transition-colors"
                              >
                                <RotateCcw className="size-3.5" />
                                <span>Retry Quiz</span>
                              </button>
                              <ActionButton
                                isLoading={isAdvancingFromQuiz}
                                disabled={isRegeneratingQuiz}
                                loadingText="Opening..."
                                trailingIcon={<ArrowRight className="size-3.5 stroke-[2.5]" />}
                                onClick={() => {
                                  if (
                                    !nextTask &&
                                    node.tasks.length > 0 &&
                                    node.tasks.every((t) =>
                                      isTaskCompleted(t.id, t.status, (t as any).completed)
                                    )
                                  ) {
                                    setIsAdvancingFromQuiz(true)
                                    router.push("/roadmap")
                                    return
                                  }
                                  void handleCompleteQuizAndOpenCode()
                                }}
                                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-[#059669] px-4 text-xs font-bold text-white shadow-md shadow-[#059669]/20 transition-all hover:bg-[#047857] active:scale-[0.99] dark:bg-emerald-500 dark:text-[#0b0d14] dark:hover:bg-emerald-400"
                              >
                                <span>
                                  {nextTask
                                    ? `Proceed to Coding (${correctQuizQuestionsCount}/${quizQuestions.length})`
                                    : node.tasks.length > 0 &&
                                      node.tasks.every((t) =>
                                        isTaskCompleted(t.id, t.status, (t as any).completed)
                                      )
                                    ? "Back to Roadmap"
                                    : `Complete Module (${correctQuizQuestionsCount}/${quizQuestions.length})`}
                                </span>
                              </ActionButton>
                            </>
                          ) : isQuizFailed ? (
                            <button
                              type="button"
                              disabled={isRegeneratingQuiz}
                              onClick={handleRetryQuiz}
                              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-[#4F46E5] px-5 text-xs font-bold text-white shadow-md shadow-[#4F46E5]/30 transition-all hover:bg-[#4338CA] disabled:opacity-50 active:scale-[0.99]"
                            >
                              <RotateCcw className="size-3.5" />
                              <span>Retry Quiz</span>
                            </button>
                          ) : quizQuestionIndex === quizQuestions.length - 1 || allQuizQuestionsSelected ? (
                            <ActionButton
                              isLoading={isEvaluatingQuiz}
                              disabled={isRegeneratingQuiz}
                              loadingText="Submitting..."
                              onClick={handleRequestSubmitQuiz}
                              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-[#4F46E5] px-5 text-xs font-bold text-white shadow-md shadow-[#4F46E5]/30 transition-all hover:bg-[#4338CA] active:scale-[0.99]"
                            >
                              <span>Submit Quiz</span>
                            </ActionButton>
                          ) : (
                            <button
                              type="button"
                              disabled={!currentQSelectedOption || isEvaluatingQuiz}
                              onClick={handleSaveAndNextQuestion}
                              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-[#4F46E5] px-5 text-xs font-bold text-white shadow-md shadow-[#4F46E5]/30 transition-all hover:bg-[#4338CA] disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.99]"
                            >
                              <span>Submit</span>
                              <ArrowRight className="size-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Cá»™t Pháº£i (lg:col-span-4 lg:sticky lg:top-20) â€” Question Navigator & Companion */}
                    <div className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
                      {/* 1. Question Navigator Card */}
                      <div className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-4 shadow-sm space-y-3.5">
                        <div className="flex items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800/80 pb-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[#111827] dark:text-slate-200">
                            <HelpCircle className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                            <span>Question Navigator</span>
                          </div>
                          {isQuizSubmitted ? (
                            <span className="rounded-full bg-[#E6F4EE] border border-[#A7F3D0] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#059669] dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-400">
                              {correctQuizQuestionsCount}/{quizQuestions.length} Correct
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#EEF2FF] border border-[#C7D2FE] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5] dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-300">
                              {answeredQuizQuestionsCount}/{quizQuestions.length} Answered
                            </span>
                          )}
                        </div>

                        {/* Progress bar */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between font-mono text-[10.5px] text-[#4B5563] dark:text-slate-400">
                            <span>{isQuizSubmitted ? "Accuracy Progress" : "Completion Progress"}</span>
                            <span>
                              {Math.round(
                                ((isQuizSubmitted ? correctQuizQuestionsCount : answeredQuizQuestionsCount) /
                                  Math.max(1, quizQuestions.length)) *
                                  100
                              )}
                              %
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E4E9F2] dark:bg-[#0d0f17] border border-[#D1D8E3] dark:border-slate-800/80 p-0.5">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-300",
                                isQuizSubmitted
                                  ? "bg-gradient-to-r from-[#4F46E5] to-[#059669] dark:from-indigo-500 dark:to-emerald-400"
                                  : "bg-[#4F46E5] dark:bg-indigo-500"
                              )}
                              style={{
                                width: `${
                                  ((isQuizSubmitted ? correctQuizQuestionsCount : answeredQuizQuestionsCount) /
                                    Math.max(1, quizQuestions.length)) *
                                  100
                                }%`,
                              }}
                            />
                          </div>
                        </div>

                        {/* Q1..QN Jump Buttons */}
                        <div
                          className={cn(
                            "grid pt-1",
                            quizQuestions.length >= 10 ? "grid-cols-5 gap-1.5" : "grid-cols-3 gap-2"
                          )}
                        >
                          {quizQuestions.map((_: any, idx: number) => {
                            const qKey = `Q${idx + 1}`
                            const qState = quizQuestionsMap[qKey]
                            const hasSelection = Boolean(qState?.selected)
                            const isCorrect = isQuizSubmitted && Boolean(qState?.isCorrect)
                            const isWrong = isQuizSubmitted && !isCorrect
                            const isActive = quizQuestionIndex === idx
                            const isCompactGrid = quizQuestions.length >= 10
                            const qStatusText = isQuizSubmitted
                              ? isCorrect
                                ? "Correct"
                                : "Wrong"
                              : hasSelection
                              ? "Answered"
                              : "Open"

                            return (
                              <button
                                key={qKey}
                                type="button"
                                title={`${qKey} · ${qStatusText}`}
                                onClick={() => setQuizQuestionIndex(idx)}
                                className={cn(
                                  "relative flex flex-col items-center justify-center transition-all cursor-pointer border shadow-sm",
                                  isCompactGrid ? "rounded-lg py-2 px-1" : "rounded-xl p-2.5",
                                  isActive
                                    ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5] font-bold ring-1 ring-[#4F46E5] dark:border-indigo-500 dark:bg-indigo-500/20 dark:text-white"
                                    : isCorrect
                                    ? "border-[#A7F3D0] bg-[#E6F4EE] text-[#059669] hover:border-[#059669] dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300"
                                    : isWrong
                                    ? "border-rose-300 bg-rose-50 text-rose-600 hover:border-rose-500 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300"
                                    : !isQuizSubmitted && hasSelection
                                    ? "border-[#C7D2FE] bg-[#EEF2FF]/70 text-[#4F46E5] hover:border-[#4F46E5] dark:border-indigo-500/35 dark:bg-indigo-500/10 dark:text-indigo-300"
                                    : "border-[#D1D8E3] bg-[#F1F5F9] text-[#4B5563] hover:border-[#4F46E5] hover:text-[#111827] dark:border-slate-800 dark:bg-[#0d0f17] dark:text-slate-400 dark:hover:text-slate-200"
                                )}
                              >
                                <div
                                  className={cn(
                                    "flex items-center font-mono font-bold",
                                    isCompactGrid ? "gap-0.5 text-[11px]" : "gap-1 text-xs"
                                  )}
                                >
                                  <span>{qKey}</span>
                                  {isCorrect && (
                                    <Check
                                      className={cn(
                                        "text-[#059669] dark:text-emerald-400 stroke-[3]",
                                        isCompactGrid ? "size-2.5" : "size-3"
                                      )}
                                    />
                                  )}
                                  {isWrong && (
                                    <X
                                      className={cn(
                                        "text-rose-500 dark:text-rose-400 stroke-[3]",
                                        isCompactGrid ? "size-2.5" : "size-3"
                                      )}
                                    />
                                  )}
                                </div>
                                {!isCompactGrid && (
                                  <span
                                    className={cn(
                                      "mt-1 font-mono text-[9.5px] uppercase tracking-wider",
                                      isCorrect
                                        ? "text-[#059669] dark:text-emerald-400"
                                        : isWrong
                                        ? "text-rose-600 dark:text-rose-400"
                                        : !isQuizSubmitted && hasSelection
                                        ? "text-[#4F46E5] dark:text-indigo-300"
                                        : "text-[#4B5563] dark:text-slate-400"
                                    )}
                                  >
                                    {qStatusText}
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      {/* 2. Quick Companion Card */}
                      <div className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-4 shadow-sm space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-bold text-[#111827] dark:text-slate-200 flex items-center gap-1.5">
                            <Sparkles className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                            <span>Quick Helper</span>
                          </div>
                          {!isQuizTaskCompleted && (
                            <span
                              title={`Failed quiz attempts: ${quizFailedAttempts}`}
                              className="font-mono text-[10px] font-semibold text-[#6B7280] dark:text-slate-400"
                            >
                              Attempts: {quizFailedAttempts}/{vitality.maxHearts}
                            </span>
                          )}
                        </div>

                        <div className="space-y-2">
                          {/* Review Theory Invariant Button */}
                          {(() => {
                            const theoryTask = node.tasks.find((t) => t.type === "theory")
                            return (
                              <button
                                type="button"
                                onClick={() => theoryTask && handleSelectTask(theoryTask.id)}
                                className="w-full flex items-center justify-between rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#F1F5F9] dark:bg-[#0d0f17] px-3 py-2 text-xs font-medium text-[#111827] dark:text-slate-300 hover:border-[#4F46E5] hover:text-[#4F46E5] dark:hover:border-slate-700 dark:hover:text-white transition-colors cursor-pointer"
                              >
                                <span className="flex items-center gap-2">
                                  <BookOpen className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                                  <span>Review Theory</span>
                                </span>
                                <ArrowRight className="size-3 text-[#94A3B8] dark:text-slate-500" />
                              </button>
                            )
                          })()}

                          {/* Chat with OffByOne AI Button */}
                          <button
                            type="button"
                            onClick={handleOpenTutorChat}
                            title="Open OffByOne AI chat"
                            className="w-full flex items-center justify-between rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-3 py-2 text-xs font-medium text-[#4F46E5] hover:bg-[#E0E7FF] transition-colors cursor-pointer dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
                          >
                            <span className="flex items-center gap-2">
                              <Bot className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                              <span>Chat with OffByOne AI</span>
                            </span>
                            <ArrowRight className="size-3 text-[#4F46E5] dark:text-indigo-400" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          ) : (
            /* ==================== TRáº NG THÃI 3: CODE WORKSPACE (LOCKED-VIEWPORT RESIZABLE IDE) ==================== */
            <section
              ref={ideContainerRef}
              className="flex h-[calc(100vh-3.5rem)] w-full overflow-hidden p-2.5 gap-0 bg-[#EEF1F6] dark:bg-[#0b0d14] relative select-none"
            >
              {codingMode === "code" ? (
                <>
                  <div
                    style={{ width: `${problemWidthPx}px` }}
                    className="h-full shrink-0 flex flex-col rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#111420] overflow-hidden shadow-sm"
                  >
                    {/* OJ-style Left Panel Tab Bar: Description vs Submissions */}
                    <div className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17] px-2">
                      <div className="flex flex-1 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setCodingLeftTab("description")}
                          className={cn(
                            "inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
                            codingLeftTab === "description"
                              ? "border border-[#C7D2FE] bg-[#FFFFFF] text-[#4F46E5] shadow-xs dark:border-indigo-500/45 dark:bg-indigo-500/20 dark:text-white"
                              : "text-[#64748B] hover:text-[#111827] dark:text-slate-400 dark:hover:text-slate-200"
                          )}
                        >
                          <BookOpen className="size-3 shrink-0" />
                          <span>Description</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCodingLeftTab("submissions")
                            void loadNodeSubmissions()
                          }}
                          className={cn(
                            "inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
                            codingLeftTab === "submissions"
                              ? "border border-[#C7D2FE] bg-[#FFFFFF] text-[#4F46E5] shadow-xs dark:border-indigo-500/45 dark:bg-indigo-500/20 dark:text-white"
                              : "text-[#64748B] hover:text-[#111827] dark:text-slate-400 dark:hover:text-slate-200"
                          )}
                        >
                          <History className="size-3 shrink-0" />
                          <span>Submissions</span>
                          {nodeSubmissions.length > 0 && (
                            <span className="rounded-full bg-[#E4E9F2] dark:bg-slate-800 px-1.5 py-0.2 font-mono text-[9.5px] font-bold text-[#4B5563] dark:text-slate-300 tabular-nums">
                              {nodeSubmissions.length}
                            </span>
                          )}
                        </button>
                      </div>
                    </div>

                    {codingLeftTab === "submissions" ? (
                      <SubmissionsHistoryPanel
                        submissions={nodeSubmissions}
                        problems={nodeProblems}
                        isLoading={isLoadingSubmissions}
                        error={submissionsError}
                        selectedProblemFilter={selectedProblemFilter}
                        activeProblemId={activeProblemId}
                        onChangeProblemFilter={setSelectedProblemFilter}
                        onRefresh={() => void loadNodeSubmissions()}
                        onSelectSubmission={(sub) => setReviewingSubmission(sub)}
                        onRedoProblem={(problemId, mode, submittedCode) =>
                          void handleRedoProblem(problemId, mode, submittedCode)
                        }
                        className="h-full min-h-0 flex-1 w-full bg-transparent border-none rounded-none"
                      />
                    ) : (
                      <>
                        {(activeProblemOverride?.isArchived ||
                          isPracticeModeCoding ||
                          practiceError ||
                          (executionStatus === "success" &&
                            Boolean(
                              executionResult &&
                                executionResult.totalCount > 0 &&
                                executionResult.passedCount >= executionResult.totalCount
                            ) &&
                            isTaskCompleted(activeTask.id, activeTask.status))) && (
                          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-3 py-1.5">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              {activeProblemOverride?.isArchived ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-300 truncate max-w-[230px]">
                                  <Archive className="size-2.5 shrink-0" />
                                  <span className="truncate">
                                    Archived: {activeProblemOverride.title}
                                  </span>
                                </span>
                              ) : (isPracticeModeCoding ||
                                  isTaskCompleted(activeTask.id, activeTask.status)) && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-300">
                                  <Sparkles className="size-2.5" />
                                  <span>Practice Mode</span>
                                </span>
                              )}
                              {executionStatus === "success" &&
                                Boolean(
                                  executionResult &&
                                    executionResult.totalCount > 0 &&
                                    executionResult.passedCount >= executionResult.totalCount
                                ) &&
                                (activeProblemOverride?.isArchived ||
                                  isPracticeModeCoding ||
                                  isTaskCompleted(activeTask.id, activeTask.status)) && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/50 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300">
                                    <Check className="size-2.5 stroke-[3]" />
                                    <span>All test cases passed!</span>
                                  </span>
                                )}
                            </div>
                            {activeProblemOverride?.isArchived && (
                              <button
                                type="button"
                                onClick={handleBackToCurrentProblem}
                                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#4F46E5] hover:bg-[#E0E7FF] dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-indigo-200 transition-colors"
                              >
                                <ArrowLeft className="size-2.5" />
                                <span>Current Problem</span>
                              </button>
                            )}
                            {practiceError && (
                              <span className="truncate text-[11px] font-medium text-rose-600 dark:text-rose-300">
                                {practiceError}
                              </span>
                            )}
                          </div>
                        )}
                        <ProblemDescriptionPanel
                          problem={resolvedProblem}
                          taskTitle={effectiveTaskDetail?.title || activeTask.title}
                          className="h-full min-h-0 flex-1 w-full bg-transparent border-none rounded-none"
                        />
                      </>
                    )}
                  </div>

                  <div
                    role="separator"
                    tabIndex={0}
                    aria-label="Resize problem description divider"
                    title="Drag to resize · Double-click to reset"
                    onMouseDown={handleStartResizeCol}
                    onDoubleClick={handleResetProblemWidth}
                    className="w-2 shrink-0 flex items-center justify-center cursor-col-resize group transition-colors select-none z-10"
                  >
                    <div
                      className={cn(
                        "w-0.5 h-full rounded-full transition-colors",
                        isDraggingCol
                          ? "bg-[#4F46E5] dark:bg-indigo-400"
                          : "bg-transparent group-hover:bg-[#4F46E5]/70 dark:group-hover:bg-indigo-400/70"
                      )}
                    />
                  </div>

                  <div
                    ref={rightClusterRef}
                    className={cn(
                      "flex-1 min-w-[380px] h-full flex flex-col overflow-hidden gap-0",
                      isAnyDragging && "pointer-events-none select-none"
                    )}
                  >
                    <div
                      style={{ height: `${editorHeightPercent}%` }}
                      className="w-full shrink-0 flex flex-col rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#111420] overflow-hidden shadow-sm"
                    >
                      <div className="h-10 shrink-0 flex items-center justify-between gap-2 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-3 select-none">
                        <div className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#E4E9F2] dark:bg-[#0d0f17] px-2.5 py-1 text-xs font-medium">
                          <span className="font-mono text-[11px] font-bold text-[#4F46E5] dark:text-indigo-400">
                            {effectiveTaskDetail?.language || "C++"}
                          </span>
                          <span className="truncate font-mono text-[11px] text-[#4B5563] dark:text-slate-400">
                            {effectiveTaskDetail?.fileName || "solution.cpp"}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {!isCodingTaskCompleted && (
                            <span
                              title={`Failed coding attempts: ${codingFailedAttempts}`}
                              className={cn(
                                "hidden sm:inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold",
                                codingFailedAttempts >= 3
                                  ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                                  : "border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] text-[#6B7280] dark:text-slate-400"
                              )}
                            >
                              Attempts: {codingFailedAttempts}/{vitality.maxHearts}
                            </span>
                          )}
                          <ActionButton
                            isLoading={isRegeneratingCoding}
                            disabled={!isCodingTaskCompleted || executionStatus === "running" || isTracing}
                            loadingText="Generating new problem..."
                            icon={<Sparkles className="size-3 text-violet-500 dark:text-violet-400" />}
                            spinnerClassName="size-3"
                            onClick={() => void handleGenerateNewCoding()}
                            title={
                              !isCodingTaskCompleted
                                ? "Pass the current problem first to unlock a new one"
                                : "Generate a fresh coding challenge for this module"
                            }
                            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-violet-300/80 bg-violet-50 px-2.5 text-[11px] font-bold text-violet-700 hover:bg-violet-100 disabled:opacity-50 disabled:cursor-not-allowed dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200 dark:hover:bg-violet-500/25 transition-colors"
                          >
                            <span>New Problem</span>
                          </ActionButton>

                          <ActionButton
                            isLoading={isTracing}
                            disabled={isRegeneratingCoding}
                            loadingText="Tracing..."
                            icon={<Sparkles className="size-3" />}
                            spinnerClassName="size-3"
                            onClick={handleStartVisualize}
                            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 text-[11px] font-bold text-[#4F46E5] hover:bg-[#E0E7FF] disabled:opacity-60 disabled:cursor-not-allowed dark:border-indigo-500/45 dark:bg-indigo-500/18 dark:text-indigo-200 dark:hover:bg-indigo-500/28 transition-colors"
                          >
                            <span>Visualize</span>
                          </ActionButton>

                          <ActionButton
                            isLoading={executionStatus === "running" && activeAction === "run"}
                            disabled={executionStatus === "running" || isRegeneratingCoding}
                            loadingText="Running..."
                            icon={<Play className="size-3 text-[#4F46E5] dark:text-indigo-400 fill-[#4F46E5]/20 dark:fill-indigo-400/20" />}
                            spinnerClassName="size-3"
                            onClick={handleRunCode}
                            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] px-2.5 text-[11px] font-semibold text-[#111827] dark:text-slate-200 transition-colors hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <span>Run</span>
                          </ActionButton>

                          <ActionButton
                            isLoading={executionStatus === "running" && activeAction === "submit"}
                            disabled={executionStatus === "running" || isRegeneratingCoding}
                            loadingText="Judging..."
                            icon={<Send className="size-3" />}
                            spinnerClassName="size-3"
                            onClick={handleSubmitCode}
                            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-3 text-[11px] font-bold text-white shadow-sm transition-all disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.99]"
                          >
                            <span>Submit</span>
                          </ActionButton>
                        </div>
                      </div>

                      {codeRunOutcome === "warning" && realEditorError && (
                        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-1.5 text-[11px]">
                          <div className="flex min-w-0 items-center gap-2 text-rose-700 dark:text-rose-300">
                            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                              {realEditorError.line
                                ? `Line ${realEditorError.line}`
                                : executionResult?.verdict || executionResult?.errorType || "Error"}
                            </span>
                            <span className="truncate font-mono text-[10.5px] text-[#111827] dark:text-slate-200">
                              {realEditorError.message}
                            </span>
                          </div>

                          {realEditorError.line && (
                            <button
                              type="button"
                              onClick={() => handleFocusFaultyLine(realEditorError.line!)}
                              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-rose-300 bg-white dark:border-rose-500/40 dark:bg-[#121520] px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-600 dark:text-rose-300 transition-colors hover:border-rose-500 hover:text-rose-700 dark:hover:text-white"
                            >
                              <Target className="size-3 text-rose-500 dark:text-rose-400" />
                              <span>Line {realEditorError.line}</span>
                            </button>
                          )}
                        </div>
                      )}

                      <div className="relative flex-1 min-h-0 bg-[#F8FAFC] dark:bg-[#0b0d14]">
                        <Editor
                          height="100%"
                          defaultLanguage="cpp"
                          theme={monacoTheme}
                          value={code}
                          onChange={handleCodeChange}
                          beforeMount={handleEditorBeforeMount}
                          onMount={handleEditorDidMount}
                          options={{
                            minimap: { enabled: false },
                            glyphMargin: false,
                            fontSize: 12.5,
                            lineHeight: 19,
                            fontFamily:
                              "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                            scrollBeyondLastLine: false,
                            renderLineHighlight: "all",
                            padding: { top: 10, bottom: 10 },
                            overviewRulerLanes: 0,
                            hideCursorInOverviewRuler: true,
                            overviewRulerBorder: false,
                            automaticLayout: true,
                            scrollbar: {
                              verticalScrollbarSize: 8,
                              horizontalScrollbarSize: 8,
                            },
                          }}
                        />
                      </div>

                      <div className="h-6 shrink-0 flex items-center justify-end gap-4 border-t border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-4 font-mono text-[10px] text-[#4B5563] dark:text-slate-400 select-none">
                        <span>
                          Ln {cursorPos.line}, Col {cursorPos.col}
                        </span>
                        <span>{effectiveTaskDetail?.language || "C++"}</span>
                        <span>UTF-8</span>
                        <span className="inline-flex items-center gap-1.5 text-[#059669] dark:text-emerald-400">
                          <span className="size-1.5 rounded-full bg-[#059669] dark:bg-emerald-400" />
                          {isCodeSavedBadge ? "Draft Saved" : "Ready"}
                        </span>
                      </div>
                    </div>

                    <div
                      role="separator"
                      tabIndex={0}
                      aria-label="Resize row divider"
                      onMouseDown={handleStartResizeRow}
                      className="h-2.5 shrink-0 flex items-center justify-center cursor-row-resize group transition-colors select-none z-10"
                    >
                      <div className="h-1 w-12 rounded-full bg-[#D1D8E3] group-hover:bg-[#4F46E5] dark:bg-slate-800 dark:group-hover:bg-indigo-500/80 group-hover:h-1.5 transition-all" />
                    </div>

                    <div
                      style={{ height: `calc(${100 - editorHeightPercent}% - 0.625rem)` }}
                      className="w-full flex-1 min-h-0 flex flex-col rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#111420] overflow-hidden shadow-sm"
                    >
                      <CodeAnalysisPanel
                        status={executionStatus}
                        activeAction={activeAction}
                        executionResult={executionResult}
                        sampleTestCases={resolvedProblem?.examples}
                        isOutdated={isOutdated}
                        onRunCode={handleRunCode}
                        onFocusFaultyLine={handleFocusFaultyLine}
                        stderrError={traceError}
                        className="h-full w-full flex flex-col overflow-hidden bg-transparent border-none rounded-none p-3"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div
                    style={{ width: `${vizCol1Percent}%` }}
                    className="h-full shrink-0 flex flex-col rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#111420] overflow-hidden shadow-sm"
                  >
                    <div className="h-10 shrink-0 flex items-center justify-between gap-2 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-2.5 select-none">
                      <button
                        type="button"
                        onClick={handleBackToCode}
                        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] px-2 text-[11px] font-semibold text-[#111827] dark:text-slate-200 hover:border-[#4F46E5] hover:text-[#4F46E5] transition-colors"
                      >
                        <ArrowLeft className="size-3" />
                        <span>Back to Code</span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <ActionButton
                          isLoading={executionStatus === "running" && activeAction === "run"}
                          disabled={executionStatus === "running"}
                          loadingText="Running..."
                          icon={<Play className="size-3 text-[#4F46E5] dark:text-indigo-400 fill-[#4F46E5]/20 dark:fill-indigo-400/20" />}
                          spinnerClassName="size-3"
                          onClick={handleRunCode}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[#D1D8E3] dark:border-slate-700 bg-[#FFFFFF] dark:bg-[#141824] px-2 text-[11px] font-semibold text-[#111827] dark:text-slate-200 hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:opacity-60 transition-colors"
                        >
                          <span>Run</span>
                        </ActionButton>

                        <ActionButton
                          isLoading={executionStatus === "running" && activeAction === "submit"}
                          disabled={executionStatus === "running"}
                          loadingText="Judging..."
                          icon={<Send className="size-3" />}
                          spinnerClassName="size-3"
                          onClick={handleSubmitCode}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] px-2.5 text-[11px] font-bold text-white shadow-sm disabled:opacity-60 transition-colors"
                        >
                          <span>Submit</span>
                        </ActionButton>
                      </div>
                    </div>

                    {isTraceStale && (
                      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-400/45 bg-amber-50 dark:bg-amber-500/12 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                        <span className="truncate font-medium">
                          Code changed — trace out of sync
                        </span>
                        <ActionButton
                          isLoading={isTracing}
                          loadingText="Tracing..."
                          icon={<RotateCcw className="size-2.5" />}
                          spinnerClassName="size-2.5"
                          onClick={handleStartVisualize}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-amber-400/60 bg-white dark:bg-[#141824] px-2 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors"
                        >
                          <span>Re-visualize</span>
                        </ActionButton>
                      </div>
                    )}

                    <div className="relative flex-1 min-h-0 bg-[#F8FAFC] dark:bg-[#0b0d14]">
                      <Editor
                        height="100%"
                        defaultLanguage="cpp"
                        theme={monacoTheme}
                        value={code}
                        onChange={handleCodeChange}
                        beforeMount={handleEditorBeforeMount}
                        onMount={handleEditorDidMount}
                        options={{
                          minimap: { enabled: false },
                          glyphMargin: !isTraceStale,
                          fontSize: 12.5,
                          lineHeight: 19,
                          fontFamily:
                            "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                          scrollBeyondLastLine: false,
                          renderLineHighlight: isTraceStale ? "all" : "none",
                          padding: { top: 10, bottom: 10 },
                          overviewRulerLanes: 0,
                          hideCursorInOverviewRuler: true,
                          overviewRulerBorder: false,
                          automaticLayout: true,
                          scrollbar: {
                            verticalScrollbarSize: 8,
                            horizontalScrollbarSize: 8,
                          },
                        }}
                      />
                    </div>

                    <div className="h-6 shrink-0 flex items-center justify-between gap-2 border-t border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-3 font-mono text-[10px] text-[#4B5563] dark:text-slate-400 select-none">
                      <span className="truncate">
                        {taskDetail?.fileName || "solution.cpp"}
                      </span>
                      {!isTraceStale && (
                        <div className="flex shrink-0 items-center gap-2.5 text-[10px]">
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400/90">
                            <span className="text-[11px] leading-none">▸</span>
                            <span>Just executed</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <span className="text-[9px] leading-none">▶</span>
                            <span>Next to execute</span>
                          </span>
                        </div>
                      )}
                      <span className="shrink-0">
                        Ln {cursorPos.line}, Col {cursorPos.col}
                      </span>
                    </div>
                  </div>

                  <div
                    role="separator"
                    tabIndex={0}
                    aria-label="Resize code and grid divider"
                    onMouseDown={handleStartResizeCol}
                    className="w-2.5 shrink-0 flex items-center justify-center cursor-col-resize group transition-colors select-none z-10"
                  >
                    <div className="w-1 h-8 rounded-full bg-[#D1D8E3] group-hover:bg-[#4F46E5] dark:bg-slate-800 dark:group-hover:bg-indigo-500/80 group-hover:w-1.5 transition-all" />
                  </div>

                  <div
                    ref={middleClusterRef}
                    style={{ width: `${vizCol2Percent}%` }}
                    className="h-full shrink-0 flex flex-col overflow-hidden gap-0"
                  >
                    <div
                      style={{ height: `${vizCanvasHeightPercent}%` }}
                      className="w-full shrink-0 flex flex-col rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 overflow-hidden shadow-sm"
                    >
                      <GridVisualizerCanvas
                        stack={currentTraceStep?.stack || []}
                        globals={currentTraceStep?.globals || {}}
                        heap={currentTraceStep?.heap || []}
                        prevStep={prevTraceStep}
                        selectedObjectId={selectedHeapObjectId}
                        onSelectObject={handleSelectHeapObject}
                      />
                    </div>

                    <div
                      role="separator"
                      tabIndex={0}
                      aria-label="Resize grid and playback divider"
                      onMouseDown={handleStartResizeMidRow}
                      className="h-2.5 shrink-0 flex items-center justify-center cursor-row-resize group transition-colors select-none z-10"
                    >
                      <div className="h-1 w-12 rounded-full bg-[#D1D8E3] group-hover:bg-[#4F46E5] dark:bg-slate-800 dark:group-hover:bg-indigo-500/80 group-hover:h-1.5 transition-all" />
                    </div>

                    <div className="w-full flex-1 min-h-0 flex flex-col rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 overflow-hidden shadow-sm">
                      <PlaybackConsolePanel
                        isVisualizing={isVisualizing}
                        stepIndex={vizStepIndex}
                        totalSteps={activeTrace?.totalSteps || 0}
                        currentStep={currentTraceStep}
                        isPlaying={isPlaying}
                        playbackSpeed={playbackSpeed}
                        onStepChange={(nextIdx) => {
                          setIsPlaying(false)
                          setVizStepIndex(nextIdx)
                        }}
                        onTogglePlay={() => setIsPlaying((prev) => !prev)}
                        onResetPlayback={() => {
                          setIsPlaying(false)
                          setVizStepIndex(0)
                          setSelectedHeapObjectId(null)
                        }}
                        onSpeedChange={setPlaybackSpeed}
                        executionStatus={executionStatus}
                        activeAction={activeAction}
                        executionResult={executionResult}
                        sampleTestCases={resolvedProblem?.examples}
                        isOutdated={isOutdated}
                        onRunCode={handleRunCode}
                        onFocusFaultyLine={handleFocusFaultyLine}
                        runtimeError={runtimeError}
                      />
                    </div>
                  </div>

                  <div
                    role="separator"
                    tabIndex={0}
                    aria-label="Resize grid and inspector divider"
                    onMouseDown={handleStartResizeCol2}
                    className="w-2.5 shrink-0 flex items-center justify-center cursor-col-resize group transition-colors select-none z-10"
                  >
                    <div className="w-1 h-8 rounded-full bg-[#D1D8E3] group-hover:bg-[#4F46E5] dark:bg-slate-800 dark:group-hover:bg-indigo-500/80 group-hover:w-1.5 transition-all" />
                  </div>

                  <div className="flex-1 min-w-0 h-full flex flex-col rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#111420] overflow-hidden shadow-sm">
                    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17] px-2">
                      {(
                        [
                          { id: "inspector", label: "Inspector", icon: Layers },
                          { id: "problem", label: "Problem", icon: BookOpen },
                          { id: "zero", label: "OffByOne AI", icon: Bot },
                        ] as const
                      ).map((tab) => {
                        const Icon = tab.icon
                        const isActive = vizRightTab === tab.id
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setVizRightTab(tab.id)}
                            className={cn(
                              "inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors",
                              isActive
                                ? "border border-[#C7D2FE] bg-[#FFFFFF] text-[#4F46E5] shadow-xs dark:border-indigo-500/45 dark:bg-indigo-500/20 dark:text-white"
                                : "text-[#64748B] hover:text-[#111827] dark:text-slate-400 dark:hover:text-slate-200"
                            )}
                          >
                            <Icon className="size-3 shrink-0" />
                            <span className="truncate">{tab.label}</span>
                          </button>
                        )
                      })}
                    </div>

                    <div className="flex-1 min-h-0 overflow-hidden">
                      {vizRightTab === "inspector" ? (
                        <TraceInspectorPanel
                          step={currentTraceStep}
                          prevStep={prevTraceStep}
                          selectedObjectId={selectedHeapObjectId}
                          onSelectObject={handleSelectHeapObject}
                          className="h-full w-full"
                        />
                      ) : vizRightTab === "problem" ? (
                        <ProblemDescriptionPanel
                          problem={resolvedProblem}
                          taskTitle={effectiveTaskDetail?.title || activeTask.title}
                          className="h-full w-full bg-transparent border-none rounded-none"
                        />
                      ) : (
                        <SocraticTutorPanel
                          nodeId={node.id}
                          nodeLabel={node.label}
                          nodeComplexity={node.complexity || "O(N)"}
                          taskId={activeTask.id}
                          activeMode={activeMode}
                          taskDetail={effectiveTaskDetail}
                          selectedOption={currentQSelectedOption}
                          selectedQuizOptionObj={selectedQuizOptionObj}
                          codeRunOutcome={codeRunOutcome}
                          onFocusFaultyLine={handleFocusFaultyLine}
                          userCode={code}
                          stderr={zeroLiveStderr}
                          testResults={zeroLiveTestResults}
                          codingContext={zeroCodingContext}
                          quizQuestion={zeroSafeQuizQuestion}
                          theoryContext={zeroTheoryContext}
                          codingHintsRemaining={vitality.codingHintsRemaining}
                          maxCodingHints={vitality.maxCodingHints}
                          onConsumeCodingHint={vitality.consumeCodingHint}
                          quizHintsRemaining={vitality.quizHintsRemaining}
                          maxQuizHints={vitality.maxQuizHints}
                          onConsumeQuizHint={vitality.consumeQuizHint}
                          onSyncChallengeHints={vitality.syncChallengeHintsUsed}
                          traceContext={
                            currentTraceStep && activeTrace
                              ? {
                                  stepIndex: currentTraceStep.stepIndex,
                                  totalSteps: activeTrace.totalSteps,
                                  line: currentTraceStep.line,
                                  funcName: currentTraceStep.funcName,
                                  event: currentTraceStep.event,
                                }
                              : null
                          }
                          className="h-full w-full"
                        />
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>
          )}
        </div>

        {activeMode === "coding" && codingMode === "code" && activeTool === "tutor" && isXlViewport && (
          <div
            role="separator"
            tabIndex={0}
            aria-label="Resize OffByOne AI sidebar divider"
            title="Drag to resize · Double-click to reset"
            onMouseDown={handleStartResizeZeroCol}
            onDoubleClick={handleResetZeroWidth}
            className="w-2 shrink-0 flex items-center justify-center cursor-col-resize group bg-[#EEF1F6] dark:bg-[#0b0d14] transition-colors select-none z-30"
          >
            <div
              className={cn(
                "w-0.5 h-full rounded-full transition-colors",
                isDraggingZeroCol
                  ? "bg-[#4F46E5] dark:bg-indigo-400"
                  : "bg-transparent group-hover:bg-[#4F46E5]/70 dark:group-hover:bg-indigo-400/70"
              )}
            />
          </div>
        )}

        {!(activeMode === "coding" && codingMode === "visualize") && (
          <>
            {activeTool === "tutor" && activeMode === "coding" && !isXlViewport && (
              <div
                aria-hidden="true"
                onClick={() => setActiveTool(null)}
                className="fixed inset-0 top-14 z-30 bg-black/40 backdrop-blur-[1px]"
              />
            )}
            <aside
              aria-label="OffByOne AI Socratic Companion"
              aria-hidden={activeTool !== "tutor"}
              style={
                activeMode === "coding" && isXlViewport
                  ? { width: `${zeroWidthPx}px` }
                  : undefined
              }
              className={cn(
                "shrink-0 border-l border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d101a] flex flex-col transition-shadow duration-200",
                activeTool !== "tutor" && "hidden",
                activeMode === "coding" && !isXlViewport
                  ? "fixed right-0 top-14 bottom-0 z-40 w-[360px] max-w-[90vw] shadow-2xl animate-in slide-in-from-right-4 fade-in"
                  : activeMode === "coding"
                  ? "h-full z-30"
                  : "w-[380px] h-full z-30 animate-in slide-in-from-right-4 fade-in"
              )}
            >
              <SocraticTutorPanel
                nodeId={node.id}
                nodeLabel={node.label}
                nodeComplexity={node.complexity || "O(N)"}
                taskId={activeTask.id}
                activeMode={activeMode}
                taskDetail={effectiveTaskDetail}
                selectedOption={currentQSelectedOption}
                selectedQuizOptionObj={selectedQuizOptionObj}
                codeRunOutcome={codeRunOutcome}
                onFocusFaultyLine={handleFocusFaultyLine}
                userCode={code}
                stderr={zeroLiveStderr}
                testResults={zeroLiveTestResults}
                codingContext={zeroCodingContext}
                quizQuestion={zeroSafeQuizQuestion}
                quizContext={zeroQuizContext}
                theoryContext={zeroTheoryContext}
                focusInputNonce={chatFocusNonce}
                codingHintsRemaining={vitality.codingHintsRemaining}
                maxCodingHints={vitality.maxCodingHints}
                onConsumeCodingHint={vitality.consumeCodingHint}
                quizHintsRemaining={vitality.quizHintsRemaining}
                maxQuizHints={vitality.maxQuizHints}
                onConsumeQuizHint={vitality.consumeQuizHint}
                onSyncChallengeHints={vitality.syncChallengeHintsUsed}
                onClose={() => setActiveTool(null)}
              />
            </aside>
          </>
        )}
      </main>

      {/* Stuck Support Banner (3+ consecutive failures) */}
      {isStuck && (activeMode === "quiz" || activeMode === "coding") && (
        <div className="fixed bottom-4 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-amber-500/35 bg-[#111524]/95 px-4 py-2.5 text-xs text-slate-200 shadow-2xl backdrop-blur-md">
          <Lightbulb className="size-4 shrink-0 text-amber-400" />
          <span className="max-w-xs sm:max-w-md">
            Having trouble here? Try reviewing{" "}
            <strong className="text-slate-100">Theory</strong> or ask{" "}
            <strong className="text-indigo-300">OffByOne AI</strong> for a hint.
          </span>
          {node.tasks[0] && (
            <button
              type="button"
              onClick={() => handleSelectTask(node.tasks[0].id)}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
            >
              Review Theory
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTool("tutor")
              setHasNewHintAlert(false)
            }}
            className="cursor-pointer rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
          >
            AI Hint
          </button>
          <button
            type="button"
            onClick={() =>
              setDismissedStuckTasks((prev) => ({ ...prev, [activeTask.id]: true }))
            }
            aria-label="Dismiss suggestion"
            className="cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {isAnyDragging && (
        <div
          className="fixed inset-0 z-50 pointer-events-auto select-none"
          style={{
            cursor: isDraggingRow || isDraggingMidRow ? "row-resize" : "col-resize",
          }}
        />
      )}

      <SubmissionReviewModal
        submission={reviewingSubmission}
        monacoTheme={monacoTheme}
        onClose={() => setReviewingSubmission(null)}
        onLoadCodeIntoEditor={(sub) => {
          if (sub.problemId) {
            void handleRedoProblem(sub.problemId, "code", sub.code)
          }
        }}
        onRedoProblemFresh={(sub) => {
          if (sub.problemId) {
            void handleRedoProblem(sub.problemId, "fresh")
          }
        }}
      />
    </div>
  )
}

export function WorkspaceView(props: WorkspaceViewProps) {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-svh items-center justify-center bg-surface-secondary font-mono text-xs text-cyan">
          Loading workspace...
        </div>
      }
    >
      <WorkspaceViewInner {...props} />
    </React.Suspense>
  )
}
