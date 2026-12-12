"use client"

import * as React from "react"
import { ArrowDown, ArrowRight, ArrowUp, Bot, Sparkles, X } from "lucide-react"
import { useAuth } from "@/hooks"
import { updateOnboardingStatus } from "@/services/authService"

export const ONBOARDING_STORAGE_KEY_PREFIX = "offbyone_onboarding_v1"
const ONBOARDING_RESET_EVENT = "offbyone:onboarding-reset"

export type OnboardingStatus = "pending" | "in_progress" | "workspace_tip" | "done"

type RoadmapTourStep =
  | "welcome"
  | "create_group"
  | "upload_pdf"
  | "generate_roadmap"
  | "select_first_node"
  | "go_to_workspace"

type TourMode = "onboarding" | "overview"

interface OverviewStepConfig {
  target: string
  pointerLabel: string
  message: string
}

const OVERVIEW_STEPS: OverviewStepConfig[] = [
  {
    target: "group-create",
    pointerLabel: "Course Groups",
    message: "Manage or switch between your Course Groups here anytime.",
  },
  {
    target: "sources-btn",
    pointerLabel: "Sources",
    message: "Open Sources to inspect uploaded PDFs or add more lecture slides to this course.",
  },
  {
    target: "first-node",
    pointerLabel: "Skill Tree",
    message:
      "Click any unlocked node on your Skill Tree to preview its lessons and mastery progress.",
  },
  {
    target: "go-to-node-btn",
    pointerLabel: "Workspace",
    message:
      "Click here to enter the Workspace — study theory, take quizzes, practice, and chat with the Socratic AI Tutor.",
  },
  {
    target: "user-menu-btn",
    pointerLabel: "Send Feedback",
    message:
      "Run into any bugs or have ideas to improve OffByOne? Click your profile icon above and select 'Send Feedback' anytime!",
  },
]

const STEP_NUMBERS: Record<RoadmapTourStep, number> = {
  welcome: 1,
  create_group: 2,
  upload_pdf: 3,
  generate_roadmap: 4,
  select_first_node: 5,
  go_to_workspace: 6,
}

function getOnboardingStorageKey(userId: string): string {
  return `${ONBOARDING_STORAGE_KEY_PREFIX}_${userId}`
}

export function getOnboardingStatus(userId?: string | null): OnboardingStatus {
  if (typeof window === "undefined" || !userId) return "done"
  try {
    const raw = window.localStorage.getItem(getOnboardingStorageKey(userId))
    if (raw === "in_progress" || raw === "workspace_tip" || raw === "done") {
      return raw
    }
    return "pending"
  } catch {
    return "done"
  }
}

export function setOnboardingStatus(
  userId: string | null | undefined,
  status: OnboardingStatus
): void {
  if (typeof window === "undefined" || !userId) return
  try {
    window.localStorage.setItem(getOnboardingStorageKey(userId), status)
  } catch {
    // ignore storage errors
  }
}

export function resetOnboardingTour(userId?: string | null): void {
  if (userId) {
    setOnboardingStatus(userId, "pending")
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ONBOARDING_RESET_EVENT))
  }
}

export function markRoadmapTourCompleteForWorkspace(userId?: string | null): void {
  if (!userId) return
  const current = getOnboardingStatus(userId)
  if (current === "in_progress" || current === "pending") {
    setOnboardingStatus(userId, "workspace_tip")
  }
  updateOnboardingStatus({ roadmapCompleted: true }).catch(() => {})
}

function useTypewriter(text: string, speedMs: number = 14): string {
  const [displayed, setDisplayed] = React.useState("")

  React.useEffect(() => {
    setDisplayed("")
    if (!text) return
    let idx = 0
    const timer = window.setInterval(() => {
      idx += 1
      setDisplayed(text.slice(0, idx))
      if (idx >= text.length) {
        window.clearInterval(timer)
      }
    }, speedMs)
    return () => window.clearInterval(timer)
  }, [text, speedMs])

  return displayed
}

interface SpotlightRect {
  top: number
  left: number
  width: number
  height: number
}

