import { clearGuestProgress } from "./progressService"
import { ApiError, apiClient, refreshAccessToken } from "./apiClient"
import { verifyMockCredentials } from "@/mocks/mockUsers"
import { storage } from "@/lib/storage"
import { clearAllRoadmapCache } from "@/lib/roadmapCache"

export const CURRENT_POLICY_VERSION = "v1.0"

export interface AuthUser {
  id: string
  fullName: string
  email: string
  role: string
  accountType: "registered" | "guest"
}

export interface RegisterPayload {
  fullName?: string
  email?: string
  password?: string
  confirmPassword?: string
  policyAccepted?: boolean
  policyVersion?: string
}

export interface AuthError extends Error {
  status?: number
  retryAfter?: number
}

function generateUniqueId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  const s4 = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1)
  return `${s4()}${s4()}-${s4()}-4${s4().substring(0, 3)}-8${s4().substring(0, 3)}-${s4()}${s4()}${s4()}`
}

function checkClientRateLimit(email: string): AuthError | null {
  const data = storage.auth.getRateLimit(email)
  const now = Date.now()
  if (data.lockedUntil && now < data.lockedUntil) {
    const remainingSec = Math.ceil((data.lockedUntil - now) / 1000)
    const error = new Error(
      `Too many failed login attempts. Please wait ${remainingSec} seconds.`
    ) as AuthError
    error.status = 429
    error.retryAfter = remainingSec
    return error
  }
  return null
}

function recordClientFailure(email: string): { count: number; lockSeconds: number } {
  const now = Date.now()
  const current = storage.auth.getRateLimit(email)
  current.count = (current.count || 0) + 1

  let lockSeconds = 0
  if (current.count >= 5) {
    lockSeconds = 300
  } else if (current.count >= 3) {
    lockSeconds = 30
  }

  if (lockSeconds > 0) {
    current.lockedUntil = now + lockSeconds * 1000
  }

  storage.auth.setRateLimit(email, current)
  return { count: current.count, lockSeconds }
}

function resetClientFailure(email: string): void {
  storage.auth.clearRateLimit(email)
}

export function getAccessToken(): string | null {
  return storage.auth.getAccessToken()
}

export function setAccessToken(token: string | null): void {
  if (token) {
    storage.auth.setAccessToken(token)
  } else {
    storage.auth.clearAccessToken()
  }
}

export function clearAccessToken(): void {
  storage.auth.clearAccessToken()
}

function toPublicUser(user: any): AuthUser | null {
  if (!user) return null
  return {
    id: user.id,
    fullName: user.fullName || user.full_name,
    email: user.email,
    role: user.role || "student",
    accountType: (user.accountType || user.account_type || "registered") as "registered" | "guest",
  }
}

function saveSessionUser(user: any): AuthUser | null {
  const publicUser = toPublicUser(user)
  if (publicUser) {
    storage.auth.setUser(publicUser)
  }
  return publicUser
}

export async function authenticatedFetch(
  url: string,
  options: RequestInit & { _isRetry?: boolean } = {}
): Promise<Response> {
  return apiClient.rawFetch(url, {
    ...options,
    skipAuthRefresh: Boolean(options._isRetry),
  })
}

