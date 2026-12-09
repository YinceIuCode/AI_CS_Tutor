import { apiClient, type SseEvent } from "./apiClient"

export type TutorRole = "user" | "assistant" | "system"
export type ZeroTaskType = "theory" | "quiz" | "coding"
export type ZeroMode = "hint" | "chat"
export type ZeroHintTier = 1 | 2 | 3

export interface TutorMessage {
  id?: string
  role: TutorRole
  content: string
  citations?: string[]
  createdAt?: string
}

export interface ZeroQuizContext {
  questionIndex: number
  questionText: string
  options: Array<{ id: string; text: string }>
  selectedOption: string | null
  isAnswered: boolean
  isCorrect: boolean
  quizCompleted: boolean
}

export interface ZeroCodingContext {
  verdict?: string | null
  status?: string | null
  passedAll: boolean
  passedCount?: number
  totalCount?: number
  stderr?: string
  testResults?: unknown[]
  runtimeMs?: number
  memoryMb?: string
}

export interface ZeroTutorChatPayload {
  node_id: string
  task_type: ZeroTaskType
  mode: ZeroMode
  tier?: ZeroHintTier
  message?: string
  history?: Array<{ role: "user" | "assistant"; content: string }>
  user_code?: string
  stderr?: string
  test_results?: unknown
  codingContext?: ZeroCodingContext
  quiz_question?: unknown
  quizContext?: ZeroQuizContext
  theory_context?: string
}

export interface TutorChatRequest {
  groupId?: string
  nodeId: string
  taskId: string
  message: string
  code?: string
  language?: string
  history?: TutorMessage[]
  hintLevel?: number
}

export interface TutorChatResponse {
  reply: string
  citations?: string[]
  hintsRemaining?: number
}

export interface TutorStreamEvent {
  type: "token" | "citation" | "done" | "error"
  content?: string
  citations?: string[]
  hints_used?: number
  free_hints_remaining?: number
  hint_tokens?: number
  used_token?: boolean
  raw?: SseEvent
}

export interface ZeroTutorHistoryMessage {
  id: string
  role: "user" | "assistant"
  content: string
  tier?: ZeroHintTier
  created_at?: string
}

export interface ZeroTutorHistoryResponse {
  unlocked_tier: number
  messages: ZeroTutorHistoryMessage[]
  hints_used?: number
  free_hints_remaining?: number
  max_free_hints?: number
  hint_tokens?: number
}

export async function fetchZeroTutorHistory(
  nodeId: string,
  taskType: ZeroTaskType
): Promise<ZeroTutorHistoryResponse> {
  const qs = new URLSearchParams({ node_id: nodeId, task_type: taskType }).toString()
  const res = await apiClient.get<any>(`/api/tutor/history?${qs}`)
  const payload = res?.data ?? res ?? {}
  return {
    unlocked_tier: Number(payload.unlocked_tier || 0),
    messages: Array.isArray(payload.messages) ? payload.messages : [],
    hints_used: typeof payload.hints_used === "number" ? payload.hints_used : undefined,
    free_hints_remaining:
      typeof payload.free_hints_remaining === "number" ? payload.free_hints_remaining : undefined,
    max_free_hints: typeof payload.max_free_hints === "number" ? payload.max_free_hints : undefined,
    hint_tokens: typeof payload.hint_tokens === "number" ? payload.hint_tokens : undefined,
  }
}

export async function clearZeroTutorHistory(
  nodeId: string,
  taskType: ZeroTaskType
): Promise<void> {
  const qs = new URLSearchParams({ node_id: nodeId, task_type: taskType }).toString()
  await apiClient.delete(`/api/tutor/history?${qs}`)
}

export async function streamZeroTutorChat(
  payload: ZeroTutorChatPayload,
  onEvent: (event: TutorStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  await apiClient.readEventStream(
    "/api/tutor/chat",
    (sse) => {
      const parsed = sse.json
      if (parsed && typeof parsed === "object") {
        onEvent({
          type: parsed.type || (sse.event === "done" ? "done" : sse.event === "error" ? "error" : "token"),
          content: parsed.content ?? parsed.token ?? "",
          citations: parsed.citations,
          hints_used: typeof parsed.hints_used === "number" ? parsed.hints_used : undefined,
          free_hints_remaining:
            typeof parsed.free_hints_remaining === "number" ? parsed.free_hints_remaining : undefined,
          hint_tokens: typeof parsed.hint_tokens === "number" ? parsed.hint_tokens : undefined,
          used_token: typeof parsed.used_token === "boolean" ? parsed.used_token : undefined,
          raw: sse,
        })
        return
      }
      onEvent({
        type: sse.event === "done" ? "done" : sse.event === "error" ? "error" : "token",
        content: sse.data,
        raw: sse,
      })
    },
    {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
    }
  )
}

export async function sendTutorMessage(payload: TutorChatRequest): Promise<TutorChatResponse> {
  return apiClient.post<TutorChatResponse>("/api/tutor/chat", payload)
}

export async function streamTutorMessage(
  payload: TutorChatRequest,
  onEvent: (event: TutorStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  await streamZeroTutorChat(
    {
      node_id: payload.nodeId,
      task_type: "coding",
      mode: "chat",
      message: payload.message,
      user_code: payload.code,
      history: (payload.history || [])
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    },
    onEvent,
    signal
  )
}

export async function requestSocraticHint(
  taskId: string,
  code: string,
  context: { nodeId?: string; groupId?: string; errorMessage?: string } = {}
): Promise<TutorChatResponse> {
  return apiClient.post<TutorChatResponse>("/api/tutor/hint", {
    taskId,
    code,
    ...context,
  })
}
