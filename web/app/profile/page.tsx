"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
} from "lucide-react"
import { useAuth, useUserProgress } from "@/hooks"
import { useGamification } from "@/components/gamification/GamificationProvider"
import { AchievementIcon } from "@/components/gamification/AchievementIcon"
import { BrandLogo } from "@/components/brand-logo"
import { ThemeToggleButton } from "@/components/theme-toggle-button"
import { UserProfileMenu } from "@/components/user-profile-menu"
import {
  getGroupRoadmap,
  listGroups,
  MAX_COURSE_GROUPS,
  type CourseGroup,
} from "@/services/groupService"
import {
  requestPasswordReset,
  resendOtp,
  resetPassword,
} from "@/services/authService"
import { cn } from "@/lib/utils"

interface RoadmapOverview {
  group: CourseGroup
  courseTitle: string
  totalNodes: number
  masteredNodes: number
  totalTasks: number
  completedTasks: number
  progressPercent: number
}

function getUserInitials(fullName?: string, accountType?: string, role?: string): string {
  if (accountType === "guest") return "G"
  const trimmed = String(fullName || "").trim()
  if (!trimmed) {
    if (role === "tutor") return "LT"
    if (role === "admin") return "AD"
    return "ST"
  }
  const cleaned = trimmed.replace(
    /^(dr\.|prof\.|assoc\.\s*prof\.|mr\.|ms\.|mrs\.)\s+/i,
    ""
  )
  const parts = cleaned.split(/\s+/)
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
  }
  return cleaned.substring(0, 2).toUpperCase()
}

function evaluateNodeCompletion(
  node: any,
  completedTasksMap: Record<string, boolean>
): { completed: number; total: number; mastered: boolean } {
  const nodeId = String(node?.id || "")
  const tasks = Array.isArray(node?.tasks) ? node.tasks : []

  if (tasks.length > 0) {
    const doneCount = tasks.reduce((acc: number, task: any) => {
      const tid = String(task?.id || "")
      if (tid && completedTasksMap[tid]) return acc + 1
      return acc
    }, 0)
    const mastered =
      String(node?.status || "").toLowerCase() === "completed" ||
      doneCount >= tasks.length
    return {
      completed: mastered ? tasks.length : doneCount,
      total: tasks.length,
      mastered,
    }
  }

  const hasCoding = node?.hasCoding !== false && node?.has_coding !== false
  const expectedTaskIds = hasCoding
    ? [`${nodeId}-task-1`, `${nodeId}-task-2`, `${nodeId}-task-3`]
    : [`${nodeId}-task-1`, `${nodeId}-task-2`]
  const doneCount = expectedTaskIds.filter((tid) => Boolean(completedTasksMap[tid])).length
  const mastered =
    String(node?.status || "").toLowerCase() === "completed" ||
    doneCount >= expectedTaskIds.length

  return {
    completed: mastered ? expectedTaskIds.length : doneCount,
    total: expectedTaskIds.length,
    mastered,
  }
}

