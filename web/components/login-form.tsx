"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Compass,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Terminal,
} from "lucide-react"
import { useAuth } from "@/hooks"
import { cn } from "@/lib/utils"
import { BrandLogo } from "@/components/brand-logo"
import { ThemeToggleButton } from "@/components/theme-toggle-button"

/**
 * Navigation routes for Login / Signup flow.
 */
export const AUTH_LINKS = {
  backToHome: "/",
  forgotPassword: "/auth/forgot-password",
  afterLoginRedirect: "/roadmap",
  afterSignupRedirect: "/roadmap",
  continueAsGuest: "/roadmap",
} as const

export type AuthTab = "login" | "signup"

interface LoginFormProps extends React.ComponentProps<"div"> {
  defaultTab?: AuthTab
}

export function LoginForm({
  className,
  defaultTab = "login",
  ...props
}: LoginFormProps) {
  const router = useRouter()
  const {
    currentUser,
    isAuthenticated,
    isInitializing,
    isLoading,
    login,
    register,
    loginAsGuest,
  } = useAuth()

  const [activeTab, setActiveTab] = React.useState<AuthTab>(defaultTab)
  const [showPassword, setShowPassword] = React.useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false)
  const [lockCountdown, setLockCountdown] = React.useState<number>(0)

  // Controlled form state
  const [fullName, setFullName] = React.useState("")
  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [confirmPassword, setConfirmPassword] = React.useState("")

  // Error & Info feedback messages
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)
  const [infoMessage, setInfoMessage] = React.useState<string | null>(null)

  // Demo role selection tracker
  const [selectedDemoRole, setSelectedDemoRole] = React.useState<string | null>(null)

  // Countdown timer for 429 Rate Limiting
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
    if (!isInitializing && isAuthenticated) {
      if (currentUser?.role === "admin") {
        router.replace("/admin")
      } else {
        router.replace(AUTH_LINKS.afterLoginRedirect)
      }
    }
  }, [isInitializing, isAuthenticated, currentUser, router])

  const handleTabSwitch = (nextTab: AuthTab) => {
    setActiveTab(nextTab)
    setErrorMessage(null)
    setInfoMessage(null)
  }

  const handleQuickFill = (roleKey: string, demoEmail: string, demoPass: string) => {
    setActiveTab("login")
    setSelectedDemoRole(roleKey)
    setEmail(demoEmail)
    setPassword(demoPass)
    setErrorMessage(null)
    setInfoMessage(null)
  }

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
          router.push(AUTH_LINKS.afterLoginRedirect)
        }
      } else {
        await register({
          fullName,
          email,
          password,
          confirmPassword,
        })
        router.push(AUTH_LINKS.afterSignupRedirect)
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
      router.push(AUTH_LINKS.continueAsGuest)
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not start Guest session."
      )
    }
  }

  const handleSocialClick = (provider: string) => {
    setErrorMessage(null)
    setInfoMessage(`${provider} authentication is coming soon. Please use Demo accounts or Continue as Guest.`)
  }

  const handleForgotPasswordClick = () => {
    setErrorMessage(null)
    setInfoMessage(
      "Password recovery requires Backend and Email Service integration, which is not configured yet."
    )
  }

  return (
    <div
      className={cn(
        "h-screen w-screen flex flex-col overflow-hidden font-mono select-none",
        "bg-[#EEF1F6] dark:bg-[#0B0D14] text-[#0F172A] dark:text-[#F8FAFC]",
        className
      )}
      {...props}
    >
      {/* ==================================================================== */}
      {/* 1. THANH TRẠNG THÁI TRÊN CÙNG (TOP ARCHITECTURAL BAR)               */}
      {/* ==================================================================== */}
      <header className="h-12 border-b-2 border-[#CBD5E1] dark:border-[#1E293B] bg-white dark:bg-[#0E111A] px-4 sm:px-6 flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-3">
          <Link
            href={AUTH_LINKS.backToHome}
            className="inline-flex items-center transition-opacity hover:opacity-80"
            title="Return to Home"
          >
            <BrandLogo size="md" priority />
          </Link>
          <div className="hidden sm:block h-4 w-[2px] bg-[#CBD5E1] dark:bg-[#1E293B]" />
          <span className="hidden sm:inline font-mono text-[11px] font-bold text-[#475569] dark:text-[#94A3B8] tracking-wider">
            // CS101-CS102 • C++17 SANDBOX
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={AUTH_LINKS.backToHome}
            className="inline-flex h-8 items-center gap-1.5 border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] px-2.5 font-mono text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none transition-all"
          >
            <ArrowLeft className="size-3.5" />
            <span>HOME</span>
          </Link>

          <ThemeToggleButton className="size-8 rounded-none border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#F8FAFC] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none transition-all" />
        </div>
      </header>

      {/* ==================================================================== */}
      {/* 2. VÙNG THÂN CHÍNH (ARCHITECTURAL GRID SHELL)                        */}
      {/* ==================================================================== */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
        {/* ================================================================== */}
        {/* CỘT TRÁI (58% / 7 cols): MEMORY BUFFER & OFF-BY-ONE VISUALIZER       */}
        {/* ================================================================== */}
        <div className="hidden lg:flex lg:col-span-7 flex-col justify-between p-8 xl:p-10 border-r-2 border-[#CBD5E1] dark:border-[#1E293B] overflow-hidden bg-[#EEF1F6] dark:bg-[#0B0D14]">
          {/* Header & Editorial Typography */}
          <div className="space-y-3 shrink-0">
            <div>
              <span className="inline-block bg-[#4F46E5] text-white px-2 py-0.5 font-mono text-[11px] font-bold tracking-widest uppercase">
                [ INDEX_OUT_OF_BOUNDS ]
              </span>
            </div>
            <h1 className="text-3xl xl:text-4xl font-extrabold tracking-tight font-sans text-[#0F172A] dark:text-[#F8FAFC] leading-tight">
              Almost right.{" "}
              <span className="text-[#4F46E5] dark:text-[#6366F1]">Think again.</span>
            </h1>
            <p className="text-xs xl:text-sm font-sans text-[#475569] dark:text-[#94A3B8] max-w-lg leading-relaxed">
              Debug real off-by-one errors across memory buffers and algorithm bounds with Socratic AI companion Zero.
            </p>
          </div>

          {/* Central Visualizer: 6 Memory Blocks [0..4] + [5 SEGFAULT] */}
          <div className="my-auto py-4 space-y-4 max-w-[580px]">
            {/* Visualizer Header Bar */}
            <div className="flex items-center justify-between border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] px-3 py-1.5 text-xs font-bold font-mono">
              <span className="text-[#0F172A] dark:text-[#F8FAFC]">
                std::vector&lt;int&gt; arr = &#123; 12, 24, 37, 48, 64 &#125;; // size = 5
              </span>
              <span className="text-[#4F46E5] dark:text-[#6366F1]">C++17 MEMORY MAP</span>
            </div>

            {/* 6 Memory Blocks Grid */}
            <div className="grid grid-cols-6 gap-2">
              {/* Valid Block 0 */}
              <div className="flex flex-col items-center">
                <div className="w-full h-16 border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] flex items-center justify-center font-mono font-bold text-base text-[#0F172A] dark:text-[#F8FAFC] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155]">
                  12
                </div>
                <div className="mt-1.5 text-center font-mono">
                  <div className="text-[11px] font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                    [0]
                  </div>
                  <div className="text-[9px] text-[#64748B] dark:text-slate-500">
                    0x00
                  </div>
                </div>
              </div>

              {/* Valid Block 1 */}
              <div className="flex flex-col items-center">
                <div className="w-full h-16 border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] flex items-center justify-center font-mono font-bold text-base text-[#0F172A] dark:text-[#F8FAFC] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155]">
                  24
                </div>
                <div className="mt-1.5 text-center font-mono">
                  <div className="text-[11px] font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                    [1]
                  </div>
                  <div className="text-[9px] text-[#64748B] dark:text-slate-500">
                    0x04
                  </div>
                </div>
              </div>

              {/* Valid Block 2 */}
              <div className="flex flex-col items-center">
                <div className="w-full h-16 border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] flex items-center justify-center font-mono font-bold text-base text-[#0F172A] dark:text-[#F8FAFC] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155]">
                  37
                </div>
                <div className="mt-1.5 text-center font-mono">
                  <div className="text-[11px] font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                    [2]
                  </div>
                  <div className="text-[9px] text-[#64748B] dark:text-slate-500">
                    0x08
                  </div>
                </div>
              </div>

              {/* Valid Block 3 */}
              <div className="flex flex-col items-center">
                <div className="w-full h-16 border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] flex items-center justify-center font-mono font-bold text-base text-[#0F172A] dark:text-[#F8FAFC] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155]">
                  48
                </div>
                <div className="mt-1.5 text-center font-mono">
                  <div className="text-[11px] font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                    [3]
                  </div>
                  <div className="text-[9px] text-[#64748B] dark:text-slate-500">
                    0x0C
                  </div>
                </div>
              </div>

              {/* Valid Block 4 (Boundary) */}
              <div className="flex flex-col items-center">
                <div className="w-full h-16 border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] flex items-center justify-center font-mono font-bold text-base text-[#0F172A] dark:text-[#F8FAFC] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155]">
                  64
                </div>
                <div className="mt-1.5 text-center font-mono">
                  <div className="text-[11px] font-bold text-[#059669] dark:text-emerald-400">
                    [4] LAST
                  </div>
                  <div className="text-[9px] text-[#64748B] dark:text-slate-500">
                    0x10
                  </div>
                </div>
              </div>

              {/* Invalid Block 5 (Off-by-One Leak) */}
              <div className="flex flex-col items-center relative">
                <div className="w-full h-16 border-2 border-dashed border-[#EF4444] bg-red-500/15 flex items-center justify-center font-mono font-extrabold text-base text-[#EF4444] shadow-[2px_2px_0px_#EF4444]">
                  ???
                </div>
                <div className="mt-1.5 text-center font-mono">
                  <div className="text-[11px] font-extrabold text-[#EF4444]">
                    [5] LEAK
                  </div>
                  <div className="text-[9px] text-[#EF4444] font-semibold">
                    0x14
                  </div>
                </div>
              </div>
            </div>

            {/* Error Marker Callout */}
            <div className="flex items-center gap-2 border-2 border-[#EF4444] bg-red-50 dark:bg-red-950/40 p-2 text-xs font-mono text-[#EF4444]">
              <AlertTriangle className="size-4 shrink-0" />
              <span className="font-bold">
                SEGFAULT: Loop condition &apos;i &lt;= arr.size()&apos; executes when i == 5
              </span>
            </div>

            {/* Zero Socratic Neo-Brutalist Note */}
            <div className="border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] p-3 shadow-[4px_4px_0px_#4F46E5] text-xs font-mono space-y-1">
              <div className="flex items-center gap-2 font-bold text-[#4F46E5] dark:text-[#6366F1]">
                <Terminal className="size-3.5" />
                <span>ZERO &gt; Socratic Check</span>
              </div>
              <p className="text-[#334155] dark:text-[#CBD5E1] font-sans">
                Valid indices end strictly at <span className="font-mono font-bold text-[#0F172A] dark:text-white">n - 1</span>. Accessing <code className="font-mono text-[#EF4444] bg-red-100 dark:bg-red-950/60 px-1 py-0.5">arr[5]</code> reads unallocated memory outside the buffer boundary.
              </p>
            </div>
          </div>

          {/* Footer Stats: 3 Badges */}
          <div className="grid grid-cols-3 border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] text-center font-mono text-xs font-bold divide-x-2 divide-[#0F172A] dark:divide-[#334155] shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155] shrink-0">
            <div className="py-2 text-[#0F172A] dark:text-[#F8FAFC]">10 MODULES</div>
            <div className="py-2 text-[#0F172A] dark:text-[#F8FAFC]">30 TASKS</div>
            <div className="py-2 text-[#4F46E5] dark:text-[#6366F1]">ZERO-SPOILER AI</div>
          </div>
        </div>

        {/* ================================================================== */}
        {/* CỘT PHẢI (42% / 5 cols): NEO-BRUTALIST AUTH CARD                     */}
        {/* ================================================================== */}
        <div className="lg:col-span-5 flex flex-col justify-center items-center p-4 sm:p-6 xl:p-8 overflow-y-auto lg:overflow-hidden bg-[#EEF1F6] dark:bg-[#0B0D14]">
          <div className="w-full max-w-[400px] border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] p-5 sm:p-6 shadow-[6px_6px_0px_#0F172A] dark:shadow-[6px_6px_0px_#4F46E5] space-y-4">
            {/* Header Form */}
            <div className="space-y-1">
              <h2 className="text-xl sm:text-2xl font-black font-sans tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                {activeTab === "login" ? "AUTHENTICATE" : "REGISTER ACCOUNT"}
              </h2>
              <p className="text-xs font-sans text-[#475569] dark:text-[#94A3B8]">
                {activeTab === "login"
                  ? "Enter your credentials to access the C++ sandbox."
                  : "Create an account to start your structured roadmap."}
              </p>
            </div>

            {/* Segmented Neo-Brutalist Toggle */}
            <div className="grid grid-cols-2 border-2 border-[#0F172A] dark:border-[#334155] font-mono text-xs font-bold divide-x-2 divide-[#0F172A] dark:divide-[#334155]">
              <button
                type="button"
                onClick={() => handleTabSwitch("login")}
                className={cn(
                  "py-2 cursor-pointer transition-colors text-center uppercase tracking-wider",
                  activeTab === "login"
                    ? "bg-[#4F46E5] text-white"
                    : "bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#94A3B8] hover:bg-slate-100 dark:hover:bg-slate-800"
                )}
              >
                LOG IN
              </button>
              <button
                type="button"
                onClick={() => handleTabSwitch("signup")}
                className={cn(
                  "py-2 cursor-pointer transition-colors text-center uppercase tracking-wider",
                  activeTab === "signup"
                    ? "bg-[#4F46E5] text-white"
                    : "bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#94A3B8] hover:bg-slate-100 dark:hover:bg-slate-800"
                )}
              >
                SIGN UP
              </button>
            </div>

            {/* Feedback Alerts */}
            {errorMessage && (
              <div className="border-2 border-red-500 bg-red-50 dark:bg-red-950/40 p-2.5 text-xs font-mono text-red-600 dark:text-red-300 flex items-start gap-2">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <span className="flex-1 leading-snug">{errorMessage}</span>
              </div>
            )}

            {infoMessage && (
              <div className="border-2 border-sky-500 bg-sky-50 dark:bg-sky-950/40 p-2.5 text-xs font-mono text-sky-600 dark:text-sky-300 flex items-start gap-2">
                <Info className="size-4 shrink-0 mt-0.5" />
                <span className="flex-1 leading-snug">{infoMessage}</span>
              </div>
            )}

            {/* Form Fields */}
            <form onSubmit={handleSubmit} className="space-y-3 font-mono">
              {/* Full Name (Sign Up only) */}
              {activeTab === "signup" && (
                <div className="space-y-1">
                  <label
                    htmlFor="neo-fullname"
                    className="block text-[11px] font-bold tracking-wider text-[#0F172A] dark:text-[#CBD5E1] uppercase"
                  >
                    FULL NAME
                  </label>
                  <input
                    id="neo-fullname"
                    type="text"
                    required
                    disabled={isLoading}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Rivers"
                    className="h-9 sm:h-10 w-full border-2 border-[#0F172A] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B0D14] px-3 font-sans text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                  />
                </div>
              )}

              {/* Email */}
              <div className="space-y-1">
                <label
                  htmlFor="neo-email"
                  className="block text-[11px] font-bold tracking-wider text-[#0F172A] dark:text-[#CBD5E1] uppercase"
                >
                  EMAIL ADDRESS
                </label>
                <input
                  id="neo-email"
                  type="email"
                  required
                  autoComplete="email"
                  disabled={isLoading}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@domain.com"
                  className="h-9 sm:h-10 w-full border-2 border-[#0F172A] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B0D14] px-3 font-sans text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                />
              </div>

              {/* Passwords */}
              {activeTab === "login" ? (
                /* Login: Single Password row with Forgot? */
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="neo-password"
                      className="block text-[11px] font-bold tracking-wider text-[#0F172A] dark:text-[#CBD5E1] uppercase"
                    >
                      PASSWORD
                    </label>
                    <button
                      type="button"
                      onClick={handleForgotPasswordClick}
                      className="text-[11px] font-bold text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                    >
                      FORGOT?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="neo-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      disabled={isLoading}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="h-9 sm:h-10 w-full border-2 border-[#0F172A] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B0D14] px-3 pr-9 font-sans text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      tabIndex={-1}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                /* Sign Up: Password & Confirm Password in 2 Columns */
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label
                      htmlFor="neo-password"
                      className="block text-[11px] font-bold tracking-wider text-[#0F172A] dark:text-[#CBD5E1] uppercase"
                    >
                      PASSWORD
                    </label>
                    <div className="relative">
                      <input
                        id="neo-password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="new-password"
                        disabled={isLoading}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="h-9 sm:h-10 w-full border-2 border-[#0F172A] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B0D14] px-2.5 pr-8 font-sans text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        tabIndex={-1}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="neo-confirm-password"
                      className="block text-[11px] font-bold tracking-wider text-[#0F172A] dark:text-[#CBD5E1] uppercase"
                    >
                      CONFIRM
                    </label>
                    <div className="relative">
                      <input
                        id="neo-confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        required
                        autoComplete="new-password"
                        disabled={isLoading}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="h-9 sm:h-10 w-full border-2 border-[#0F172A] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B0D14] px-2.5 pr-8 font-sans text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        tabIndex={-1}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                      >
                        {showConfirmPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Primary Submit Button: Solid #4F46E5 with Hard Shadow */}
              <button
                type="submit"
                disabled={isLoading || lockCountdown > 0}
                className="w-full h-10 mt-1 border-2 border-[#0F172A] dark:border-[#334155] bg-[#4F46E5] text-white font-mono font-bold text-xs sm:text-sm uppercase tracking-wider cursor-pointer shadow-[4px_4px_0px_#0F172A] dark:shadow-[4px_4px_0px_#1E1B4B] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0px_#0F172A] dark:hover:shadow-[2px_2px_0px_#1E1B4B] active:translate-x-[4px] active:translate-y-[4px] active:shadow-none transition-all flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isLoading && <Loader2 className="size-3.5 animate-spin" />}
                {lockCountdown > 0 ? (
                  <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-red-200">
                    <Lock className="size-3 text-red-400" />
                    LOCKED ({lockCountdown}S)
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    {activeTab === "login" ? "SIGN IN ->" : "CREATE ACCOUNT ->"}
                  </span>
                )}
              </button>
            </form>

            {/* OAuth Buttons (2 buttons side by side) */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSocialClick("Google")}
                className="h-9 w-full border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#F8FAFC] font-mono text-xs font-bold shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <svg viewBox="0 0 24 24" className="size-3.5 shrink-0" aria-hidden="true">
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    fill="#EA4335"
                  />
                </svg>
                <span>Google</span>
              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleSocialClick("GitHub")}
                className="h-9 w-full border-2 border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#F8FAFC] font-mono text-xs font-bold shadow-[2px_2px_0px_#0F172A] dark:shadow-[2px_2px_0px_#334155] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <svg viewBox="0 0 24 24" className="size-3.5 shrink-0 fill-current" aria-hidden="true">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                  />
                </svg>
                <span>GitHub</span>
              </button>
            </div>

            {/* Continue as Guest */}
            <div className="text-center pt-0.5">
              <button
                type="button"
                disabled={isLoading}
                onClick={handleGuestLogin}
                className="font-mono text-xs font-bold text-[#475569] dark:text-[#94A3B8] hover:text-[#4F46E5] dark:hover:text-[#6366F1] underline cursor-pointer"
              >
                // Continue as Guest (Read-Only)
              </button>
            </div>

            {/* Quick Demo Access Bar */}
            <div className="border-t-2 border-[#0F172A] dark:border-[#334155] pt-3 flex items-center justify-between text-xs font-mono">
              <span className="font-bold text-[#475569] dark:text-[#94A3B8]">
                DEMO:
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleQuickFill("student", "student@offbyone.demo", "Demo1234")}
                  className={cn(
                    "border-2 px-2 py-0.5 font-bold transition-all cursor-pointer",
                    selectedDemoRole === "student"
                      ? "border-[#059669] bg-[#E6F4EE] text-[#059669] dark:border-emerald-500 dark:bg-emerald-500/20 dark:text-emerald-300"
                      : "border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-slate-800"
                  )}
                >
                  Student
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickFill("tutor", "tutor@offbyone.demo", "Tutor1234")}
                  className={cn(
                    "border-2 px-2 py-0.5 font-bold transition-all cursor-pointer",
                    selectedDemoRole === "tutor"
                      ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500 dark:bg-indigo-500/20 dark:text-indigo-300"
                      : "border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-slate-800"
                  )}
                >
                  Tutor
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickFill("admin", "admin@offbyone.demo", "Admin1234")}
                  className={cn(
                    "border-2 px-2 py-0.5 font-bold transition-all cursor-pointer",
                    selectedDemoRole === "admin"
                      ? "border-[#7C3AED] bg-[#F5F3FF] text-[#7C3AED] dark:border-purple-500 dark:bg-purple-500/20 dark:text-purple-300"
                      : "border-[#0F172A] dark:border-[#334155] bg-white dark:bg-[#111420] text-[#0F172A] dark:text-[#CBD5E1] hover:bg-slate-100 dark:hover:bg-slate-800"
                  )}
                >
                  Admin
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
