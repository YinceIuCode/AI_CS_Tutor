"use client"

import * as React from "react"
import Link from "next/link"
import {
  AlertOctagon,
  ArrowLeft,
  Compass,
  FileQuestion,
  Home,
  Lock,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
  Users,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { BrandLogo } from "@/components/brand-logo"
import { ThemeToggleButton } from "@/components/theme-toggle-button"

export type SystemErrorCode = "401" | "403" | "404" | "500" | "503"

export interface SystemErrorAction {
  label: string
  href?: string
  onClick?: () => void
  icon?: React.ElementType
  iconName?: "compass" | "home" | "refresh" | "users" | "arrow-left"
}

export interface SystemErrorViewProps {
  code: SystemErrorCode
  tag: string
  title: string
  description: string
  primaryAction: SystemErrorAction
  secondaryAction?: SystemErrorAction
  technicalDetail?: string
  className?: string
  showNavigation?: boolean
}

function getErrorIcon(code: SystemErrorCode) {
  switch (code) {
    case "404":
      return FileQuestion
    case "401":
      return Lock
    case "403":
      return ShieldAlert
    case "503":
      return ServerCrash
    case "500":
    default:
      return AlertOctagon
  }
}

function getSeverityStyles(code: SystemErrorCode) {
  switch (code) {
    case "404":
      return {
        badgeBg: "bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800/80 text-[#4F46E5] dark:text-indigo-400",
        iconBox: "border-indigo-200 dark:border-indigo-800/60 bg-indigo-500/10 text-[#4F46E5] dark:text-indigo-400",
      }
    case "401":
    case "403":
      return {
        badgeBg: "bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80 text-amber-600 dark:text-amber-400",
        iconBox: "border-amber-200 dark:border-amber-800/60 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      }
    case "503":
    case "500":
    default:
      return {
        badgeBg: "bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/80 text-red-600 dark:text-red-400",
        iconBox: "border-red-200 dark:border-red-800/60 bg-red-500/10 text-red-600 dark:text-red-400",
      }
  }
}

export function SystemErrorView({
  code,
  tag,
  title,
  description,
  primaryAction,
  secondaryAction,
  technicalDetail,
  className,
  showNavigation = true,
}: SystemErrorViewProps) {
  const IconComponent = getErrorIcon(code)
  const severity = getSeverityStyles(code)

  const renderActionButton = (action: SystemErrorAction, isPrimary: boolean) => {
    let ActionIcon = action.icon
    if (!ActionIcon && action.iconName) {
      switch (action.iconName) {
        case "compass":
          ActionIcon = Compass
          break
        case "home":
          ActionIcon = Home
          break
        case "refresh":
          ActionIcon = RefreshCw
          break
        case "users":
          ActionIcon = Users
          break
        case "arrow-left":
          ActionIcon = ArrowLeft
          break
        default:
          ActionIcon = undefined
      }
    }

    const buttonClasses = isPrimary
      ? "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] active:bg-[#3730A3] px-4 font-sans text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
      : "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#CBD5E1] dark:border-slate-800 bg-white dark:bg-[#161a28] px-4 font-sans text-xs font-semibold text-[#1E293B] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f2438] hover:border-slate-400 dark:hover:border-slate-700 transition-colors cursor-pointer"

    if (action.href) {
      return (
        <Link href={action.href} className={buttonClasses}>
          {ActionIcon && <ActionIcon className="size-3.5" />}
          <span>{action.label}</span>
        </Link>
      )
    }

    return (
      <button type="button" onClick={action.onClick} className={buttonClasses}>
        {ActionIcon && <ActionIcon className="size-3.5" />}
        <span>{action.label}</span>
      </button>
    )
  }

  return (
    <div
      className={cn(
        "min-h-screen w-full flex flex-col justify-between font-sans select-none",
        "bg-[#EEF1F6] dark:bg-[#090b11] text-[#0F172A] dark:text-[#F8FAFC]",
        className
      )}
    >
      {/* 1. Top Minimal Header */}
      {showNavigation ? (
        <header className="w-full px-6 sm:px-8 py-5 flex items-center justify-between shrink-0">
          <Link
            href="/"
            className="inline-flex items-center transition-opacity hover:opacity-80"
            title="OffByOne Home"
          >
            <BrandLogo size="md" priority />
          </Link>

          <ThemeToggleButton className="size-8 rounded-lg border border-[#CBD5E1] dark:border-slate-800 bg-white dark:bg-[#111420] text-slate-700 dark:text-slate-300" />
        </header>
      ) : (
        <div className="h-4" />
      )}

      {/* 2. Main Error Card */}
      <main className="w-full max-w-[460px] mx-auto px-4 py-8 my-auto shrink-0 text-center">
        {/* Error Icon Box */}
        <div
          className={cn(
            "mx-auto flex size-14 items-center justify-center rounded-2xl border shadow-sm transition-transform hover:scale-105",
            severity.iconBox
          )}
        >
          <IconComponent className="size-7" />
        </div>

        {/* Monospace Error Tag Badge */}
        <div className="mt-5">
          <span
            className={cn(
              "inline-block rounded-md border px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-wider uppercase",
              severity.badgeBg
            )}
          >
            {tag}
          </span>
        </div>

        {/* Title & Description */}
        <h1 className="mt-3.5 text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
          {title}
        </h1>
        <p className="mt-2 text-xs sm:text-sm text-[#475569] dark:text-slate-400 leading-relaxed max-w-sm mx-auto">
          {description}
        </p>

        {/* Optional Technical Details Box */}
        {technicalDetail && (
          <div className="mt-4 rounded-lg border border-red-200 dark:border-red-950/80 bg-white/70 dark:bg-[#111420]/80 p-3 text-left font-mono text-[11px] text-red-600 dark:text-red-400 overflow-x-auto shadow-xs">
            <div className="font-bold text-[10px] uppercase text-slate-400 dark:text-slate-500 mb-1">
              Diagnostics:
            </div>
            <div className="break-all">{technicalDetail}</div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {renderActionButton(primaryAction, true)}
          {secondaryAction && renderActionButton(secondaryAction, false)}
        </div>
      </main>

      {/* 3. Bottom Minimal Footer */}
      <footer className="w-full py-5 text-center text-xs text-[#64748B] dark:text-slate-500 shrink-0 font-mono space-x-1">
        <span>OffByOne</span>
        <span>•</span>
        <Link href="/" className="hover:underline hover:text-[#0F172A] dark:hover:text-slate-300">
          Home
        </Link>
        <span>•</span>
        <Link href="/roadmap" className="hover:underline hover:text-[#0F172A] dark:hover:text-slate-300">
          Roadmap
        </Link>
      </footer>
    </div>
  )
}
