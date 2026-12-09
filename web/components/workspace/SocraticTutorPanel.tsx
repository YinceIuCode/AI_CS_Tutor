"use client"

import * as React from "react"
import {
  AlertTriangle,
  BarChart2,
  Bot,
  CheckCircle2,
  Coins,
  FileText,
  Loader2,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Target,
  User,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useGamification } from "@/components/gamification/GamificationProvider"
import { getSocraticTutorProfile } from "@/mocks/socraticTutorData"
import { TheoryInlineText } from "@/components/workspace/TheoryMarkdownView"
import {
  clearZeroTutorHistory,
  fetchZeroTutorHistory,
  streamZeroTutorChat,
  type ZeroCodingContext,
  type ZeroQuizContext,
  type ZeroTutorChatPayload,
} from "@/services/tutorService"

export interface SocraticTutorPanelProps {
  className?: string
  nodeId: string
  nodeLabel: string
  nodeComplexity: string
  taskId: string
  activeMode: "theory" | "quiz" | "coding"
  taskDetail: any
  selectedOption: string | null
  selectedQuizOptionObj: {
    id: string
    text: string
    isCorrect: boolean
  } | null
  codeRunOutcome: "initial" | "warning" | "passed"
  onFocusFaultyLine?: (lineNumber: number) => void
  onClose?: () => void
  traceContext?: {
    stepIndex: number
    totalSteps: number
    line: number
    funcName: string
    event: string
  } | null
  userCode?: string
  stderr?: string
  testResults?: unknown
  codingContext?: ZeroCodingContext | null
  quizQuestion?: {
    prompt: string
    options: Array<{ id: string; text: string }>
    selectedOption?: string | null
  } | null
  quizContext?: ZeroQuizContext | null
  theoryContext?: string
  focusInputNonce?: number
  codingHintsRemaining?: number
  maxCodingHints?: number
  onConsumeCodingHint?: () => boolean
  quizHintsRemaining?: number
  maxQuizHints?: number
  onConsumeQuizHint?: () => boolean
  onSyncChallengeHints?: (mode: "quiz" | "coding", used: number) => void
}

interface StreamItem {
  id: string
  kind: "hint" | "user" | "assistant"
  content: string
  isStreaming?: boolean
  isError?: boolean
}

interface ZeroSessionState {
  items: StreamItem[]
}

const sessionStore = new Map<string, ZeroSessionState>()
const hydratedSessionKeys = new Set<string>()

function getSession(key: string): ZeroSessionState {
  return sessionStore.get(key) || { items: [] }
}