export default function ProfilePage() {
  const router = useRouter()
  const { currentUser, isAuthenticated, isInitializing } = useAuth()
  const { summary, isSummaryLoaded } = useGamification()
  const { userProgress } = useUserProgress()

  // Password reset modal state
  const [resetModalOpen, setResetModalOpen] = React.useState(false)
  const [resetStep, setResetStep] = React.useState<"send" | "confirm">("send")
  const [resetOtp, setResetOtp] = React.useState("")
  const [newPassword, setNewPassword] = React.useState("")
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("")
  const [showNewPassword, setShowNewPassword] = React.useState(false)
  const [resetLoading, setResetLoading] = React.useState(false)
  const [resendCooldown, setResendCooldown] = React.useState(0)
  const [resetError, setResetError] = React.useState<string | null>(null)
  const [resetInfo, setResetInfo] = React.useState<string | null>(null)
  const [resetSuccessBanner, setResetSuccessBanner] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!isInitializing && !isAuthenticated) {
      router.replace("/?auth=login")
    }
  }, [isInitializing, isAuthenticated, router])

  React.useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [resendCooldown])

  const { data: groupsWithRoadmaps = [], isLoading: isRoadmapsLoading } = useQuery<
    Array<{ group: CourseGroup; courseTitle: string; nodes: any[] }>
  >({
    queryKey: ["profile_roadmaps", currentUser?.id || "anon"],
    enabled: Boolean(isAuthenticated && currentUser?.id),
    staleTime: 30 * 1000,
    queryFn: async () => {
      const groups = await listGroups()
      const results = await Promise.all(
        groups.map(async (group) => {
          if (group.roadmap && Array.isArray(group.roadmap.nodes)) {
            return {
              group,
              courseTitle: group.roadmap.courseTitle || group.name,
              nodes: group.roadmap.nodes,
            }
          }
          try {
            const rm = await getGroupRoadmap(group.id)
            return {
              group,
              courseTitle: rm.courseTitle || group.name,
              nodes: rm.nodes || [],
            }
          } catch {
            return {
              group,
              courseTitle: group.name,
              nodes: [],
            }
          }
        })
      )
      return results
    },
  })

  const roadmapOverviews = React.useMemo<RoadmapOverview[]>(() => {
    const completedMap = userProgress?.completedTasks || {}
    return groupsWithRoadmaps.map(({ group, courseTitle, nodes }) => {
      let masteredNodes = 0
      let totalTasks = 0
      let completedTasks = 0

      for (const node of nodes) {
        const res = evaluateNodeCompletion(node, completedMap)
        if (res.mastered) masteredNodes += 1
        totalTasks += res.total
        completedTasks += res.completed
      }

      const progressPercent =
        totalTasks > 0
          ? Math.min(100, Math.round((completedTasks / totalTasks) * 100))
          : 0

      return {
        group,
        courseTitle,
        totalNodes: nodes.length,
        masteredNodes,
        totalTasks,
        completedTasks,
        progressPercent,
      }
    })
  }, [groupsWithRoadmaps, userProgress?.completedTasks])

  const totalMasteredNodes = React.useMemo(
    () => roadmapOverviews.reduce((sum, item) => sum + item.masteredNodes, 0),
    [roadmapOverviews]
  )
  const totalAllNodes = React.useMemo(
    () => roadmapOverviews.reduce((sum, item) => sum + item.totalNodes, 0),
    [roadmapOverviews]
  )

  const xpPercent = React.useMemo(() => {
    if (!summary.nextLevelXp || summary.nextLevelXp <= 0) return 0
    return Math.min(100, Math.round((summary.currentLevelXp / summary.nextLevelXp) * 100))
  }, [summary.currentLevelXp, summary.nextLevelXp])

  const isGuest = currentUser?.accountType === "guest"
  const displayName = isGuest
    ? "Guest Student"
    : currentUser?.fullName || currentUser?.email || "Student"
  const avatarInitials = getUserInitials(
    currentUser?.fullName,
    currentUser?.accountType,
    currentUser?.role
  )
  const roleLabel = isGuest
    ? "Guest"
    : currentUser?.role === "admin"
    ? "Admin"
    : currentUser?.role === "tutor"
    ? "Tutor"
    : "Student"

  const openResetModal = () => {
    setResetError(null)
    setResetInfo(null)
    setResetOtp("")
    setNewPassword("")
    setConfirmNewPassword("")
    setResetStep("send")
    setResetModalOpen(true)
  }

  const handleSendResetCode = async () => {
    if (!currentUser?.email || resetLoading) return
    setResetError(null)
    setResetInfo(null)
    setResetLoading(true)
    try {
      const res = await requestPasswordReset(currentUser.email)
      setResendCooldown(res.resendCooldownSeconds || 60)
      setResetInfo(res.message)
      setResetStep("confirm")
    } catch (err: any) {
      if (err?.retryAfter) setResendCooldown(Number(err.retryAfter))
      setResetError(
        err instanceof Error ? err.message : "Could not send password reset code."
      )
    } finally {
      setResetLoading(false)
    }
  }

  const handleResendResetCode = async () => {
    if (!currentUser?.email || resendCooldown > 0 || resetLoading) return
    setResetError(null)
    setResetInfo(null)
    setResetLoading(true)
    try {
      const res = await resendOtp(currentUser.email, "reset")
      setResendCooldown(res.resendCooldownSeconds || 60)
      setResetInfo(res.message)
    } catch (err: any) {
      if (err?.retryAfter) setResendCooldown(Number(err.retryAfter))
      setResetError(
        err instanceof Error ? err.message : "Could not resend reset code."
      )
    } finally {
      setResetLoading(false)
    }
  }

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!currentUser?.email || resetLoading) return
    setResetError(null)
    setResetInfo(null)
    setResetLoading(true)
    try {
      const res = await resetPassword({
        email: currentUser.email,
        otp: resetOtp,
        newPassword,
        confirmPassword: confirmNewPassword,
      })
      setResetModalOpen(false)
      setResetSuccessBanner(
        res.message || "Your password has been updated successfully."
      )
    } catch (err: any) {
      setResetError(
        err instanceof Error ? err.message : "Could not update password."
      )
    } finally {
      setResetLoading(false)
    }
  }

  if (isInitializing || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-text-secondary">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background text-text-primary dark:bg-[#0b0f19]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 border-b border-border-subtle/80 bg-background/90 backdrop-blur-md dark:border-white/10 dark:bg-[#0b0f19]/90">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3 sm:gap-4">
            <Link
              href="/roadmap"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:border-indigo-500/50 hover:text-text-primary dark:border-white/10 dark:bg-[#111728]"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Roadmap</span>
            </Link>
            <div className="hidden h-5 w-px bg-border-subtle sm:block" />
            <Link href="/" className="hidden sm:inline-flex">
              <BrandLogo size="sm" />
            </Link>
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeToggleButton />
            <UserProfileMenu />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {resetSuccessBanner && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>{resetSuccessBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setResetSuccessBanner(null)}
              className="cursor-pointer rounded p-1 hover:bg-emerald-500/15"
              aria-label="Dismiss notification"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {/* BLOCK 1: PROFILE HEADER CARD */}
        <section className="relative overflow-hidden rounded-2xl border border-border-subtle bg-surface p-6 shadow-sm dark:border-white/10 dark:bg-[#0d1220]">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-400/50 to-transparent"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -top-24 right-0 size-72 rounded-full bg-indigo-500/10 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4 sm:gap-5">
              <div className="flex size-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 via-indigo-600 to-violet-600 font-mono text-xl font-extrabold text-white shadow-lg shadow-indigo-500/30 ring-2 ring-indigo-400/40 sm:size-20 sm:text-2xl">
                {avatarInitials}
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-xl font-extrabold tracking-tight text-text-primary sm:text-2xl">
                    {displayName}
                  </h1>
                  <span className="rounded-full border border-indigo-500/35 bg-indigo-500/12 px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-indigo-600 uppercase dark:text-indigo-300">
                    {roleLabel}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary sm:text-sm">
                  {currentUser?.email ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs text-text-secondary">
                        <Mail className="size-3.5 text-text-muted" />
                        <span>{currentUser.email}</span>
                      </span>
                      {!isGuest && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="size-3" />
                          <span>Verified ✓</span>
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-text-muted">
                      Temporary guest session — sign up to save progress permanently.
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {!isGuest ? (
                <button
                  type="button"
                  onClick={openResetModal}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface-secondary px-4 py-2 text-xs font-semibold text-text-primary transition-all hover:border-indigo-500/60 hover:bg-surface-elevated dark:border-white/15 dark:bg-white/[0.04] dark:hover:border-indigo-400/50 dark:hover:bg-white/[0.08]"
                >
                  <KeyRound className="size-3.5 text-indigo-500 dark:text-indigo-400" />
                  <span>Reset Password</span>
                </button>
              ) : (
                <Link
                  href="/?auth=signup"
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover dark:text-[#15161E]"
                >
                  <Sparkles className="size-3.5" />
                  <span>Upgrade Account (+5 Tokens)</span>
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* BLOCK 2: 4 STATS CARDS */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1: Current Level + XP Progress */}
          <div className="rounded-xl border border-border-subtle bg-surface p-5 dark:border-white/10 dark:bg-[#0d1220]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                Current Level
              </span>
              <span className="flex size-8 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/12 text-indigo-500 dark:text-indigo-400">
                <Trophy className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-extrabold text-text-primary tabular-nums">
                Lv. {summary.level}
              </span>
              <span className="text-xs font-medium text-indigo-500 dark:text-indigo-300">
                {summary.rankName}
              </span>
            </div>
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] text-text-secondary tabular-nums">
                <span>
                  {summary.currentLevelXp} / {summary.nextLevelXp} XP
                </span>
                <span>{xpPercent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-blue-500 to-violet-500 transition-all duration-500"
                  style={{ width: `${Math.max(4, xpPercent)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Card 2: Hint Tokens */}
          <div className="rounded-xl border border-border-subtle bg-surface p-5 dark:border-white/10 dark:bg-[#0d1220]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                Hint Tokens
              </span>
              <span className="flex size-8 items-center justify-center rounded-lg border border-amber-500/35 bg-amber-500/12 text-amber-500 dark:text-amber-400">
                <Coins className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-extrabold text-text-primary tabular-nums">
                {summary.hintTokens}
              </span>
              <span className="text-xs font-medium text-amber-600 dark:text-amber-300">
                available
              </span>
            </div>
            <p className="mt-3 text-xs text-text-muted">
              Earn <span className="font-semibold text-text-secondary">+3 tokens</span> on every Level Up for extra Socratic hints.
            </p>
          </div>

          {/* Card 3: Total Roadmaps */}
          <div className="rounded-xl border border-border-subtle bg-surface p-5 dark:border-white/10 dark:bg-[#0d1220]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                Total Roadmaps
              </span>
              <span className="flex size-8 items-center justify-center rounded-lg border border-cyan/30 bg-cyan/12 text-cyan">
                <GitBranch className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-extrabold text-text-primary tabular-nums">
                {isRoadmapsLoading ? "—" : roadmapOverviews.length}
              </span>
              <span className="font-mono text-xs text-text-muted">
                / {MAX_COURSE_GROUPS} slots
              </span>
            </div>
            <p className="mt-3 text-xs text-text-muted">
              Isolated PDF-grounded course trees in your workspace.
            </p>
          </div>

          {/* Card 4: Nodes Mastered */}
          <div className="rounded-xl border border-border-subtle bg-surface p-5 dark:border-white/10 dark:bg-[#0d1220]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                Nodes Mastered
              </span>
              <span className="flex size-8 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/12 text-emerald-500 dark:text-emerald-400">
                <CheckCircle2 className="size-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-extrabold text-text-primary tabular-nums">
                {isRoadmapsLoading ? "—" : totalMasteredNodes}
              </span>
              {!isRoadmapsLoading && totalAllNodes > 0 && (
                <span className="font-mono text-xs text-text-muted">
                  / {totalAllNodes} nodes
                </span>
              )}
            </div>
            <p className="mt-3 text-xs text-text-muted">
              Topics completed across Theory, Quiz, and Coding stages.
            </p>
          </div>
        </section>

        {/* BLOCK 3: ACHIEVEMENTS SHOWCASE */}
        <section className="rounded-2xl border border-border-subtle bg-surface p-6 dark:border-white/10 dark:bg-[#0d1220]">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/12 text-indigo-500 dark:text-indigo-400">
                <Award className="size-4.5" />
              </span>
              <div>
                <h2 className="text-base font-bold tracking-tight text-text-primary sm:text-lg">
                  Achievements Showcase
                </h2>
                <p className="text-xs text-text-muted">
                  Unlock milestones as you master nodes and solve challenges independently.
                </p>
              </div>
            </div>

            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 font-mono text-xs font-bold text-indigo-600 tabular-nums dark:text-indigo-300">
              {summary.unlockedCount} / {summary.totalCount} Unlocked
            </span>
          </div>

          {!isSummaryLoaded && summary.achievements.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-xs text-text-muted">
              <Loader2 className="mr-2 size-4 animate-spin text-primary" />
              Loading achievements...
            </div>
          ) : summary.achievements.length === 0 ? (
            <p className="py-8 text-center text-xs text-text-muted">
              No achievements available yet. Start completing lessons to unlock badges!
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {summary.achievements.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "relative flex items-start gap-3.5 rounded-xl border p-4 transition-all",
                    item.unlocked
                      ? "border-indigo-500/40 bg-indigo-50/50 shadow-sm dark:border-indigo-400/35 dark:bg-[#131a2e]"
                      : "border-border-subtle/70 bg-surface-secondary/50 opacity-65 dark:border-white/8 dark:bg-[#0b0f19]/60"
                  )}
                >
                  <div
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-xl border",
                      item.unlocked
                        ? "border-indigo-500/40 bg-gradient-to-br from-indigo-500/20 to-violet-500/20 text-indigo-600 dark:text-indigo-300"
                        : "border-border-subtle bg-surface text-text-muted dark:border-white/10 dark:bg-white/[0.03]"
                    )}
                  >
                    {item.unlocked ? (
                      <AchievementIcon icon={item.icon} className="size-5" />
                    ) : (
                      <Lock className="size-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-bold text-text-primary">
                        {item.title}
                      </h3>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums",
                          item.unlocked
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-slate-200/70 text-text-muted dark:bg-white/[0.06]"
                        )}
                      >
                        +{item.xpReward} XP
                      </span>
                    </div>

                    <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                      {item.description}
                    </p>

                    <div className="mt-2.5 flex items-center gap-1.5 text-[10.5px] font-semibold">
                      {item.unlocked ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="size-3" />
                          Unlocked
                        </span>
                      ) : (
                        <span className="text-text-muted">Locked</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* BLOCK 4: MY LEARNING PATHS */}
        <section className="rounded-2xl border border-border-subtle bg-surface p-6 dark:border-white/10 dark:bg-[#0d1220]">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-lg border border-cyan/30 bg-cyan/12 text-cyan">
                <BookOpen className="size-4.5" />
              </span>
              <div>
                <h2 className="text-base font-bold tracking-tight text-text-primary sm:text-lg">
                  My Learning Paths
                </h2>
                <p className="text-xs text-text-muted">
                  Track your mastery progress across all uploaded courses.
                </p>
              </div>
            </div>

            <Link
              href="/roadmap"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary transition-colors hover:text-primary-hover"
            >
              <span>Manage Courses</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </div>

          {isRoadmapsLoading ? (
            <div className="flex items-center justify-center py-10 text-xs text-text-muted">
              <Loader2 className="mr-2 size-4 animate-spin text-primary" />
              Loading your roadmaps...
            </div>
          ) : roadmapOverviews.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border-subtle bg-surface-secondary/40 px-6 py-10 text-center dark:border-white/10 dark:bg-[#0b0f19]/50">
              <GitBranch className="mx-auto size-8 text-text-muted" />
              <h3 className="mt-3 text-sm font-bold text-text-primary">
                No learning roadmaps yet
              </h3>
              <p className="mt-1 text-xs text-text-secondary">
                Upload a course syllabus or lecture PDF to generate your first interactive skill tree.
              </p>
              <Link
                href="/roadmap"
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover dark:text-[#15161E]"
              >
                <span>Go to Roadmap</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {roadmapOverviews.map((item) => (
                <div
                  key={item.group.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-border-subtle bg-surface-secondary/40 p-4 transition-colors hover:border-indigo-500/40 sm:flex-row sm:items-center dark:border-white/10 dark:bg-[#111728]/80 dark:hover:border-indigo-400/40"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-bold text-text-primary sm:text-base">
                        {item.courseTitle || item.group.name}
                      </h3>
                      <span className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[10px] text-text-muted dark:border-white/10 dark:bg-white/[0.04]">
                        <FileText className="size-2.5" />
                        {item.group.files.length} PDF{item.group.files.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all duration-500",
                            item.progressPercent === 100
                              ? "bg-emerald-500"
                              : "bg-gradient-to-r from-indigo-500 to-cyan-400"
                          )}
                          style={{ width: `${Math.max(item.progressPercent > 0 ? 4 : 0, item.progressPercent)}%` }}
                        />
                      </div>
                      <span className="w-10 shrink-0 text-right font-mono text-xs font-bold text-text-primary tabular-nums">
                        {item.progressPercent}%
                      </span>
                    </div>

                    <p className="font-mono text-[11px] text-text-muted">
                      {item.totalNodes > 0
                        ? `${item.masteredNodes}/${item.totalNodes} nodes mastered`
                        : "Roadmap not generated yet"}
                    </p>
                  </div>

                  <Link
                    href={`/roadmap?g=${encodeURIComponent(item.group.id)}`}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/12 px-4 py-2 text-xs font-semibold text-indigo-700 transition-all hover:border-indigo-400/70 hover:bg-indigo-500/20 dark:text-indigo-300"
                  >
                    <span>Open Roadmap</span>
                    <ArrowRight className="size-3.5" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* IN-PAGE RESET PASSWORD MODAL (reuses existing OTP endpoints) */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => !resetLoading && setResetModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative w-full max-w-[400px] rounded-2xl border border-border-subtle bg-surface p-6 shadow-2xl dark:border-white/10 dark:bg-[#111420]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setResetModalOpen(false)}
              className="absolute top-4 right-4 cursor-pointer rounded-lg p-1.5 text-text-muted hover:bg-surface-elevated hover:text-text-primary"
              aria-label="Close reset password modal"
            >
              <X className="size-4" />
            </button>

            <div className="mb-4 flex items-center gap-3 pr-6">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/35 bg-indigo-500/15 text-indigo-500 dark:text-indigo-400">
                <KeyRound className="size-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-text-primary">
                  Reset Password
                </h2>
                <p className="text-xs text-text-muted">
                  Verify with a 6-digit OTP sent to your email.
                </p>
              </div>
            </div>

            {resetError && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-600 dark:text-red-300">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                <span>{resetError}</span>
              </div>
            )}

            {resetInfo && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 p-2.5 text-xs text-sky-700 dark:text-sky-300">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
                <span>{resetInfo}</span>
              </div>
            )}

            {resetStep === "send" ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-border-subtle bg-surface-secondary px-3 py-2.5 dark:border-white/10 dark:bg-[#0b0f19]">
                  <p className="text-[11px] text-text-muted">Account email</p>
                  <p className="mt-0.5 truncate font-mono text-xs font-semibold text-text-primary">
                    {currentUser?.email}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={resetLoading}
                  onClick={handleSendResetCode}
                  className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {resetLoading && <Loader2 className="size-3.5 animate-spin" />}
                  <span>{resetLoading ? "Sending OTP..." : "Send 6-Digit Reset Code"}</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmResetPassword} className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="profile-reset-otp"
                      className="text-[11px] font-semibold text-text-secondary"
                    >
                      6-Digit OTP Code
                    </label>
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || resetLoading}
                      onClick={handleResendResetCode}
                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className="size-2.5" />
                      <span>
                        {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : "Resend"}
                      </span>
                    </button>
                  </div>
                  <input
                    id="profile-reset-otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    disabled={resetLoading}
                    value={resetOtp}
                    onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="123456"
                    className="h-10 w-full rounded-lg border border-border-subtle bg-surface-secondary px-3 text-center font-mono text-base font-bold tracking-[0.35em] text-text-primary focus:border-primary focus:outline-none dark:border-slate-700 dark:bg-[#0B0D14]"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="profile-new-password"
                    className="text-[11px] font-semibold text-text-secondary"
                  >
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="profile-new-password"
                      type={showNewPassword ? "text" : "password"}
                      required
                      minLength={8}
                      disabled={resetLoading}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 8 characters"
                      className="h-9 w-full rounded-lg border border-border-subtle bg-surface-secondary px-3 pr-9 text-sm text-text-primary focus:border-primary focus:outline-none dark:border-slate-700 dark:bg-[#0B0D14]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-text-muted hover:text-text-primary"
                      aria-label={showNewPassword ? "Hide password" : "Show password"}
                    >
                      {showNewPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="profile-confirm-password"
                    className="text-[11px] font-semibold text-text-secondary"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="profile-confirm-password"
                    type={showNewPassword ? "text" : "password"}
                    required
                    minLength={8}
                    disabled={resetLoading}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="h-9 w-full rounded-lg border border-border-subtle bg-surface-secondary px-3 text-sm text-text-primary focus:border-primary focus:outline-none dark:border-slate-700 dark:bg-[#0B0D14]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={resetLoading || resetOtp.length !== 6 || newPassword.length < 8}
                  className="mt-1 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#4F46E5] text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {resetLoading && <Loader2 className="size-3.5 animate-spin" />}
                  <span>{resetLoading ? "Updating..." : "Update Password"}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