function TargetSpotlight({
  selector,
  label,
  align = "center",
}: {
  selector: string | null
  label?: string
  align?: "center" | "right"
}) {
  const [rect, setRect] = React.useState<SpotlightRect | null>(null)

  React.useEffect(() => {
    if (!selector) {
      setRect(null)
      return
    }

    const measure = () => {
      const el = document.querySelector(`[data-tour="${selector}"]`) as HTMLElement | null
      if (!el) {
        setRect(null)
        return
      }
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) {
        setRect(null)
        return
      }
      setRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      })
    }

    measure()
    const interval = window.setInterval(measure, 180)
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    }
  }, [selector])

  if (!rect) return null

  const pad = 5
  const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 800
  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1280
  const showPointerAbove = rect.top + rect.height + 48 > viewportHeight
  const useRightAlign = align === "right" || viewportWidth - (rect.left + rect.width) < 120

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed z-[65] rounded-xl ring-2 ring-indigo-400 shadow-[0_0_24px_rgba(99,102,241,0.65)] animate-pulse transition-all duration-150"
        style={{
          top: rect.top - pad,
          left: rect.left - pad,
          width: rect.width + pad * 2,
          height: rect.height + pad * 2,
        }}
      />
      {label && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed z-[65] flex items-center gap-1 rounded-full border border-indigo-400/70 bg-indigo-600 px-2.5 py-1 font-mono text-[10.5px] font-bold text-white shadow-lg shadow-indigo-950/60 whitespace-nowrap ${
            useRightAlign ? "" : "-translate-x-1/2"
          }`}
          style={{
            ...(useRightAlign
              ? { right: Math.max(12, viewportWidth - (rect.left + rect.width)) }
              : { left: rect.left + rect.width / 2 }),
            top: showPointerAbove ? Math.max(8, rect.top - 36) : rect.top + rect.height + 10,
          }}
        >
          {showPointerAbove ? (
            <ArrowDown className="size-3 animate-bounce" />
          ) : (
            <ArrowUp className="size-3 animate-bounce" />
          )}
          <span>{label}</span>
        </div>
      )}
    </>
  )
}

export interface RoadmapOnboardingTourProps {
  groupsCount: number
  hasActiveGroup: boolean
  activeGroupFilesCount: number
  isUploadingOrChunking: boolean
  uploadError: string | null
  hasReadyFiles: boolean
  isGenerating: boolean
  isGeneratedReady: boolean
  selectedNodeId: string | null
  nodesCount: number
}

export function RoadmapOnboardingTour({
  groupsCount,
  hasActiveGroup,
  activeGroupFilesCount,
  isUploadingOrChunking,
  uploadError,
  hasReadyFiles,
  isGenerating,
  isGeneratedReady,
  selectedNodeId,
  nodesCount,
}: RoadmapOnboardingTourProps) {
  const { currentUser, updateOnboarding } = useAuth()
  const userId = currentUser?.id ? String(currentUser.id) : null
  const dbRoadmapCompleted = Boolean(currentUser?.roadmapOnboardingCompleted)
  const [isOpen, setIsOpen] = React.useState(false)
  const [mode, setMode] = React.useState<TourMode>("onboarding")
  const [step, setStep] = React.useState<RoadmapTourStep>("welcome")
  const [overviewIdx, setOverviewIdx] = React.useState(0)
  const [isCreateFormVisible, setIsCreateFormVisible] = React.useState(false)
  const isManualReplayRef = React.useRef(false)
  const baselineGroupsCountRef = React.useRef<number>(groupsCount)
  const baselineSelectedNodeRef = React.useRef<string | null>(selectedNodeId)
  const nodesCountRef = React.useRef<number>(nodesCount)
  nodesCountRef.current = nodesCount

  React.useEffect(() => {
    if (!userId) return
    if (isManualReplayRef.current) return

    if (dbRoadmapCompleted) {
      const localStatus = getOnboardingStatus(userId)
      if (localStatus === "pending" || localStatus === "in_progress") {
        setOnboardingStatus(
          userId,
          currentUser?.workspaceOnboardingCompleted ? "done" : "workspace_tip"
        )
      }
      setIsOpen(false)
      return
    }

    const status = getOnboardingStatus(userId)
    if (status === "pending" || status === "in_progress") {
      setIsOpen(true)
      setMode("onboarding")
      setStep("welcome")
    } else {
      setIsOpen(false)
    }
  }, [userId, dbRoadmapCompleted, currentUser?.workspaceOnboardingCompleted])

  React.useEffect(() => {
    const handleReset = () => {
      isManualReplayRef.current = true
      setIsOpen(true)
      if (nodesCountRef.current > 0) {
        setMode("overview")
        setOverviewIdx(0)
      } else {
        setMode("onboarding")
        setStep("welcome")
      }
    }
    window.addEventListener(ONBOARDING_RESET_EVENT, handleReset)
    return () => window.removeEventListener(ONBOARDING_RESET_EVENT, handleReset)
  }, [])

  React.useEffect(() => {
    if (!isOpen || mode !== "onboarding" || step !== "create_group") {
      setIsCreateFormVisible(false)
      return
    }
    const checkForm = () => {
      const el = document.querySelector('[data-tour="group-create-form"]') as HTMLElement | null
      if (!el) {
        setIsCreateFormVisible(false)
        return
      }
      const r = el.getBoundingClientRect()
      setIsCreateFormVisible(r.width > 0 && r.height > 0)
    }
    checkForm()
    const observer = new MutationObserver(checkForm)
    observer.observe(document.body, { childList: true, subtree: true })
    const interval = window.setInterval(checkForm, 180)
    return () => {
      observer.disconnect()
      window.clearInterval(interval)
    }
  }, [isOpen, mode, step])

  React.useEffect(() => {
    if (!isOpen || mode !== "onboarding") return

    if (step === "create_group" && groupsCount > baselineGroupsCountRef.current) {
      setStep("upload_pdf")
      return
    }

    if (
      step === "upload_pdf" &&
      activeGroupFilesCount > 0 &&
      (hasReadyFiles || isGenerating) &&
      !isUploadingOrChunking
    ) {
      setStep("generate_roadmap")
      return
    }

    if (step === "generate_roadmap" && isGeneratedReady && nodesCount > 0 && !isGenerating) {
      baselineSelectedNodeRef.current = selectedNodeId
      setStep("select_first_node")
      return
    }

    if (
      step === "select_first_node" &&
      selectedNodeId &&
      selectedNodeId !== baselineSelectedNodeRef.current
    ) {
      setStep("go_to_workspace")
    }
  }, [
    isOpen,
    mode,
    step,
    groupsCount,
    activeGroupFilesCount,
    hasReadyFiles,
    isUploadingOrChunking,
    isGenerating,
    isGeneratedReady,
    nodesCount,
    selectedNodeId,
  ])

  const handleSkip = () => {
    isManualReplayRef.current = false
    setOnboardingStatus(userId, "done")
    setIsOpen(false)
    void updateOnboarding?.({ roadmapCompleted: true, workspaceCompleted: true })
  }

  const handleWelcomeNext = () => {
    setOnboardingStatus(userId, "in_progress")
    baselineGroupsCountRef.current = groupsCount
    if (groupsCount > 0) {
      setStep("upload_pdf")
    } else {
      setStep("create_group")
    }
  }

  const handleOverviewNext = () => {
    if (overviewIdx < OVERVIEW_STEPS.length - 1) {
      setOverviewIdx((prev) => prev + 1)
    } else {
      isManualReplayRef.current = false
      setOnboardingStatus(userId, "done")
      setIsOpen(false)
      void updateOnboarding?.({ roadmapCompleted: true })
    }
  }

  const handleUseCurrentGroup = () => {
    setOnboardingStatus(userId, "in_progress")
    setStep("upload_pdf")
  }

  let message = ""
  let targetSelector: string | null = null
  let pointerLabel: string | undefined

  if (mode === "overview") {
    const currentOverview = OVERVIEW_STEPS[overviewIdx] || OVERVIEW_STEPS[0]
    targetSelector = currentOverview.target
    pointerLabel = currentOverview.pointerLabel
    message = currentOverview.message
  } else {
    switch (step) {
      case "welcome":
        message =
          "Hey! Welcome to OffByOne AI. Let's turn your course PDFs into an interactive Skill Tree in 4 quick steps."
        break
      case "create_group":
        if (isCreateFormVisible) {
          targetSelector = "group-create-form"
          pointerLabel = "Type a course name & click Add"
          message =
            "Now type a name for your first course (e.g., DSA, CS102 - OOP) and click 'Add'!"
        } else {
          targetSelector = "group-create"
          pointerLabel = groupsCount === 0 ? "Click + New Course" : "Create Course"
          message =
            groupsCount === 0
              ? "First, click '+ New Course' above to create a Course Group for your subject."
              : "First, click '+' above to create a Course Group for your subject."
        }
        break
      case "upload_pdf":
        if (isUploadingOrChunking) {
          message = "Scanning and validating your PDF... hang tight!"
        } else if (uploadError) {
          targetSelector = "pdf-upload"
          pointerLabel = "Try another PDF"
          message =
            "Oops, that file wasn't accepted. Try uploading an academic lecture slide or syllabus PDF."
        } else {
          targetSelector = "pdf-upload"
          pointerLabel = "Upload PDF"
          message =
            "Awesome! Now upload a lecture slide or syllabus PDF here so I can extract the core concepts."
        }
        break
      case "generate_roadmap":
        if (isGenerating) {
          message = "Generating your Skill Tree & starter lessons... this takes a moment."
        } else {
          targetSelector = "generate-btn"
          pointerLabel = "Generate"
          message = "File ready! Click Generate to build your interactive Skill Tree."
        }
        break
      case "select_first_node":
        targetSelector = "first-node"
        pointerLabel = "Click Node 01"
        message = "Your Skill Tree is ready! Click on Node 01 on the map to inspect your first lesson."
        break
      case "go_to_workspace":
        targetSelector = "go-to-node-btn"
        pointerLabel = "Enter Workspace"
        message = "Great! Now click here to enter the learning workspace and start earning XP."
        break
    }
  }

  const typedMessage = useTypewriter(isOpen ? message : "", 14)

  if (!isOpen) return null

  const stepNum = mode === "overview" ? overviewIdx + 1 : STEP_NUMBERS[step]
  const totalSteps = mode === "overview" ? OVERVIEW_STEPS.length : 6
  const isOverviewLast = mode === "overview" && overviewIdx === OVERVIEW_STEPS.length - 1

  return (
    <>
      <TargetSpotlight selector={targetSelector} label={pointerLabel} />

      <div
        role="dialog"
        aria-label="OffByOne Quick Guide"
        className="pointer-events-none absolute bottom-14 left-1/2 z-[66] w-[92%] max-w-xl -translate-x-1/2"
      >
        <div className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-indigo-400/50 bg-slate-900/95 px-4 py-3 text-slate-100 shadow-2xl shadow-indigo-950/60 backdrop-blur-md">
          <div className="relative mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-indigo-400/40 bg-indigo-500/20 text-indigo-300">
            <Bot className="size-5" />
            <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-indigo-300">
                <Sparkles className="size-3" />
                <span>OffByOne Guide</span>
              </span>
              <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-200 tabular-nums">
                Step {stepNum}/{totalSteps}
              </span>
            </div>

            <p className="min-h-[2.25rem] text-xs leading-relaxed text-slate-100 sm:text-[13px]">
              {typedMessage}
              {typedMessage.length < message.length && (
                <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-indigo-400 align-middle" />
              )}
            </p>

            {mode === "onboarding" &&
              step === "create_group" &&
              hasActiveGroup &&
              activeGroupFilesCount === 0 && (
                <button
                  type="button"
                  onClick={handleUseCurrentGroup}
                  className="mt-1.5 inline-flex cursor-pointer items-center gap-1 font-mono text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 underline underline-offset-2 transition-colors"
                >
                  <span>Use current group →</span>
                </button>
              )}
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={handleSkip}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
            >
              <span>Skip</span>
              <X className="size-3" />
            </button>

            {mode === "overview" ? (
              <button
                type="button"
                onClick={handleOverviewNext}
                className={`mt-0.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors whitespace-nowrap ${
                  isOverviewLast
                    ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                    : "bg-indigo-500 text-white hover:bg-indigo-400"
                }`}
              >
                <span>{isOverviewLast ? "Done" : "Next"}</span>
                {!isOverviewLast && <ArrowRight className="size-3.5" />}
              </button>
            ) : (
              step === "welcome" && (
                <button
                  type="button"
                  onClick={handleWelcomeNext}
                  className="mt-0.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-400 transition-colors whitespace-nowrap"
                >
                  <span>Next</span>
                  <ArrowRight className="size-3.5" />
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </>
  )
}

export function WorkspaceOnboardingTip() {
  const { currentUser, updateOnboarding } = useAuth()
  const userId = currentUser?.id ? String(currentUser.id) : null
  const dbWorkspaceCompleted = Boolean(currentUser?.workspaceOnboardingCompleted)
  const dbRoadmapCompleted = Boolean(currentUser?.roadmapOnboardingCompleted)
  const [visible, setVisible] = React.useState(false)
  const [tipStep, setTipStep] = React.useState<"workspace_intro" | "workspace_feedback">(
    "workspace_intro"
  )

  React.useEffect(() => {
    if (!userId) return
    if (dbWorkspaceCompleted) {
      setOnboardingStatus(userId, "done")
      setVisible(false)
      return
    }
    const localStatus = getOnboardingStatus(userId)
    if (localStatus === "workspace_tip" || (dbRoadmapCompleted && localStatus !== "done")) {
      setVisible(true)
      setTipStep("workspace_intro")
    } else {
      setVisible(false)
    }
  }, [userId, dbWorkspaceCompleted, dbRoadmapCompleted])

  const isStep1 = tipStep === "workspace_intro"
  const message = isStep1
    ? "You're in! Work through the lesson tabs above and click 'OffByOne AI' anytime you need a Socratic hint."
    : "Run into any bugs or have suggestions? Click your profile menu in the top-right corner and select 'Send Feedback' anytime!"
  const typedMessage = useTypewriter(visible ? message : "", 14)

  const handleComplete = () => {
    setOnboardingStatus(userId, "done")
    setVisible(false)
    void updateOnboarding?.({ workspaceCompleted: true })
  }

  const handleNext = () => {
    if (isStep1) {
      setTipStep("workspace_feedback")
    } else {
      handleComplete()
    }
  }

  if (!visible) return null

  return (
    <>
      {isStep1 ? (
        <TargetSpotlight selector="workspace-tabs" label="Your lesson tabs" align="center" />
      ) : (
        <>
          <TargetSpotlight
            selector="workspace-user-menu"
            label="Profile menu → Send Feedback"
            align="right"
          />
          <TargetSpotlight selector="send-feedback-item" />
        </>
      )}

      <div
        role="dialog"
        aria-label="Workspace Quick Tip"
        className="pointer-events-none fixed bottom-6 left-1/2 z-[66] w-[92%] max-w-xl -translate-x-1/2"
      >
        <div className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-indigo-400/50 bg-slate-900/95 px-4 py-3 text-slate-100 shadow-2xl shadow-indigo-950/60 backdrop-blur-md">
          <div className="relative mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-indigo-400/40 bg-indigo-500/20 text-indigo-300">
            <Bot className="size-5" />
            <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-indigo-300">
                <Sparkles className="size-3" />
                <span>OffByOne Guide</span>
              </span>
              <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-200 tabular-nums">
                Step {isStep1 ? "1/2" : "2/2"}
              </span>
            </div>
            <p className="min-h-[2.25rem] text-xs leading-relaxed text-slate-100 sm:text-[13px]">
              {typedMessage}
              {typedMessage.length < message.length && (
                <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-indigo-400 align-middle" />
              )}
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={handleComplete}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors"
            >
              <span>Skip</span>
              <X className="size-3" />
            </button>

            <button
              type="button"
              onClick={handleNext}
              className={`mt-0.5 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors whitespace-nowrap ${
                isStep1
                  ? "bg-indigo-500 text-white hover:bg-indigo-400"
                  : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              }`}
            >
              <span>{isStep1 ? "Next" : "Start Learning!"}</span>
              {isStep1 && <ArrowRight className="size-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
