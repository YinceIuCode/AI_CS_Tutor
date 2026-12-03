"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import {
  AlertCircle,
  Compass,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  X,
} from "lucide-react"
import { useAuth } from "@/hooks"
import { cn } from "@/lib/utils"
import { BrandLogo } from "@/components/brand-logo"
import { PolicyConsentCheckbox, PolicyModal } from "@/components/policy-consent"
import { CURRENT_POLICY_VERSION } from "@/services/authService"

export type AuthTab = "login" | "signup"

interface AuthModalProps {
  onClose?: () => void
}

export function AuthModal({ onClose }: AuthModalProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const {
    currentUser,
    isAuthenticated,
    isInitializing,
    isLoading,
    login,
    register,
    loginAsGuest,
  } = useAuth()

  // Read URL query param ?auth=login or ?auth=signup
  const authParam = searchParams.get("auth")
  const isOpen = authParam === "login" || authParam === "signup"
  const activeTab: AuthTab = authParam === "signup" ? "signup" : "login"

  const [showPassword, setShowPassword] = React.useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false)
  const [lockCountdown, setLockCountdown] = React.useState<number>(0)

  // Form controlled state
  const [fullName, setFullName] = React.useState("")
  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [policyAccepted, setPolicyAccepted] = React.useState(false)
  const [policyError, setPolicyError] = React.useState<string | null>(null)
  const [isPolicyModalOpen, setIsPolicyModalOpen] = React.useState(false)

  // Alerts
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [infoMessage, setInfoMessage] = React.useState<string | null>(null)

  // Selected Demo Role
  const [selectedDemoRole, setSelectedDemoRole] = React.useState<string | null>(null)

  // 429 countdown
  React.useEffect(() => {
    if (lockCountdown <= 0) return
    const interval = setInterval(() => {
      setLockCountdown((prev) => {
        if (prev <= 1) {
          setErrorMessage(null)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(interval)
  }, [lockCountdown])

  // Redirect if already authenticated
  React.useEffect(() => {
    if (isOpen && !isInitializing && isAuthenticated) {
      if (currentUser?.role === "admin") {
        router.replace("/admin")
      } else {
        router.replace("/roadmap")
      }
    }
  }, [isOpen, isInitializing, isAuthenticated, currentUser, router])

  // Close modal function
  const handleClose = React.useCallback(() => {
    setErrorMessage(null)
    setInfoMessage(null)
    if (onClose) {
      onClose()
    } else {
      const params = new URLSearchParams(searchParams.toString())
      params.delete("auth")
      const newQuery = params.toString()
      router.replace(newQuery ? `/?${newQuery}` : "/", { scroll: false })
    }
  }, [onClose, router, searchParams])

  React.useEffect(() => {
    if (!isOpen || isPolicyModalOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isOpen, isPolicyModalOpen, handleClose])

  const handleTabSwitch = (nextTab: AuthTab) => {
    setErrorMessage(null)
    setInfoMessage(null)
    setPolicyError(null)
    const params = new URLSearchParams(searchParams.toString())
    params.set("auth", nextTab)
    router.replace(`/?${params.toString()}`, { scroll: false })
  }

  // Quick Fill Demo
  const handleQuickFill = (roleKey: string, demoEmail: string, demoPass: string) => {
    if (activeTab !== "login") {
      handleTabSwitch("login")
    }
    setSelectedDemoRole(roleKey)
    setEmail(demoEmail)
    setPassword(demoPass)
    setErrorMessage(null)
    setInfoMessage(null)
  }

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (lockCountdown > 0) return
    setErrorMessage(null)
    setInfoMessage(null)

    try {
      if (activeTab === "login") {
        const loggedUser = await login(email, password)
        if (loggedUser?.role === "admin") {
          router.push("/admin")
        } else {
          router.push("/roadmap")
        }
      } else {
        if (!policyAccepted) {
          setPolicyError("You must accept the Terms of Service and Shared Knowledge Policy to register.")
          return
        }
        setPolicyError(null)
        await register({
          fullName,
          email,
          password,
          confirmPassword,
          policyAccepted: true,
          policyVersion: CURRENT_POLICY_VERSION,
        })
        router.push("/roadmap")
      }
    } catch (err: unknown) {
      const authErr = err as { status?: number; retryAfter?: number; message?: string }
      if (authErr?.status === 429 || authErr?.retryAfter) {
        const retrySec = Number(authErr.retryAfter) || 30
        setLockCountdown(retrySec)
        setErrorMessage(
          authErr.message ||
            `Locked due to multiple failed attempts. Please wait ${retrySec} seconds.`
        )
      } else {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Authentication failed. Please check your input."
        )
      }
    }
  }

  const handleGuestLogin = async () => {
    setErrorMessage(null)
    setInfoMessage(null)
    try {
      await loginAsGuest()
      router.push("/roadmap")
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not start Guest session."
      )
    }
  }

  const handleForgotPasswordClick = () => {
    setErrorMessage(null)
    setInfoMessage(
      "Password recovery requires Backend and Email Service integration, which is not configured yet."
    )
  }

  if (!isOpen) {
    return null
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
    >
      {/* Modal Content Box (stops propagation when clicked) */}
      <div
        className={cn(
          "w-full max-w-[400px] rounded-xl border p-6 shadow-2xl relative select-none font-sans",
          // Dark Mode: Tokyo Night solid
          "dark:bg-[#111420] dark:border-slate-800 dark:text-[#F8FAFC]",
          // Light Mode: Linear Cool Slate solid
          "bg-[#FFFFFF] border-[#D1D8E3] text-[#111827]"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button X */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          aria-label="Close modal"
        >
          <X className="size-4" />
        </button>

        {/* 1. Header: Logo + Title */}
        <div className="flex items-center gap-3 mb-4 pr-6">
          <BrandLogo size="sm" priority />
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {activeTab === "login" ? "Sign in to OffByOne" : "Create account"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeTab === "login"
                ? "Welcome back. Think again."
                : "Start your structured CS roadmap."}
            </p>
          </div>
        </div>

        <div className="p-1 rounded-lg bg-[#E4E9F2] dark:bg-[#0B0D14] border border-[#D1D8E3] dark:border-slate-800 grid grid-cols-2 gap-1 text-xs font-medium mb-4">
          <button
            type="button"
            onClick={() => handleTabSwitch("login")}
            className={cn(
              "py-1.5 rounded-md transition-all cursor-pointer font-medium text-center",
              activeTab === "login"
                ? "bg-white dark:bg-[#1a1f30] text-slate-900 dark:text-slate-100 shadow-xs font-semibold"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            Log In
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch("signup")}
            className={cn(
              "py-1.5 rounded-md transition-all cursor-pointer font-medium text-center",
              activeTab === "signup"
                ? "bg-white dark:bg-[#1a1f30] text-slate-900 dark:text-slate-100 shadow-xs font-semibold"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            )}
          >
            Sign Up
          </button>
        </div>

        {errorMessage && (
          <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50/90 dark:bg-red-950/30 p-2 text-xs text-red-600 dark:text-red-300">
            <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
            <span className="flex-1 leading-snug">{errorMessage}</span>
          </div>
        )}

        {infoMessage && (
          <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-sky-200 dark:border-sky-900/50 bg-sky-50/90 dark:bg-sky-950/30 p-2 text-xs text-sky-600 dark:text-sky-300">
            <Info className="size-3.5 shrink-0 mt-0.5" />
            <span className="flex-1 leading-snug">{infoMessage}</span>
          </div>
        )}

        {/* 5. Form Input (space-y-2.5) */}
        <form onSubmit={handleSubmit} className="space-y-2.5">
          {/* Full Name (Sign Up only) */}
          {activeTab === "signup" && (
            <div className="space-y-1">
              <label
                htmlFor="modal-fullname"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
              >
                Full Name
              </label>
              <input
                id="modal-fullname"
                type="text"
                required
                disabled={isLoading}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Alex Rivers"
                className="h-9 w-full rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0B0D14] px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#4F46E5] transition-colors"
              />
            </div>
          )}

          {/* Email */}
          <div className="space-y-1">
            <label
              htmlFor="modal-email"
              className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
            >
              Email address
            </label>
            <input
              id="modal-email"
              type="email"
              required
              autoComplete="email"
              disabled={isLoading}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@domain.com"
              className="h-9 w-full rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0B0D14] px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#4F46E5] transition-colors"
            />
          </div>

          {/* Passwords */}
          {activeTab === "login" ? (
            /* Log In: Email & Single Password row with Forgot? */
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="modal-password"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={handleForgotPasswordClick}
                  className="text-[11px] font-medium text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Forgot?
                </button>
              </div>
              <div className="relative">
                <input
                  id="modal-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  disabled={isLoading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-9 w-full rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0B0D14] px-3 pr-9 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#4F46E5] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>
            </div>
          ) : (
            /* Sign Up: Password & Confirm Password side by side in 2 columns */
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="modal-password"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="modal-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    disabled={isLoading}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-9 w-full rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0B0D14] px-2.5 pr-8 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#4F46E5] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex={-1}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="modal-confirm-password"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  Confirm
                </label>
                <div className="relative">
                  <input
                    id="modal-confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    disabled={isLoading}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-9 w-full rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0B0D14] px-2.5 pr-8 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#4F46E5] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    tabIndex={-1}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer"
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                  >
                    {showConfirmPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "signup" && (
            <PolicyConsentCheckbox
              id="modal-policy-consent"
              checked={policyAccepted}
              disabled={isLoading}
              error={policyError}
              onChange={(checked) => {
                setPolicyAccepted(checked)
                if (checked) setPolicyError(null)
              }}
              onOpenPolicy={() => setIsPolicyModalOpen(true)}
            />
          )}

          <button
            type="submit"
            disabled={isLoading || lockCountdown > 0 || (activeTab === "signup" && !policyAccepted)}
            className="w-full h-10 mt-1 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] active:bg-[#3730A3] text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading && <Loader2 className="size-3.5 animate-spin" />}
            {lockCountdown > 0 ? (
              <span className="flex items-center gap-1.5 font-mono text-xs font-medium text-red-200">
                <Lock className="size-3 text-red-400" />
                Locked (Wait {lockCountdown}s...)
              </span>
            ) : (
              <span>{activeTab === "login" ? "Log In" : "Create Account"}</span>
            )}
          </button>
        </form>

        {/* 7. Continue as Guest Link */}
        <div className="text-center pt-2">
          <button
            type="button"
            disabled={isLoading}
            onClick={handleGuestLogin}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <Compass className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
            <span>Continue as Guest</span>
          </button>
        </div>

        {/* 8. Quick Demo Access Bar */}
        <div className="border-t border-[#D1D8E3] dark:border-slate-800 pt-3 mt-3 flex items-center justify-between text-xs font-mono">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Demo:
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleQuickFill("student", "student@offbyone.demo", "Demo1234")}
              className={cn(
                "cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] transition-all",
                selectedDemoRole === "student"
                  ? "border-[#059669] bg-[#E6F4EE] text-[#059669] dark:border-emerald-500/50 dark:bg-emerald-500/20 dark:text-emerald-300 font-bold"
                  : "border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#161a28] text-slate-600 dark:text-slate-400 hover:border-slate-400 dark:hover:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200"
              )}
            >
              Student
            </button>
            <button
              type="button"
              onClick={() => handleQuickFill("tutor", "tutor@offbyone.demo", "Tutor1234")}
              className={cn(
                "cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] transition-all",
                selectedDemoRole === "tutor"
                  ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500/50 dark:bg-indigo-500/20 dark:text-indigo-300 font-bold"
                  : "border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#161a28] text-slate-600 dark:text-slate-400 hover:border-slate-400 dark:hover:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200"
              )}
            >
              Tutor
            </button>
            <button
              type="button"
              onClick={() => handleQuickFill("admin", "admin@offbyone.demo", "Admin1234")}
              className={cn(
                "cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] transition-all",
                selectedDemoRole === "admin"
                  ? "border-[#7C3AED] bg-[#F5F3FF] text-[#7C3AED] dark:border-purple-500/50 dark:bg-purple-500/20 dark:text-purple-300 font-bold"
                  : "border-[#D1D8E3] dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#161a28] text-slate-600 dark:text-slate-400 hover:border-slate-400 dark:hover:border-slate-700 hover:text-slate-900 dark:hover:text-slate-200"
              )}
            >
              Admin
            </button>
          </div>
        </div>
        <PolicyModal open={isPolicyModalOpen} onClose={() => setIsPolicyModalOpen(false)} />
      </div>
    </div>
  )
}