export async function login(email: string, password: string): Promise<AuthUser | null> {
  const normalizedEmail = String(email || "").trim().toLowerCase()
  const rawPassword = String(password || "")

  if (!normalizedEmail || !rawPassword) {
    throw new Error("Please enter both your email and password.")
  }

  const activeLock = checkClientRateLimit(normalizedEmail)
  if (activeLock) {
    throw activeLock
  }

  let backendAvailable = true

  try {
    const data = await apiClient.post<any>(
      "/api/auth/login",
      { email: normalizedEmail, password: rawPassword },
      { skipAuthRefresh: true, unwrapEnvelope: false }
    )

    resetClientFailure(normalizedEmail)
    const token = data?.accessToken || data?.data?.accessToken
    if (token) {
      setAccessToken(token)
    }
    const user = data?.user || data?.data?.user
    if (user) {
      return saveSessionUser(user)
    }
  } catch (err: any) {
    if (err instanceof ApiError) {
      if (err.status === 429) {
        const retryAfter = err.retryAfter || 30
        const lockErr = new Error(
          err.message || `Locked due to multiple failed attempts. Please wait ${retryAfter} seconds.`
        ) as AuthError
        lockErr.status = 429
        lockErr.retryAfter = retryAfter
        throw lockErr
      }

      if (err.status === 401) {
        recordClientFailure(normalizedEmail)
        const unauthErr = new Error(err.message || "Invalid email or password.") as AuthError
        unauthErr.status = 401
        throw unauthErr
      }

      if (err.status === 0) {
        backendAvailable = false
        console.warn("[AuthService] FastAPI backend is offline. Running strict direct credentials verification.")
      } else {
        throw err
      }
    } else {
      throw err
    }
  }

  if (!backendAvailable) {
    const verifiedUser = verifyMockCredentials(normalizedEmail, rawPassword)
    if (verifiedUser) {
      resetClientFailure(normalizedEmail)
      return saveSessionUser(verifiedUser)
    }

    const { lockSeconds } = recordClientFailure(normalizedEmail)
    if (lockSeconds > 0) {
      const lockErr = new Error(
        `Locked due to multiple failed attempts. Please wait ${lockSeconds} seconds.`
      ) as AuthError
      lockErr.status = 429
      lockErr.retryAfter = lockSeconds
      throw lockErr
    }

    const unauthErr = new Error("Invalid email or password.") as AuthError
    unauthErr.status = 401
    throw unauthErr
  }

  throw new Error(
    "Cannot connect to Authentication server (http://localhost:8000). Please start FastAPI backend."
  )
}

export async function register(userData: RegisterPayload = {}): Promise<AuthUser | null> {
  const fullName = String(userData.fullName || "").trim()
  const normalizedEmail = String(userData.email || "").trim().toLowerCase()
  const password = String(userData.password || "")
  const confirmPassword = String(userData.confirmPassword || "")

  if (!fullName) throw new Error("Please enter your full name.")
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.")
  }
  if (password.length < 8) throw new Error("Password must be at least 8 characters long.")
  if (password !== confirmPassword) {
    throw new Error("Password and Confirm Password do not match.")
  }
  if (!userData.policyAccepted) {
    throw new Error("You must accept the Terms of Service and Shared Knowledge Policy to register.")
  }

  const policyVersion = userData.policyVersion || CURRENT_POLICY_VERSION

  try {
    const data = await apiClient.post<any>(
      "/api/auth/register",
      {
        fullName,
        email: normalizedEmail,
        password,
        confirmPassword,
        policy_accepted: true,
        policy_version: policyVersion,
      },
      { skipAuthRefresh: true, unwrapEnvelope: false }
    )
    const token = data?.accessToken || data?.data?.accessToken
    if (token) {
      setAccessToken(token)
    }
    const user = data?.user || data?.data?.user
    if (user) {
      return saveSessionUser(user)
    }
  } catch (err: any) {
    if (err instanceof ApiError && err.status !== 0) {
      throw err
    }
    console.warn("[AuthService] Backend offline, creating local session:", err?.message)
  }

  return saveSessionUser({
    id: generateUniqueId(),
    fullName,
    email: normalizedEmail,
    role: "student",
    accountType: "registered",
  })
}

export async function loginAsGuest(): Promise<AuthUser | null> {
  try {
    const data = await apiClient.post<any>("/api/auth/guest", undefined, {
      skipAuthRefresh: true,
      unwrapEnvelope: false,
    })
    const token = data?.accessToken || data?.data?.accessToken
    if (token) {
      setAccessToken(token)
    }
    const user = data?.user || data?.data?.user
    if (user) {
      return saveSessionUser(user)
    }
  } catch {}

  return saveSessionUser({
    id: generateUniqueId(),
    fullName: "Guest Student",
    email: "guest@offbyone.demo",
    role: "student",
    accountType: "guest",
  })
}

export async function refreshSession(): Promise<string | null> {
  return refreshAccessToken()
}

export function logout(): void {
  const current = getCurrentUser()
  if (current?.accountType === "guest") {
    clearGuestProgress(current.id)
  }
  storage.auth.clearUser()
  clearAccessToken()
  clearAllRoadmapCache(current?.id)

  apiClient.post("/api/auth/logout", undefined, { skipAuthRefresh: true }).catch(() => {})
}

export function getCurrentUser(): AuthUser | null {
  const user = storage.auth.getUser()
  if (!user || !user.id || !user.fullName) return null
  return toPublicUser(user)
}
