"use client"

import * as React from "react"
import { authService } from "@/services"

/**
 * @typedef {Object} AuthUser
 * @property {string} id
 * @property {string} fullName
 * @property {string} email
 * @property {string} role
 * @property {"registered" | "guest"} accountType
 * @property {boolean} [roadmapOnboardingCompleted]
 * @property {boolean} [workspaceOnboardingCompleted]
 */

/**
 * @typedef {Object} RegisterPayload
 * @property {string} fullName
 * @property {string} email
 * @property {string} password
 * @property {string} confirmPassword
 * @property {boolean} [policyAccepted]
 * @property {string} [policyVersion]
 */

/**
 * @typedef {Object} AuthContextValue
 * @property {AuthUser | null} currentUser
 * @property {boolean} isAuthenticated
 * @property {boolean} isInitializing
 * @property {boolean} isLoading
 * @property {boolean} isSwitchingRole
 * @property {React.Dispatch<React.SetStateAction<boolean>>} setIsSwitchingRole
 * @property {(email: string, password: string) => Promise<AuthUser>} login
 * @property {(userData: RegisterPayload) => Promise<import("@/services/authService").RegisterResult>} register
 * @property {(email: string, otp: string) => Promise<AuthUser>} verifySignupOtp
 * @property {() => Promise<AuthUser>} loginAsGuest
 * @property {() => void} logout
 * @property {(payload: { roadmapCompleted?: boolean; workspaceCompleted?: boolean }) => Promise<void>} updateOnboarding
 */

/** @type {React.Context<AuthContextValue | null>} */
export const AuthContext = React.createContext(null)

export function AuthProvider({ children }) {
  /** @type {[AuthUser | null, React.Dispatch<React.SetStateAction<AuthUser | null>>]} */
  const [currentUser, setCurrentUser] = React.useState(null)
  const [isInitializing, setIsInitializing] = React.useState(true)
  const [isLoading, setIsLoading] = React.useState(false)
  const [isSwitchingRole, setIsSwitchingRole] = React.useState(false)

  // Restore active session on initial mount (auto-purges legacy guest sessions)
  React.useEffect(() => {
    const rawUser =
      typeof window !== "undefined"
        ? (() => {
            try {
              const raw = window.localStorage.getItem("algopath_auth_user")
              return raw ? JSON.parse(raw) : null
            } catch {
              return null
            }
          })()
        : null
    const wasLegacyGuest = authService.isGuestSessionUser(rawUser)
    const restoredUser = authService.getCurrentUser()
    setCurrentUser(restoredUser)
    setIsInitializing(false)
    if (wasLegacyGuest && typeof window !== "undefined") {
      const path = window.location.pathname
      if (path !== "/" && path !== "/landing") {
        window.location.replace("/?auth=login")
      }
      return
    }
    if (restoredUser) {
      authService
        .fetchCurrentUserProfile()
        .then((freshUser) => {
          if (freshUser) {
            setCurrentUser(freshUser)
          }
        })
        .catch(() => {})
    }
  }, [])

  const login = React.useCallback(async (email, password) => {
    setIsLoading(true)
    try {
      const user = await authService.login(email, password)
      setCurrentUser(user)
      return user
    } finally {
      setIsLoading(false)
    }
  }, [])

  const register = React.useCallback(async (userData) => {
    setIsLoading(true)
    try {
      const result = await authService.register(userData)
      if (result?.user) {
        setCurrentUser(result.user)
      }
      return result
    } finally {
      setIsLoading(false)
    }
  }, [])

  const verifySignupOtp = React.useCallback(async (email, otp) => {
    setIsLoading(true)
    try {
      const user = await authService.verifySignupOtp(email, otp)
      setCurrentUser(user)
      return user
    } finally {
      setIsLoading(false)
    }
  }, [])

  const loginAsGuest = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const guestUser = await authService.loginAsGuest()
      setCurrentUser(guestUser)
      return guestUser
    } finally {
      setIsLoading(false)
    }
  }, [])

  const logout = React.useCallback(() => {
    authService.logout()
    setCurrentUser(null)
  }, [])

  const updateOnboarding = React.useCallback(async (payload) => {
    setCurrentUser((prev) => {
      if (!prev) return prev
      const next = {
        ...prev,
        ...(payload.roadmapCompleted !== undefined
          ? { roadmapOnboardingCompleted: Boolean(payload.roadmapCompleted) }
          : {}),
        ...(payload.workspaceCompleted !== undefined
          ? { workspaceOnboardingCompleted: Boolean(payload.workspaceCompleted) }
          : {}),
      }
      try {
        window.localStorage.setItem("algopath_auth_user", JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
    try {
      const synced = await authService.updateOnboardingStatus(payload)
      if (synced) {
        setCurrentUser(synced)
      }
    } catch {
      // keep optimistic local state
    }
  }, [])

  const value = React.useMemo(
    () => ({
      currentUser,
      isAuthenticated: Boolean(currentUser),
      isInitializing,
      isLoading,
      isSwitchingRole,
      setIsSwitchingRole,
      login,
      register,
      verifySignupOtp,
      loginAsGuest,
      logout,
      updateOnboarding,
    }),
    [
      currentUser,
      isInitializing,
      isLoading,
      isSwitchingRole,
      setIsSwitchingRole,
      login,
      register,
      verifySignupOtp,
      loginAsGuest,
      logout,
      updateOnboarding,
    ]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
