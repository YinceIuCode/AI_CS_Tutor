"use client"

import * as React from "react"
import Link from "next/link"
import {
  LayoutDashboard,
  BarChart2,
  Users,
  BookOpen,
  Database,
  Bot,
  MessageSquare,
  Settings,
  Terminal,
  Cpu,
  UserCheck,
  ArrowLeft,
  Loader2,
  LogOut,
} from "lucide-react"
import { BrandLogo } from "@/components/brand-logo"

export type AdminSection =
  | "dashboard"
  | "analytics"
  | "users"
  | "content"
  | "database"
  | "ai"
  | "feedback"
  | "settings"

interface AdminSidebarProps {
  activeSection: AdminSection
  onSelectSection: (section: AdminSection) => void
  currentUser: any
  onSwitchToStudent: () => void
  isSwitchingAccount: boolean
  onLogout: () => void
}

interface NavItem {
  id: AdminSection
  label: string
  icon: React.ElementType
  badge?: string
}

interface NavGroup {
  title: string
  items: NavItem[]
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
      { id: "analytics", label: "Analytics", icon: BarChart2 },
    ],
  },
  {
    title: "Management",
    items: [
      { id: "users", label: "User Management", icon: Users },
      { id: "content", label: "Content Management", icon: BookOpen },
      { id: "database", label: "Database Management", icon: Database },
      { id: "ai", label: "AI Management", icon: Bot },
    ],
  },
  {
    title: "Operations",
    items: [
      { id: "feedback", label: "Feedback & Reports", icon: MessageSquare, badge: "4" },
      { id: "settings", label: "Settings & Audit Logs", icon: Settings },
    ],
  },
]

export function AdminSidebar({
  activeSection,
  onSelectSection,
  currentUser,
  onSwitchToStudent,
  isSwitchingAccount,
  onLogout,
}: AdminSidebarProps) {
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-[#1e2433] bg-[#0f111a] select-none">
      {/* Brand Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#1e2433] px-4 bg-[#0d0f17]">
        <BrandLogo size="sm" priority />
        <span className="flex items-center gap-1 rounded-full border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-400">
          <Terminal className="size-3" />
          CONSOLE
        </span>
      </div>

      {/* Top Quick Action */}
      <div className="p-3 border-b border-[#1a1f2c]">
        {currentUser?.role === "admin" ? (
          <button
            type="button"
            onClick={onSwitchToStudent}
            disabled={isSwitchingAccount}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-400 transition-all hover:border-blue-400 hover:bg-blue-500/20 shadow-sm disabled:opacity-50 active:scale-[0.98]"
            title="Switch session to student@offbyone.demo and open Roadmap"
          >
            {isSwitchingAccount ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <UserCheck className="size-3.5 text-blue-400" />
            )}
            <span>Switch to Student Demo</span>
          </button>
        ) : (
          <Link
            href="/roadmap"
            className="flex w-full items-center gap-2 rounded-lg border border-[#23293b] bg-[#141824] px-3 py-2 text-xs font-semibold text-blue-400 transition-colors hover:border-blue-500/40 hover:bg-blue-500/10"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Roadmap</span>
          </Link>
        )}
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon
              const isActive = activeSection === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-all ${
                    isActive
                      ? "border border-blue-500/40 bg-blue-500/15 text-blue-300 font-semibold shadow-sm"
                      : "text-slate-400 hover:bg-[#171b29] hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`size-4 shrink-0 transition-colors ${
                        isActive ? "text-blue-400" : "text-slate-500 group-hover:text-slate-300"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.badge && (
                    <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-bold text-amber-400 border border-amber-500/30">
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </nav>

      {/* Footer Profile & Logout */}
      <div className="border-t border-[#1e2433] bg-[#0d0f17] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500 text-white shadow-[0_0_12px_rgba(168,85,247,0.3)] ring-1.5 ring-purple-400/40">
              <Cpu className="size-4 text-white" />
              <span className="absolute -bottom-0.5 -right-0.5 size-2 rounded-full bg-emerald-400 ring-1.5 ring-[#0d0f17]" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-slate-100">
                {currentUser?.fullName || "System Admin"}
              </div>
              <div className="text-[10px] font-semibold text-purple-400 uppercase tracking-wider flex items-center gap-1">
                <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {currentUser?.role || "admin"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex size-7 shrink-0 items-center justify-center rounded-md border border-[#23293b] text-slate-400 hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-400 transition-colors"
            title="Log Out"
          >
            <LogOut className="size-3.5" />
          </button>
        </div>
      </div>
    </aside>
  )
}
