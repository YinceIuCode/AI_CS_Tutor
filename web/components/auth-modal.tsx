"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Coins,
  Compass,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  MailCheck,
  RefreshCw,
  X,
} from "lucide-react"
import { useAuth } from "@/hooks"
import { cn } from "@/lib/utils"
import { BrandLogo } from "@/components/brand-logo"
import { PolicyConsentCheckbox, PolicyModal } from "@/components/policy-consent"
import {
  CURRENT_POLICY_VERSION,
  requestPasswordReset,
  resendOtp,
  resetPassword,
} from "@/services/authService"

export type AuthTab = "login" | "signup"
type ModalView = "auth" | "verify-otp" | "forgot-email" | "forgot-reset"

interface AuthModalProps {
  onClose?: () => void
}

function OtpCodeInput({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (next: string) => void
  disabled?: boolean
}) {
  const inputsRef = React.useRef<Array<HTMLInputElement | null>>([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || "")

  const focusIndex = (idx: number) => {
    const clamped = Math.max(0, Math.min(5, idx))
    inputsRef.current[clamped]?.focus()
  }

  const handleChange = (idx: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "")
    if (!cleaned) {
      const next = digits.slice()
      next[idx] = ""
      onChange(next.join(""))
      return
    }
    if (cleaned.length > 1) {
      const pasted = cleaned.slice(0, 6)
      onChange(pasted)
      focusIndex(Math.min(5, pasted.length))
      return
    }
    const next = digits.slice()
    next[idx] = cleaned
    onChange(next.join(""))
    if (idx < 5) {
      focusIndex(idx + 1)
    }
  }

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      e.preventDefault()
      const next = digits.slice()
      next[idx - 1] = ""
      onChange(next.join(""))
      focusIndex(idx - 1)
    } else if (e.key === "ArrowLeft" && idx > 0) {
      e.preventDefault()
      focusIndex(idx - 1)
    } else if (e.key === "ArrowRight" && idx < 5) {
      e.preventDefault()
      focusIndex(idx + 1)
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6)
    if (!pasted) return
    e.preventDefault()
    onChange(pasted)
    focusIndex(Math.min(5, pasted.length))
  }

  return (
    <div className="grid grid-cols-6 gap-2">
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputsRef.current[idx] = el
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? "one-time-code" : "off"}
          maxLength={6}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          aria-label={`OTP digit ${idx + 1}`}
          className={cn(
            "h-11 w-full rounded-lg border text-center font-mono text-lg font-bold tracking-wider transition-colors focus:outline-none",
            "border-[#D1D8E3] bg-[#F8FAFC] text-slate-900 focus:border-[#4F46E5]",
            "dark:border-slate-700 dark:bg-[#0B0D14] dark:text-slate-100 dark:focus:border-[#818CF8]",
            "disabled:opacity-60"
          )}
        />
      ))}
    </div>
  )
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
    verifySignupOtp,
    loginAsGuest,
  } = useAuth()

  const authParam = searchParams.get("auth")
  const isOpen = authParam === "login" || authParam === "signup"
  const activeTab: AuthTab = authParam === "signup" ? "signup" : "login"

  const [view, setView] = React.useState<ModalView>("auth")
  const [showPassword, setShowPassword] = React.useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false)
  const [lockCountdown, setLockCountdown] = React.useState<number>(0)
  const [resendCooldown, setResendCooldown] = React.useState<number>(0)
  const [isActionLoading, setIsActionLoading] = React.useState(false)
  const [isResending, setIsResending] = React.useState(false)

  // Auth form state
  const [fullName, setFullName] = React.useState("")
  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")
  const [policyAccepted, setPolicyAccepted] = React.useState(false)
  const [policyError, setPolicyError] = React.useState<string | null>(null)
  const [isPolicyModalOpen, setIsPolicyModalOpen] = React.useState(false)

  // OTP & Forgot Password state
  const [otpEmail, setOtpEmail] = React.useState("")
  const [otpCode, setOtpCode] = React.useState("")
  const [newPassword, setNewPassword] = React.useState("")
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("")

  // Alerts
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [infoMessage, setInfoMessage] = React.useState<string | null>(null)
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null)

  const busy = isLoading || isActionLoading

  // 429 login lock countdown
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

  // 60s OTP resend cooldown countdown
  React.useEffect(() => {
    if (resendCooldown <= 0) return
    const interval = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(interval)
  }, [resendCooldown])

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

  // Reset sub-view when modal closes
  React.useEffect(() => {
    if (!isOpen) {
      setView("auth")
      setOtpCode("")
      setNewPassword("")
      setConfirmNewPassword("")
      setErrorMessage(null)
      setInfoMessage(null)
      setSuccessMessage(null)
    }
  }, [isOpen])

  const handleClose = React.useCallback(() => {
    setErrorMessage(null)
    setInfoMessage(null)
    setSuccessMessage(null)
    setView("auth")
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

  const clearAlerts = () => {
    setErrorMessage(null)
    setInfoMessage(null)
    setSuccessMessage(null)
    setPolicyError(null)
  }

  const handleTabSwitch = (nextTab: AuthTab) => {
    clearAlerts()
    setView("auth")
    const params = new URLSearchParams(searchParams.toString())
    params.set("auth", nextTab)
    router.replace(`/?${params.toString()}`, { scroll: false })
  }

  // Login / Signup submit
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (lockCountdown > 0 || busy) return
    clearAlerts()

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
          setPolicyError(
            "You must accept the Terms of Service and Shared Knowledge Policy to register."
          )
          return
        }
        const result = await register({
          fullName,
          email,
          password,
          confirmPassword,
          policyAccepted: true,
          policyVersion: CURRENT_POLICY_VERSION,
        })
        if (result?.requiresVerification) {
          setOtpEmail(result.email || email.trim().toLowerCase())
          setOtpCode("")
          setResendCooldown(result.resendCooldownSeconds ?? 60)
          setInfoMessage(
            result.message ||
              "We sent a 6-digit verification code to your email. It expires in 10 minutes."
          )
          setView("verify-otp")
          return
        }
        router.push("/roadmap")
      }
    } catch (err: unknown) {
      const authErr = err as {
        status?: number
        retryAfter?: number
        requiresVerification?: boolean
        email?: string
        message?: string
      }
      if (authErr?.status === 403 && authErr?.requiresVerification) {
        setOtpEmail(authErr.email || email.trim().toLowerCase())
        setOtpCode("")
        setInfoMessage(
          authErr.message ||
            "Your email is not verified yet. Enter your 6-digit OTP code or request a new one."
        )
        setView("verify-otp")
        return
      }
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

  // Verify 6-digit signup OTP
  const handleVerifyOtp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    clearAlerts()

    if (otpCode.length !== 6) {
      setErrorMessage("Please enter all 6 digits of your verification code.")
      return
    }

    try {
      const user = await verifySignupOtp(otpEmail, otpCode)
      if (user?.role === "admin") {
        router.push("/admin")
      } else {
        router.push("/roadmap")
      }
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Verification failed. Please check your 6-digit code."
      )
    }
  }

  // Resend OTP (signup or reset)
  const handleResendOtp = async (purpose: "signup" | "reset") => {
    if (resendCooldown > 0 || isResending || busy) return
    clearAlerts()
    setIsResending(true)
    try {
      const res = await resendOtp(otpEmail, purpose)
      setResendCooldown(res.resendCooldownSeconds || 60)
      setInfoMessage(res.message)
    } catch (err: unknown) {
      const authErr = err as { retryAfter?: number; message?: string }
      if (authErr?.retryAfter) {
        setResendCooldown(Number(authErr.retryAfter))
      }
      setErrorMessage(
        err instanceof Error ? err.message : "Could not resend verification code."
      )
    } finally {
      setIsResending(false)
    }
  }

  // Forgot Password Step 1: request 6-digit reset OTP
  const handleForgotPasswordRequest = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    clearAlerts()

    const targetEmail = (otpEmail || email).trim().toLowerCase()
    if (!targetEmail || !targetEmail.includes("@")) {
      setErrorMessage("Please enter a valid email address.")
      return
    }

    setIsActionLoading(true)
    try {
      const res = await requestPasswordReset(targetEmail)
      setOtpEmail(targetEmail)
      setEmail(targetEmail)
      setOtpCode("")
      setNewPassword("")
      setConfirmNewPassword("")
      setResendCooldown(res.resendCooldownSeconds || 60)
      setInfoMessage(res.message)
      setView("forgot-reset")
    } catch (err: unknown) {
      const authErr = err as { retryAfter?: number; message?: string }
      if (authErr?.retryAfter) {
        setResendCooldown(Number(authErr.retryAfter))
      }
      setErrorMessage(
        err instanceof Error ? err.message : "Could not send password reset code."
      )
    } finally {
      setIsActionLoading(false)
    }
  }

  // Forgot Password Step 2: verify OTP + set new password
  const handleResetPasswordSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    clearAlerts()

    if (otpCode.length !== 6) {
      setErrorMessage("Please enter all 6 digits of your reset code.")
      return
    }
    if (newPassword.length < 8) {
      setErrorMessage("New password must be at least 8 characters long.")
      return
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage("New password and confirm password do not match.")
      return
    }

    setIsActionLoading(true)
    try {
      const res = await resetPassword({
        email: otpEmail,
        otp: otpCode,
        newPassword,
        confirmPassword: confirmNewPassword,
      })
      setPassword("")
      setOtpCode("")
      setNewPassword("")
      setConfirmNewPassword("")
      setEmail(otpEmail)
      setView("auth")
      const params = new URLSearchParams(searchParams.toString())
      params.set("auth", "login")
      router.replace(`/?${params.toString()}`, { scroll: false })
      setSuccessMessage(
        res.message ||
          "Password updated successfully! You can now sign in with your new password."
      )
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not reset password."
      )
    } finally {
      setIsActionLoading(false)
    }
  }

  const handleGuestLogin = async () => {
    clearAlerts()
    try {
      await loginAsGuest()
      router.push("/roadmap")
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not start Guest session."
      )
    }
  }

  if (!isOpen) {
    return null
  }

  const modalHeading =
    view === "verify-otp"
      ? "Verify your email"
      : view === "forgot-email"
      ? "Forgot password?"
      : view === "forgot-reset"
      ? "Set new password"
      : activeTab === "login"
      ? "Sign in to OffByOne"
      : "Create account"

  const modalSubtitle =
    view === "verify-otp"
      ? "Enter the 6-digit OTP sent to your inbox."
      : view === "forgot-email"
      ? "We will email you a 6-digit reset code."
      : view === "forgot-reset"
      ? "Enter your 6-digit code and choose a new password."
      : activeTab === "login"
      ? "Welcome back. Think again."
      : "Start your structured learning roadmap."

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={cn(
          "relative w-full max-w-[400px] select-none rounded-xl border p-6 font-sans shadow-2xl",
          "dark:border-slate-800 dark:bg-[#111420] dark:text-[#F8FAFC]",
          "border-[#D1D8E3] bg-[#FFFFFF] text-[#111827]"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button X */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800/80 dark:hover:text-slate-200"
          aria-label="Close modal"
        >
          <X className="size-4" />
        </button>

        {/* Header: Logo + Title */}
        <div className="mb-4 flex items-center gap-3 pr-6">
          <BrandLogo size="sm" priority />
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {modalHeading}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {modalSubtitle}
            </p>
          </div>
        </div>

        {/* Tab Switcher (only in main auth view) */}
        {view === "auth" && (
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-[#D1D8E3] bg-[#E4E9F2] p-1 text-xs font-medium dark:border-slate-800 dark:bg-[#0B0D14]">
            <button
              type="button"
              onClick={() => handleTabSwitch("login")}
              className={cn(
                "cursor-pointer rounded-md py-1.5 text-center font-medium transition-all",
                activeTab === "login"
                  ? "bg-white font-semibold text-slate-900 shadow-xs dark:bg-[#1a1f30] dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch("signup")}
              className={cn(
                "cursor-pointer rounded-md py-1.5 text-center font-medium transition-all",
                activeTab === "signup"
                  ? "bg-white font-semibold text-slate-900 shadow-xs dark:bg-[#1a1f30] dark:text-slate-100"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              )}
            >
              Sign Up
            </button>
          </div>
        )}

        {/* Alerts */}
        {errorMessage && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/90 p-2.5 text-xs text-red-600 dark:border-red-900/50 dark:bg-red-950/35 dark:text-red-300">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span className="flex-1 leading-snug">{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 p-2.5 text-xs text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
            <span className="flex-1 leading-snug">{successMessage}</span>
          </div>
        )}

        {infoMessage && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/90 p-2.5 text-xs text-sky-700 dark:border-sky-900/50 dark:bg-sky-950/35 dark:text-sky-300">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            <span className="flex-1 leading-snug">{infoMessage}</span>
          </div>
        )}

        {/* VIEW 1: VERIFY SIGNUP OTP */}
        {view === "verify-otp" && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="flex items-center gap-2.5 rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-xs text-slate-700 dark:border-indigo-500/25 dark:bg-indigo-500/10 dark:text-slate-200">
              <MailCheck className="size-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <div className="min-w-0 leading-snug">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Verification code sent to
                </span>
                <span className="block truncate font-mono text-xs font-semibold">
                  {otpEmail}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                6-Digit OTP Code
              </label>
              <OtpCodeInput
                value={otpCode}
                onChange={setOtpCode}
                disabled={busy}
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Code expires in 10 minutes. Check your spam folder if needed.
              </p>
            </div>

            <button
              type="submit"
              disabled={busy || otpCode.length !== 6}
              className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#4338CA] active:bg-[#3730A3] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              <span>{busy ? "Verifying..." : "Verify & Activate Account"}</span>
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearAlerts()
                  setView("auth")
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <ArrowLeft className="size-3.5" />
                <span>Back</span>
              </button>

              <button
                type="button"
                disabled={resendCooldown > 0 || isResending || busy}
                onClick={() => handleResendOtp("signup")}
                className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-[#4F46E5] transition-colors hover:text-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                <RefreshCw className={cn("size-3", isResending && "animate-spin")} />
                <span>
                  {isResending
                    ? "Sending..."
                    : resendCooldown > 0
                    ? `Resend in ${resendCooldown}s`
                    : "Resend code"}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* VIEW 2: FORGOT PASSWORD - ENTER EMAIL */}
        {view === "forgot-email" && (
          <form onSubmit={handleForgotPasswordRequest} className="space-y-3.5">
            <div className="space-y-1">
              <label
                htmlFor="forgot-email-input"
                className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
              >
                Registered Email Address
              </label>
              <input
                id="forgot-email-input"
                type="email"
                required
                autoComplete="email"
                disabled={busy}
                value={otpEmail}
                onChange={(e) => setOtpEmail(e.target.value)}
                placeholder="name@domain.com"
                className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#4F46E5]"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !otpEmail.trim()}
              className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#4338CA] active:bg-[#3730A3] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <KeyRound className="size-3.5" />
              )}
              <span>{busy ? "Sending code..." : "Send 6-Digit Reset Code"}</span>
            </button>

            <div className="pt-1 text-center">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearAlerts()
                  setView("auth")
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <ArrowLeft className="size-3.5" />
                <span>Back to Log In</span>
              </button>
            </div>
          </form>
        )}

        {/* VIEW 3: FORGOT PASSWORD - ENTER OTP + NEW PASSWORD */}
        {view === "forgot-reset" && (
          <form onSubmit={handleResetPasswordSubmit} className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-xs text-slate-700 dark:border-indigo-500/25 dark:bg-indigo-500/10 dark:text-slate-200">
              <span className="truncate font-mono text-[11px] font-semibold">
                {otpEmail}
              </span>
              <button
                type="button"
                disabled={resendCooldown > 0 || isResending || busy}
                onClick={() => handleResendOtp("reset")}
                className="shrink-0 cursor-pointer text-[11px] font-semibold text-[#4F46E5] hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-indigo-400"
              >
                {isResending
                  ? "Sending..."
                  : resendCooldown > 0
                  ? `Resend (${resendCooldown}s)`
                  : "Resend"}
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                6-Digit Reset Code
              </label>
              <OtpCodeInput
                value={otpCode}
                onChange={setOtpCode}
                disabled={busy}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="reset-new-password"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="reset-new-password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    disabled={busy}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-2.5 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex={-1}
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  Confirm
                </label>
                <div className="relative">
                  <input
                    id="reset-confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    disabled={busy}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="••••••••"
                    className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-2.5 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    tabIndex={-1}
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="size-3.5" />
                    ) : (
                      <Eye className="size-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || otpCode.length !== 6 || newPassword.length < 8}
              className="mt-1 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#4338CA] active:bg-[#3730A3] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy && <Loader2 className="size-3.5 animate-spin" />}
              <span>{busy ? "Updating password..." : "Reset Password"}</span>
            </button>

            <div className="pt-1 text-center">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearAlerts()
                  setView("auth")
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <ArrowLeft className="size-3.5" />
                <span>Back to Log In</span>
              </button>
            </div>
          </form>
        )}

        {/* VIEW 0: MAIN LOGIN / SIGNUP FORM */}
        {view === "auth" && (
          <>
            {activeTab === "signup" && (
              <div className="mb-2.5 flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-50/90 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                <Coins className="size-3.5 shrink-0 text-amber-500 dark:text-amber-400" />
                <span>Sign up to receive +5 Starter Hint Tokens</span>
              </div>
            )}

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
                    disabled={busy}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Rivers"
                    className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#4F46E5]"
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
                  disabled={busy}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@domain.com"
                  className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#4F46E5]"
                />
              </div>

              {/* Passwords */}
              {activeTab === "login" ? (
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
                      disabled={busy}
                      onClick={() => {
                        clearAlerts()
                        setOtpEmail(email.trim().toLowerCase())
                        setView("forgot-email")
                      }}
                      className="cursor-pointer text-[11px] font-medium text-[#4F46E5] transition-colors hover:text-[#4338CA] hover:underline dark:text-indigo-400 dark:hover:text-indigo-300"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="modal-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      disabled={busy}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#4F46E5]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      tabIndex={-1}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-slate-400 transition-colors hover:text-slate-600 dark:hover:text-slate-300"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </button>
                  </div>
                </div>
              ) : (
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
                        disabled={busy}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-2.5 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#4F46E5]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        tabIndex={-1}
                        className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-slate-400 transition-colors hover:text-slate-600 dark:hover:text-slate-300"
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
                        disabled={busy}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="h-9 w-full rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] px-2.5 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#4F46E5] focus:outline-none dark:border-slate-800 dark:bg-[#0B0D14] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#4F46E5]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        tabIndex={-1}
                        className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-slate-400 transition-colors hover:text-slate-600 dark:hover:text-slate-300"
                        aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="size-3.5" />
                        ) : (
                          <Eye className="size-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "signup" && (
                <PolicyConsentCheckbox
                  id="modal-policy-consent"
                  checked={policyAccepted}
                  disabled={busy}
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
                disabled={busy || lockCountdown > 0 || (activeTab === "signup" && !policyAccepted)}
                className="mt-1 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#4338CA] active:bg-[#3730A3] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy && <Loader2 className="size-3.5 animate-spin" />}
                {lockCountdown > 0 ? (
                  <span className="flex items-center gap-1.5 font-mono text-xs font-medium text-red-200">
                    <Lock className="size-3 text-red-400" />
                    Locked (Wait {lockCountdown}s...)
                  </span>
                ) : (
                  <span>
                    {busy
                      ? activeTab === "login"
                        ? "Signing in..."
                        : "Creating account..."
                      : activeTab === "login"
                      ? "Log In"
                      : "Create Account"}
                  </span>
                )}
              </button>
            </form>

            {/* Continue as Guest Link */}
            <div className="pt-2 text-center">
              <button
                type="button"
                disabled={busy}
                onClick={handleGuestLogin}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <Compass className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                <span>Continue as Guest</span>
              </button>
            </div>
          </>
        )}

        <PolicyModal open={isPolicyModalOpen} onClose={() => setIsPolicyModalOpen(false)} />
      </div>
    </div>
  )
}
