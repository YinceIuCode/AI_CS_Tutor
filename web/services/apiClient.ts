import { storage } from "@/lib/storage"

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "")

export class ApiError extends Error {
  status: number
  data?: any
  retryAfter?: number

  constructor(message: string, status: number = 500, data?: any, retryAfter?: number) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.data = data
    if (retryAfter !== undefined) {
      this.retryAfter = retryAfter
    }
  }
}

export interface ApiRequestOptions extends RequestInit {
  skipAuthRefresh?: boolean
  unwrapEnvelope?: boolean
}

export interface SseEvent {
  event: string
  data: string
  json?: any
}

type TokenGetter = () => string | null

let tokenGetter: TokenGetter | null = null
let activeRefreshPromise: Promise<string | null> | null = null

export function setApiTokenGetter(getter: TokenGetter | null): void {
  tokenGetter = getter
}

function resolveUrl(endpoint: string): string {
  if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) {
    return endpoint
  }
  return `${API_BASE_URL}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`
}

function getAuthToken(): string | null {
  if (tokenGetter) {
    const token = tokenGetter()
    if (token) return token
  }
  return storage.auth.getAccessToken()
}

export async function refreshAccessToken(): Promise<string | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise
  }

  activeRefreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: "POST",
        credentials: "include",
      })
      if (!response.ok) return null
      const data = await response.json().catch(() => null)
      const token =
        data?.accessToken ||
        data?.access_token ||
        data?.data?.accessToken ||
        data?.data?.access_token ||
        null
      if (token) {
        storage.auth.setAccessToken(token)
        const user = data?.user || data?.data?.user
        if (user) {
          storage.auth.setUser({
            id: user.id,
            fullName: user.fullName || user.full_name,
            email: user.email,
            role: user.role || "student",
            accountType: user.accountType || user.account_type || "registered",
          })
        }
        return token
      }
      return null
    } catch {
      return null
    } finally {
      activeRefreshPromise = null
    }
  })()

  return activeRefreshPromise
}

async function rawFetchWithAuth(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<Response> {
  const { skipAuthRefresh = false, unwrapEnvelope: _unwrap, ...fetchInit } = options
  const url = resolveUrl(endpoint)
  const headers = new Headers(fetchInit.headers || {})

  if (
    !headers.has("Content-Type") &&
    fetchInit.body !== undefined &&
    !(fetchInit.body instanceof FormData)
  ) {
    headers.set("Content-Type", "application/json")
  }

  const token = getAuthToken()
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  const config: RequestInit = {
    ...fetchInit,
    headers,
    credentials: fetchInit.credentials || "include",
  }

  let response: Response
  try {
    response = await fetch(url, config)
  } catch (error: any) {
    throw new ApiError(error?.message || "Network error while contacting server.", 0, error)
  }

  if (response.status === 401 && !skipAuthRefresh) {
    const refreshedToken = await refreshAccessToken()
    if (refreshedToken) {
      headers.set("Authorization", `Bearer ${refreshedToken}`)
      try {
        response = await fetch(url, { ...config, headers })
      } catch (error: any) {
        throw new ApiError(error?.message || "Network error while retrying request.", 0, error)
      }
    }
  }

  return response
}

export function extractApiErrorMessage(data: any, status: number): string {
  const extractField = (val: any): string => {
    if (typeof val === "string") return val.trim()
    if (Array.isArray(val)) {
      return val
        .map((item) => {
          if (typeof item === "string") return item.trim()
          if (item && typeof item === "object") {
            return String(
              item.reason_vi || item.reason || item.message || item.msg || item.detail || ""
            ).trim()
          }
          return ""
        })
        .filter(Boolean)
        .join("; ")
    }
    if (val && typeof val === "object") {
      return String(
        val.reason_vi || val.reason || val.message || val.msg || val.detail || val.error || ""
      ).trim()
    }
    return ""
  }

  if (typeof data === "string" && data.trim()) {
    return data.trim()
  }
  if (typeof data === "object" && data !== null) {
    const candidates = [data.detail, data.message, data.error, data.reason_vi, data.reason]
    for (const candidate of candidates) {
      const parsed = extractField(candidate)
      if (parsed) return parsed
    }
  }
  return `Request failed with status ${status}`
}

async function request<T = any>(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const unwrapEnvelope = options.unwrapEnvelope !== false
  const response = await rawFetchWithAuth(endpoint, options)

  if (response.status === 204) {
    return {} as T
  }

  const contentType = response.headers.get("content-type") || ""
  const isJson = contentType.includes("application/json")
  const data = isJson ? await response.json().catch(() => null) : await response.text()

  if (!response.ok) {
    const errorMessage = extractApiErrorMessage(data, response.status)
    const retryAfter =
      typeof data === "object" && data !== null ? data.details?.retryAfter : undefined
    throw new ApiError(errorMessage, response.status, data, retryAfter)
  }

  if (unwrapEnvelope && data && typeof data === "object") {
    if (data.status === "success" && "data" in data) {
      return data.data as T
    }
    if (data.success === true && "data" in data && Object.keys(data).length <= 3) {
      return data.data as T
    }
  }

  return data as T
}

async function stream(
  endpoint: string,
  options: ApiRequestOptions = {}
): Promise<Response> {
  const headers = new Headers(options.headers || {})
  if (!headers.has("Accept")) {
    headers.set("Accept", "text/event-stream")
  }
  const response = await rawFetchWithAuth(endpoint, { ...options, headers })
  if (!response.ok) {
    const text = await response.text().catch(() => "")
    throw new ApiError(
      text || `Stream request failed with status ${response.status}`,
      response.status,
      text
    )
  }
  return response
}

async function readEventStream(
  endpoint: string,
  onEvent: (event: SseEvent) => void,
  options: ApiRequestOptions = {}
): Promise<void> {
  const response = await stream(endpoint, options)
  if (!response.body) return

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const blocks = buffer.split("\n\n")
    buffer = blocks.pop() || ""

    for (const block of blocks) {
      const lines = block.split("\n")
      let eventName = "message"
      const dataLines: string[] = []

      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim()
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim())
        }
      }

      if (dataLines.length > 0) {
        const rawData = dataLines.join("\n")
        let parsed: any = undefined
        try {
          parsed = JSON.parse(rawData)
        } catch {}
        onEvent({ event: eventName, data: rawData, json: parsed })
      }
    }
  }
}

export const apiClient = {
  get: <T = any>(endpoint: string, options?: ApiRequestOptions) =>
    request<T>(endpoint, { ...options, method: "GET" }),

  post: <T = any>(endpoint: string, body?: any, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "POST",
      body:
        body instanceof FormData
          ? body
          : body !== undefined
          ? JSON.stringify(body)
          : undefined,
    }),

  put: <T = any>(endpoint: string, body?: any, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  patch: <T = any>(endpoint: string, body?: any, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  delete: <T = any>(endpoint: string, options?: ApiRequestOptions) =>
    request<T>(endpoint, { ...options, method: "DELETE" }),

  upload: <T = any>(endpoint: string, formData: FormData, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "POST",
      body: formData,
    }),

  rawFetch: rawFetchWithAuth,
  stream,
  readEventStream,
}
