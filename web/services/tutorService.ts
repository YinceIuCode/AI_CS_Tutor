import { apiClient, type SseEvent } from "./apiClient"

export type TutorRole = "user" | "assistant" | "system"

export interface TutorMessage {
  id?: string
  role: TutorRole
  content: string
  citations?: string[]
  createdAt?: string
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
  raw?: SseEvent
}

export async function sendTutorMessage(payload: TutorChatRequest): Promise<TutorChatResponse> {
  return apiClient.post<TutorChatResponse>("/api/tutor/chat", payload)
}

export async function streamTutorMessage(
  payload: TutorChatRequest,
  onEvent: (event: TutorStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  await apiClient.readEventStream(
    "/api/tutor/chat/stream",
    (sse) => {
      const parsed = sse.json
      if (parsed && typeof parsed === "object") {
        onEvent({
          type: parsed.type || (sse.event === "done" ? "done" : "token"),
          content: parsed.content ?? parsed.token ?? "",
          citations: parsed.citations,
          raw: sse,
        })
        return
      }
      onEvent({
        type: sse.event === "done" ? "done" : "token",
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