function ZeroThinkingIndicator({ activeMode }: { activeMode: "theory" | "quiz" | "coding" }) {
  const [phase, setPhase] = React.useState<"scan" | "think">("scan")

  React.useEffect(() => {
    setPhase("scan")
    const timer = window.setTimeout(() => {
      setPhase("think")
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [activeMode])

  const statusText =
    phase === "scan"
      ? activeMode === "coding"
        ? "Inspecting your code..."
        : "Scanning lecture context..."
      : "OffByOne AI is thinking..."

  return (
    <div className="flex items-center gap-2.5 py-0.5">
      <div className="relative flex size-6 shrink-0 items-center justify-center rounded-lg border border-cyan-500/35 bg-indigo-500/15 text-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.22)] animate-pulse">
        <Bot className="size-3.5" />
        <span className="absolute -right-0.5 -top-0.5 flex size-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
          <span className="relative inline-flex size-2 rounded-full bg-indigo-400" />
        </span>
      </div>

      <div className="flex items-center gap-2 min-w-0">
        <span className="zero-shimmer-text font-mono text-[11px] font-semibold tracking-tight transition-opacity duration-300">
          {statusText}
        </span>
        <span className="inline-flex items-center gap-1 pt-0.5" aria-hidden="true">
          <span
            className="size-1.5 rounded-full bg-cyan-400 animate-bounce"
            style={{ animationDelay: "0ms" }}
          />
          <span
            className="size-1.5 rounded-full bg-indigo-400 animate-bounce"
            style={{ animationDelay: "150ms" }}
          />
          <span
            className="size-1.5 rounded-full bg-cyan-400 animate-bounce"
            style={{ animationDelay: "300ms" }}
          />
        </span>
      </div>
    </div>
  )
}

export function SocraticTutorPanel({
  className,
  nodeId,
  nodeLabel,
  nodeComplexity,
  activeMode,
  taskDetail,
  selectedOption,
  codeRunOutcome,
  onFocusFaultyLine,
  onClose,
  traceContext,
  userCode,
  stderr,
  testResults,
  codingContext,
  quizQuestion,
  quizContext,
  theoryContext,
  focusInputNonce = 0,
  codingHintsRemaining,
  maxCodingHints = 3,
  onConsumeCodingHint,
  quizHintsRemaining,
  maxQuizHints = 3,
  onConsumeQuizHint,
  onSyncChallengeHints,
}: SocraticTutorPanelProps) {
  const { summary, setHintTokens } = useGamification()
  const hintTokens = Number(summary.hintTokens ?? 0)
  const isChallengeLimited =
    (activeMode === "coding" && typeof codingHintsRemaining === "number") ||
    (activeMode === "quiz" && typeof quizHintsRemaining === "number")
  const activeMaxHints = activeMode === "quiz" ? maxQuizHints : maxCodingHints
  const freeHintsRemaining =
    activeMode === "quiz"
      ? (quizHintsRemaining ?? maxQuizHints)
      : (codingHintsRemaining ?? maxCodingHints)
  const willSpendToken = isChallengeLimited && freeHintsRemaining <= 0 && hintTokens > 0
  const isChallengeHintsExhausted = isChallengeLimited && freeHintsRemaining <= 0 && hintTokens <= 0
  const consumeChallengeHint =
    activeMode === "quiz" ? onConsumeQuizHint : onConsumeCodingHint
  const sessionKey = `${nodeId}:${activeMode}`
  const profile = React.useMemo(
    () => getSocraticTutorProfile(nodeId, nodeLabel, nodeComplexity),
    [nodeId, nodeLabel, nodeComplexity]
  )

  const [session, setSession] = React.useState<ZeroSessionState>(() => getSession(sessionKey))
  const [inputText, setInputText] = React.useState<string>("")
  const [isStreaming, setIsStreaming] = React.useState<boolean>(false)
  const [isResetting, setIsResetting] = React.useState<boolean>(false)
  const [activeResourceView, setActiveResourceView] = React.useState<"slide" | "dryrun" | null>(null)

  const abortRef = React.useRef<AbortController | null>(null)
  const prevSessionKeyRef = React.useRef<string>(sessionKey)
  const streamEndRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLTextAreaElement>(null)

  React.useEffect(() => {
    if (focusInputNonce <= 0) return
    const timer = window.setTimeout(() => {
      inputRef.current?.focus()
    }, 50)
    return () => window.clearTimeout(timer)
  }, [focusInputNonce])

  React.useEffect(() => {
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey
      abortRef.current?.abort()
      abortRef.current = null
      setIsStreaming(false)
      setActiveResourceView(null)
    }
    const existing = getSession(sessionKey)
    setSession((prev) => (prev === existing ? prev : existing))

    if (hydratedSessionKeys.has(sessionKey)) return

    let cancelled = false
    fetchZeroTutorHistory(nodeId, activeMode)
      .then((res) => {
        if (cancelled) return
        hydratedSessionKeys.add(sessionKey)
        if ((activeMode === "quiz" || activeMode === "coding") && typeof res.hints_used === "number") {
          onSyncChallengeHints?.(activeMode, res.hints_used)
        }
        if (typeof res.hint_tokens === "number") {
          setHintTokens(res.hint_tokens)
        }
        const currentItems = getSession(sessionKey).items
        if (currentItems.length > 0) {
          return
        }
        const hydratedItems: StreamItem[] = (res.messages || []).map((m, idx) => ({
          id: m.id || `hist-${idx}-${Date.now()}`,
          kind: m.role === "user" ? "user" : m.tier ? "hint" : "assistant",
          content: m.content || "",
        }))
        const nextState: ZeroSessionState = {
          items: hydratedItems,
        }
        sessionStore.set(sessionKey, nextState)
        setSession(nextState)
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [sessionKey, nodeId, activeMode])

  const updateSession = React.useCallback(
    (updater: (prev: ZeroSessionState) => ZeroSessionState) => {
      setSession((prev) => {
        const next = updater(prev)
        sessionStore.set(sessionKey, next)
        return next
      })
    },
    [sessionKey]
  )

  const scrollToBottom = React.useCallback(() => {
    requestAnimationFrame(() => {
      streamEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
    })
  }, [])

  const buildHistory = React.useCallback((items: StreamItem[]) => {
    return items
      .filter((item) => item.content.trim().length > 0 && !item.isError)
      .slice(-8)
      .map((item) => ({
        role: (item.kind === "user" ? "user" : "assistant") as "user" | "assistant",
        content: item.content,
      }))
  }, [])

  const buildPayload = React.useCallback(
    (
      mode: "hint" | "chat",
      opts: { message?: string; historyItems: StreamItem[] }
    ): ZeroTutorChatPayload => {
      const payload: ZeroTutorChatPayload = {
        node_id: nodeId,
        task_type: activeMode,
        mode,
        message: opts.message || "",
        history: buildHistory(opts.historyItems),
      }

      if (activeMode === "coding") {
        if (userCode) payload.user_code = userCode
        if (stderr) payload.stderr = stderr
        if (testResults) payload.test_results = testResults
        if (codingContext) payload.codingContext = codingContext
      } else if (activeMode === "quiz") {
        if (quizContext) {
          payload.quizContext = quizContext
        }
        if (quizQuestion) {
          payload.quiz_question = {
            prompt: quizQuestion.prompt,
            options: quizQuestion.options.map((o) => ({ id: o.id, text: o.text })),
            selectedOption: quizQuestion.selectedOption || selectedOption || null,
          }
        }
      } else if (activeMode === "theory") {
        if (theoryContext) payload.theory_context = theoryContext
      }

      return payload
    },
    [
      nodeId,
      activeMode,
      buildHistory,
      userCode,
      stderr,
      testResults,
      codingContext,
      quizContext,
      quizQuestion,
      selectedOption,
      theoryContext,
    ]
  )

  const runStreamRequest = React.useCallback(
    async (
      payload: ZeroTutorChatPayload,
      assistantItemId: string
    ) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setIsStreaming(true)
      scrollToBottom()

      try {
        await streamZeroTutorChat(
          payload,
          (evt) => {
            if (evt.type === "token" && evt.content) {
              updateSession((prev) => ({
                ...prev,
                items: prev.items.map((item) =>
                  item.id === assistantItemId
                    ? { ...item, content: item.content + evt.content }
                    : item
                ),
              }))
              scrollToBottom()
            } else if (evt.type === "done") {
              if (
                (activeMode === "quiz" || activeMode === "coding") &&
                typeof evt.hints_used === "number"
              ) {
                onSyncChallengeHints?.(activeMode, evt.hints_used)
              }
              if (typeof evt.hint_tokens === "number") {
                setHintTokens(evt.hint_tokens)
              }
            } else if (evt.type === "error") {
              updateSession((prev) => ({
                ...prev,
                items: prev.items.map((item) =>
                  item.id === assistantItemId
                    ? {
                        ...item,
                        content: evt.content || "OffByOne AI encountered an error while responding.",
                        isStreaming: false,
                        isError: true,
                      }
                    : item
                ),
              }))
            }
          },
          controller.signal
        )

        updateSession((prev) => ({
          ...prev,
          items: prev.items.map((item) =>
            item.id === assistantItemId ? { ...item, isStreaming: false } : item
          ),
        }))
      } catch (err: any) {
        const aborted = err?.name === "AbortError" || controller.signal.aborted
        if (
          !aborted &&
          (activeMode === "quiz" || activeMode === "coding") &&
          (err?.status === 429 ||
            String(err?.message || "").includes("Out of free hints") ||
            String(err?.message || "").includes("all 3 AI hints"))
        ) {
          onSyncChallengeHints?.(activeMode, activeMaxHints)
          setHintTokens(0)
        }
        updateSession((prev) => ({
          ...prev,
          items: prev.items.map((item) =>
            item.id === assistantItemId
              ? {
                  ...item,
                  content:
                    item.content ||
                    (aborted
                      ? "Stopped."
                      : err?.message || "Unable to reach OffByOne AI right now."),
                  isStreaming: false,
                  isError: !aborted && !item.content,
                }
              : item
          ),
        }))
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
        }
        setIsStreaming(false)
      }
    },
    [scrollToBottom, updateSession]
  )

  const handleSendChat = React.useCallback(async () => {
    const text = inputText.trim()
    if (!text || isStreaming) return
    if (isChallengeLimited) {
      if (isChallengeHintsExhausted) return
      if (freeHintsRemaining > 0) {
        consumeChallengeHint?.()
      } else if (hintTokens > 0) {
        setHintTokens(Math.max(0, hintTokens - 1))
      } else {
        return
      }
    }

    setInputText("")
    const userItemId = `user-${Date.now()}`
    const assistantItemId = `assistant-${Date.now() + 1}`
    const historySnapshot = session.items

    updateSession((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        { id: userItemId, kind: "user", content: text },
        { id: assistantItemId, kind: "assistant", content: "", isStreaming: true },
      ],
    }))

    const payload = buildPayload("chat", { message: text, historyItems: historySnapshot })
    await runStreamRequest(payload, assistantItemId)
  }, [
    inputText,
    isStreaming,
    isChallengeLimited,
    isChallengeHintsExhausted,
    freeHintsRemaining,
    hintTokens,
    consumeChallengeHint,
    setHintTokens,
    session.items,
    updateSession,
    buildPayload,
    runStreamRequest,
  ])

  const handleStopStream = React.useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const handleResetConversation = React.useCallback(async () => {
    if (isResetting) return
    abortRef.current?.abort()
    abortRef.current = null
    setIsStreaming(false)
    setIsResetting(true)
    try {
      await clearZeroTutorHistory(nodeId, activeMode)
    } catch {
    } finally {
      const emptyState: ZeroSessionState = { items: [] }
      sessionStore.set(sessionKey, emptyState)
      hydratedSessionKeys.add(sessionKey)
      setSession(emptyState)
      setIsResetting(false)
    }
  }, [isResetting, nodeId, activeMode, sessionKey])

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col overflow-hidden bg-[#F8FAFC] text-[#111827] dark:bg-[#0d101a] dark:text-slate-200",
        className
      )}
    >
      <div className="shrink-0 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-400 shadow-xs">
              <Bot className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#111827] dark:text-slate-100 tracking-tight">
                  OffByOne AI
                </h2>
              </div>
              <p className="mt-0.5 truncate text-[10.5px] text-[#4B5563] dark:text-slate-400">
                Context: <strong className="text-[#111827] dark:text-slate-200">{nodeLabel}</strong> •{" "}
                {activeMode === "theory" ? "Theory" : activeMode === "quiz" ? "Quiz" : "Coding"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void handleResetConversation()}
              disabled={isResetting}
              title="Reset conversation"
              aria-label="Reset conversation"
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-[#D1D8E3] bg-[#FFFFFF] text-[#4B5563] transition-colors hover:border-[#CBD5E1] hover:text-[#111827] disabled:opacity-50 dark:border-slate-800 dark:bg-[#141824] dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
            >
              {isResetting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RotateCcw className="size-3.5" />
              )}
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close OffByOne AI"
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-[#D1D8E3] bg-[#FFFFFF] text-[#4B5563] transition-colors hover:border-[#CBD5E1] hover:text-[#111827] dark:border-slate-800 dark:bg-[#141824] dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        {activeMode === "coding" && (traceContext || codeRunOutcome === "warning" || codeRunOutcome === "passed") && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#D1D8E3] dark:border-slate-800/80 bg-[#EEF1F6] dark:bg-[#131622] px-2.5 py-1.5 text-[10.5px]">
            {traceContext ? (
              <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-mono font-semibold truncate">
                <Sparkles className="size-3.5 shrink-0 text-amber-500" />
                <span className="truncate">
                  Step {traceContext.stepIndex + 1}/{traceContext.totalSteps} · Line {traceContext.line} ({traceContext.funcName})
                </span>
              </div>
            ) : codeRunOutcome === "warning" ? (
              <>
                <div className="flex min-w-0 items-center gap-1.5 text-rose-600 dark:text-amber-400">
                  <AlertTriangle className="size-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
                  <span className="truncate font-medium">
                    Latest run failed — live code &amp; stderr attached
                  </span>
                </div>
                {onFocusFaultyLine && (
                  <button
                    type="button"
                    onClick={() => onFocusFaultyLine(profile.faultyLine.line)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2 py-0.5 font-mono text-[9.5px] font-bold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-amber-300 dark:hover:bg-rose-500/25"
                  >
                    <Target className="size-2.5" />
                    <span>Focus</span>
                  </button>
                )}
              </>
            ) : (
              <div className="flex items-center gap-1.5 text-[#059669] dark:text-emerald-400 font-medium">
                <CheckCircle2 className="size-3.5 shrink-0" />
                <span>All tests passed • Invariant verified</span>
              </div>
            )}
          </div>
        )}

      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3 custom-scrollbar">
        {session.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] dark:border-slate-800 bg-[#FFFFFF]/60 dark:bg-[#0d0f17]/60 px-4 py-8 text-center space-y-2">
            <div className="flex size-9 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400">
              <Sparkles className="size-4" />
            </div>
            <p className="text-xs font-semibold text-[#111827] dark:text-slate-200">
              OffByOne AI is ready to guide you
            </p>
            <p className="text-[11px] leading-relaxed text-[#4B5563] dark:text-slate-400 max-w-[260px]">
              Ask a question below. OffByOne AI uses Socratic reasoning without spoiling the solution.
            </p>
          </div>
        ) : (
          session.items.map((item) => {
            if (item.kind === "hint") {
              return (
                <div
                  key={item.id}
                  className={cn(
                    "rounded-xl border p-3 space-y-1.5 shadow-xs",
                    item.isError
                      ? "border-red-500/40 bg-red-500/10"
                      : "border-[#C7D2FE] bg-[#FFFFFF] dark:border-indigo-500/35 dark:bg-[#111524]"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/30 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide text-[#4F46E5] dark:text-indigo-300">
                      <Sparkles className="size-2.5" />
                      <span>Socratic Hint</span>
                    </span>
                    {item.isStreaming && (
                      <Loader2 className="size-3 animate-spin text-indigo-400" />
                    )}
                  </div>
                  <div className="text-xs leading-relaxed text-[#111827] dark:text-slate-200 whitespace-pre-wrap break-words">
                    {item.content ? (
                      <>
                        <TheoryInlineText text={item.content} />
                        {item.isStreaming && (
                          <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-cyan-400 align-middle" />
                        )}
                      </>
                    ) : (
                      <ZeroThinkingIndicator activeMode={activeMode} />
                    )}
                  </div>
                </div>
              )
            }

            if (item.kind === "user") {
              return (
                <div key={item.id} className="flex justify-end">
                  <div className="flex max-w-[88%] items-start gap-2 rounded-2xl rounded-tr-sm border border-[#C7D2FE] bg-[#EEF2FF] px-3 py-2 text-xs text-[#1E1B4B] dark:border-indigo-500/30 dark:bg-indigo-600/20 dark:text-slate-100">
                    <span className="whitespace-pre-wrap break-words leading-relaxed">
                      {item.content}
                    </span>
                    <User className="mt-0.5 size-3.5 shrink-0 text-indigo-400" />
                  </div>
                </div>
              )
            }

            return (
              <div key={item.id} className="flex justify-start">
                <div
                  className={cn(
                    "max-w-[92%] rounded-2xl rounded-tl-sm border px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words",
                    item.isError
                      ? "border-red-500/40 bg-red-500/10 text-red-300"
                      : "border-[#D1D8E3] bg-[#FFFFFF] text-[#111827] dark:border-slate-800 dark:bg-[#121520] dark:text-slate-200"
                  )}
                >
                  {item.content ? (
                    <>
                      <TheoryInlineText text={item.content} />
                      {item.isStreaming && (
                        <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-cyan-400 align-middle" />
                      )}
                    </>
                  ) : (
                    <ZeroThinkingIndicator activeMode={activeMode} />
                  )}
                </div>
              </div>
            )
          })
        )}

        {activeResourceView && (
          <div className="rounded-xl border border-[#C7D2FE] dark:border-indigo-500/40 bg-[#F8FAFC] dark:bg-[#0d0f17] p-3">
            <div className="flex items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800 pb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#4F46E5] dark:text-cyan-400">
                {activeResourceView === "slide" ? (
                  <>
                    <FileText className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                    <span>{profile.slideCitation.slideTitle}</span>
                  </>
                ) : (
                  <>
                    <BarChart2 className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                    <span>{profile.dryRunTable.title}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveResourceView(null)}
                className="cursor-pointer rounded-lg p-1 text-[#4B5563] hover:bg-[#E4E9F2] hover:text-[#111827] dark:text-slate-400 dark:hover:bg-[#141824] dark:hover:text-slate-200"
              >
                <X className="size-3.5" />
              </button>
            </div>

            {activeResourceView === "slide" ? (
              <div className="mt-2.5 space-y-2 text-xs">
                <div className="font-mono text-[10px] text-[#4B5563] dark:text-slate-400">
                  {profile?.slideCitation?.courseRef || "Course Reference Slide"}
                </div>
                <p className="rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] p-2.5 text-[11.5px] leading-relaxed text-[#111827] dark:text-slate-200">
                  &ldquo;{profile?.slideCitation?.excerpt || "Review the key invariant and edge conditions for this algorithm."}&rdquo;
                </p>
                {profile?.slideCitation?.keyInvariant && (
                  <div className="rounded-lg border border-[#A7F3D0] dark:border-emerald-500/30 bg-[#E6F4EE] dark:bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-[#059669] dark:text-emerald-400 font-semibold">
                    {profile.slideCitation.keyInvariant}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-2 max-h-44 overflow-y-auto overflow-x-auto custom-scrollbar">
                <table className="w-full border-collapse text-left font-mono text-[10px]">
                  <thead>
                    <tr className="border-b border-[#D1D8E3] dark:border-slate-800 text-[#4F46E5] dark:text-cyan-400 sticky top-0 bg-[#E4E9F2] dark:bg-[#0d0f17]">
                      {(profile?.dryRunTable?.columns || ["Step", "Variable", "State"]).map((col: string) => (
                        <th key={col} className="px-2 py-1 font-semibold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800/60 text-[#111827] dark:text-slate-300">
                    {(profile?.dryRunTable?.rows || []).map((row: string[], rIdx: number) => {
                      const isLastRow = rIdx === (profile?.dryRunTable?.rows?.length ?? 0) - 1
                      return (
                        <tr
                          key={rIdx}
                          className={cn(
                            isLastRow && "bg-amber-100 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
                          )}
                        >
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="px-2 py-1">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div ref={streamEndRef} />
      </div>

      <div className="shrink-0 space-y-2 border-t border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/95 p-3">
        {isChallengeLimited && (
          isChallengeHintsExhausted ? (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-rose-700 dark:text-rose-200">
              Out of free hints &amp; Hint Tokens. Level up to earn +3 tokens, or switch to Theory.
            </div>
          ) : willSpendToken ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              <span className="inline-flex items-center gap-1.5">
                <Coins className="size-3.5 shrink-0 text-amber-500 dark:text-amber-400" />
                <span>1 Token / msg ({hintTokens} left)</span>
              </span>
              <span className="font-mono text-[10px] opacity-80">Free: 0/{activeMaxHints}</span>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] font-medium text-[#4B5563] dark:text-slate-400">
              <span>
                Free Hints: <strong className="font-mono text-[#111827] dark:text-slate-200">{freeHintsRemaining}/{activeMaxHints}</strong>
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-amber-700 dark:text-amber-300">
                <Coins className="size-3 shrink-0" />
                <span>{hintTokens} Tokens</span>
              </span>
            </div>
          )
        )}

        <div className="flex items-end gap-1.5">
          <textarea
            ref={inputRef}
            rows={1}
            value={inputText}
            disabled={isChallengeHintsExhausted}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                void handleSendChat()
              }
            }}
            placeholder={
              isChallengeHintsExhausted
                ? "Out of free hints & Hint Tokens..."
                : willSpendToken
                ? `Ask OffByOne AI (1 Token · ${hintTokens} left)...`
                : isChallengeLimited
                ? `Ask OffByOne AI (${freeHintsRemaining}/${activeMaxHints} free)...`
                : "Reply to OffByOne AI or ask a question..."
            }
            className="max-h-24 min-h-[36px] flex-1 resize-none rounded-xl border border-[#CBD5E1] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] px-3 py-2 text-xs text-[#111827] dark:text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={handleStopStream}
              aria-label="Stop response"
              className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl border border-red-500/40 bg-red-500/15 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/25 transition-colors"
            >
              <Square className="size-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isChallengeHintsExhausted || !inputText.trim()}
              onClick={() => void handleSendChat()}
              title={
                isChallengeHintsExhausted
                  ? "Out of free hints & Hint Tokens"
                  : willSpendToken
                  ? `Send message (1 Token · ${hintTokens} left)`
                  : "Send message"
              }
              aria-label="Send message"
              className={cn(
                "inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 transition-colors",
                willSpendToken
                  ? "bg-amber-600 hover:bg-amber-500"
                  : "bg-indigo-600 hover:bg-indigo-500"
              )}
            >
              <Send className="size-3.5" />
              <span>Send</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default SocraticTutorPanel
