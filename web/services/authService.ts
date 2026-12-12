import { clearGuestProgress } from "./progressService"
import { ApiError, apiClient, refreshAccessToken } from "./apiClient"
import { storage } from "@/lib/storage"
import { clearAllRoadmapCache } from "@/lib/roadmapCache"

export const CURRENT_POLICY_VERSION = "v1.0"

export interface AuthUser {
  id: string
  fullName: string
  email: string
  role: string
  accountType: "registered" | "guest"
  roadmapOnboardingCompleted?: boolean
  workspaceOnboardingCompleted?: boolean
}

export interface RegisterPayload {
  fullName?: string
  email?: string
  password?: string
  confirmPassword?: string
  policyAccepted?: boolean
  policyVersion?: string
}

export interface RegisterResult {
  user: AuthUser | null
  requiresVerification?: boolean
  email?: string
  resendCooldownSeconds?: number
  message?: string
}

export interface AuthError extends Error {
  status?: number
  retryAfter?: number
  requiresVerification?: boolean
  email?: string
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
    roadmapOnboardingCompleted: Boolean(
      user.roadmapOnboardingCompleted ?? user.roadmap_onboarding_completed ?? false
    ),
    workspaceOnboardingCompleted: Boolean(
      user.workspaceOnboardingCompleted ?? user.workspace_onboarding_completed ?? false
    ),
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

      if (err.status === 403 && (err.data?.details?.requiresVerification || err.data?.requiresVerification)) {
        const verifyErr = new Error(
          err.message || "Your email is not verified yet. Please enter your 6-digit OTP code."
        ) as AuthError
        verifyErr.status = 403
        verifyErr.requiresVerification = true
        verifyErr.email = err.data?.details?.email || normalizedEmail
        throw verifyErr
      }

      if (err.status === 0) {
        throw new Error(
          "Cannot connect to Authentication server. Please ensure the backend service is running."
        )
      }
      throw err
    } else {
      throw err
    }
  }

  throw new Error(
    "Cannot connect to Authentication server. Please ensure the backend service is running."
  )
}

export async function register(userData: RegisterPayload = {}): Promise<RegisterResult> {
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

    const payload = data?.data || data
    if (payload?.requiresVerification) {
      return {
        user: null,
        requiresVerification: true,
        email: payload.email || normalizedEmail,
        resendCooldownSeconds: Number(payload.resendCooldownSeconds) || 60,
        message:
          data?.message ||
          "Verification code sent to your email. Please enter the 6-digit OTP.",
      }
    }

    const token = data?.accessToken || data?.data?.accessToken
    if (token) {
      setAccessToken(token)
    }
    const user = data?.user || data?.data?.user
    if (user) {
      return {
        user: saveSessionUser(user),
        requiresVerification: false,
      }
    }
  } catch (err: any) {
    if (err instanceof ApiError && err.status !== 0) {
      throw err
    }
    throw new Error(
      "Cannot connect to Authentication server. Please ensure the backend service is running."
    )
  }

  throw new Error("Registration failed. Please try again.")
}

export async function verifySignupOtp(email: string, otp: string): Promise<AuthUser | null> {
  const normalizedEmail = String(email || "").trim().toLowerCase()
  const normalizedOtp = String(otp || "").replace(/\D/g, "").slice(0, 6)

  if (!normalizedEmail || normalizedOtp.length !== 6) {
    throw new Error("Please enter the complete 6-digit verification code.")
  }

  try {
    const data = await apiClient.post<any>(
      "/api/auth/verify-otp",
      { email: normalizedEmail, otp: normalizedOtp },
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
    throw new Error(
      "Cannot connect to Authentication server. Please ensure the backend service is running."
    )
  }

  throw new Error("Verification failed. Please try again.")
}

export async function resendOtp(
  email: string,
  purpose: "signup" | "reset" = "signup"
): Promise<{ resendCooldownSeconds: number; message: string }> {
  const normalizedEmail = String(email || "").trim().toLowerCase()
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.")
  }

  try {
    const data = await apiClient.post<any>(
      "/api/auth/resend-otp",
      { email: normalizedEmail, purpose },
      { skipAuthRefresh: true, unwrapEnvelope: false }
    )
    const payload = data?.data || data
    return {
      resendCooldownSeconds: Number(payload?.resendCooldownSeconds) || 60,
      message: data?.message || "A new 6-digit verification code has been sent to your email.",
    }
  } catch (err: any) {
    if (err instanceof ApiError && err.status !== 0) {
      const authErr = new Error(err.message || "Could not resend verification code.") as AuthError
      authErr.status = err.status
      authErr.retryAfter = err.retryAfter || err.data?.details?.retryAfter
      throw authErr
    }
    throw new Error(
      "Cannot connect to Authentication server. Please ensure the backend service is running."
    )
  }
}

export async function requestPasswordReset(
  email: string
): Promise<{ resendCooldownSeconds: number; message: string }> {
  const normalizedEmail = String(email || "").trim().toLowerCase()
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.")
  }

  try {
    const data = await apiClient.post<any>(
      "/api/auth/forgot-password",
      { email: normalizedEmail },
      { skipAuthRefresh: true, unwrapEnvelope: false }
    )
    const payload = data?.data || data
    return {
      resendCooldownSeconds: Number(payload?.resendCooldownSeconds) || 60,
      message: data?.message || "A 6-digit password reset code has been sent to your email.",
    }
  } catch (err: any) {
    if (err instanceof ApiError && err.status !== 0) {
      const authErr = new Error(err.message || "Could not send password reset code.") as AuthError
      authErr.status = err.status
      authErr.retryAfter = err.retryAfter || err.data?.details?.retryAfter
      throw authErr
    }
    throw new Error(
      "Cannot connect to Authentication server. Please ensure the backend service is running."
    )
  }
}

export async function resetPassword(payload: {
  email: string
  otp: string
  newPassword: string
  confirmPassword: string
}): Promise<{ message: string }> {
  const normalizedEmail = String(payload.email || "").trim().toLowerCase()
  const normalizedOtp = String(payload.otp || "").replace(/\D/g, "").slice(0, 6)
  const newPassword = String(payload.newPassword || "")
  const confirmPassword = String(payload.confirmPassword || "")

  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new Error("Please enter a valid email address.")
  }
  if (normalizedOtp.length !== 6) {
    throw new Error("Please enter the complete 6-digit reset code.")
  }
  if (newPassword.length < 8) {
    throw new Error("New password must be at least 8 characters long.")
  }
  if (newPassword !== confirmPassword) {
    throw new Error("New password and confirm password do not match.")
  }

  try {
    const data = await apiClient.post<any>(
      "/api/auth/reset-password",
      {
        email: normalizedEmail,
        otp: normalizedOtp,
        newPassword,
        confirmPassword,
      },
      { skipAuthRefresh: true, unwrapEnvelope: false }
    )
    return {
      message:
        data?.message ||
        "Password reset successfully! You can now log in with your new password.",
    }
  } catch (err: any) {
    if (err instanceof ApiError && err.status !== 0) {
      throw err
    }
    throw new Error(
      "Cannot connect to Authentication server. Please ensure the backend service is running."
    )
  }
}

export function isGuestSessionUser(user: any): boolean {
  if (!user || typeof user !== "object") return false
  if (user.is_guest === true || user.isGuest === true) return true
  const accountType = String(user.accountType || user.account_type || "").trim().toLowerCase()
  if (accountType === "guest") return true
  const email = String(user.email || "").trim().toLowerCase()
  if (
    email === "guest@offbyone.demo" ||
    email.startsWith("guest_") ||
    email.endsWith("@offbyone.local")
  ) {
    return true
  }
  return false
}

export async function loginAsGuest(): Promise<AuthUser | null> {
  throw new Error("Guest login is disabled. Please register with a verified email.")
}

export async function refreshSession(): Promise<string | null> {
  return refreshAccessToken()
}

export function logout(): void {
  const raw = storage.auth.getUser()
  if (raw && isGuestSessionUser(raw)) {
    clearGuestProgress(raw.id)
  }
  storage.auth.clearUser()
  clearAccessToken()
  clearAllRoadmapCache(raw?.id)

  apiClient.post("/api/auth/logout", undefined, { skipAuthRefresh: true }).catch(() => {})
}

export function getCurrentUser(): AuthUser | null {
  const user = storage.auth.getUser()
  if (!user || !user.id || !user.fullName) return null
  if (isGuestSessionUser(user)) {
    clearGuestProgress(user.id)
    storage.auth.clearUser()
    clearAccessToken()
    clearAllRoadmapCache(user.id)
    apiClient.post("/api/auth/logout", undefined, { skipAuthRefresh: true }).catch(() => {})
    return null
  }
  return toPublicUser(user)
}

export async function fetchCurrentUserProfile(): Promise<AuthUser | null> {
  try {
    const data = await apiClient.get<any>("/api/auth/me")
    const rawUser = data?.user || data?.data?.user || null
    if (!rawUser || !rawUser.id) return null
    return saveSessionUser(rawUser)
  } catch {
    return null
  }
}

export async function updateOnboardingStatus(payload: {
  roadmapCompleted?: boolean
  workspaceCompleted?: boolean
}): Promise<AuthUser | null> {
  const res = await apiClient.patch<any>("/api/auth/me/onboarding", payload)
  const rawUser = res?.user || res?.data?.user || null
  if (rawUser && rawUser.id) {
    return saveSessionUser(rawUser)
  }
  return null
}
