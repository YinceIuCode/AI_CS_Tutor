"use client"

import * as React from "react"
import {
  Users,
  BookOpen,
  Code2,
  Sparkles,
  TrendingUp,
  Activity,
  CheckCircle2,
  Clock,
  Download,
  RotateCcw,
  Sliders,
  ChevronRight,
  Database,
  ArrowRight,
  Shield,
  Zap,
} from "lucide-react"

interface DashboardModuleProps {
  usersCount: number
  documentsCount: number
  nodesCount: number
  tasksCount?: number
  chunksCount?: number
  uniqueHashesCount?: number
  studentsList: any[]
  selectedStudentId: string
  onSelectStudentId: (id: string) => void
  onApplyPreset: (presetId: "preset-empty" | "preset-mid" | "preset-mastered") => void
  isApplyingPreset: boolean
  onExportSnapshot: () => void
  onRestoreSeed: () => void
  onNavigateSection: (section: any) => void
}

export function DashboardModule({
  usersCount,
  documentsCount,
  nodesCount,
  tasksCount = 0,
  chunksCount = 0,
  uniqueHashesCount = 0,
  studentsList,
  selectedStudentId,
  onSelectStudentId,
  onApplyPreset,
  isApplyingPreset,
  onExportSnapshot,
  onRestoreSeed,
  onNavigateSection,
}: DashboardModuleProps) {
  const selectedStudent = studentsList.find((s) => s.id === selectedStudentId) || studentsList[0]

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1e2433] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <span>Executive Dashboard</span>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/20">
              Live Systems
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time telemetry, learner progression metrics, and core platform operations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExportSnapshot}
            className="flex items-center gap-1.5 rounded-lg border border-[#23293b] bg-[#141824] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-slate-600 hover:bg-[#1a2030] transition-colors shadow-sm"
          >
            <Download className="size-3.5 text-blue-400" />
            <span>Export Snapshot</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1 */}
        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm relative overflow-hidden group hover:border-[#2d374d] transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Total Learners</span>
            <div className="size-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
              <Users className="size-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100 font-mono">
              {usersCount.toLocaleString()}
            </span>
            <span className="text-[11px] font-semibold text-emerald-400">
              Supabase Live
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Registered &amp; staff accounts</p>
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-blue-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>

        {/* KPI 2 */}
        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm relative overflow-hidden group hover:border-[#2d374d] transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Knowledge &amp; Skill Tree</span>
            <div className="size-8 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
              <BookOpen className="size-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100 font-mono">
              {documentsCount} Docs / {nodesCount} Nodes
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {tasksCount.toLocaleString()} total tasks in database
          </p>
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-purple-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>

        {/* KPI 3 */}
        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm relative overflow-hidden group hover:border-[#2d374d] transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Indexed RAG Chunks</span>
            <div className="size-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Database className="size-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100 font-mono">
              {chunksCount.toLocaleString()}
            </span>
            <span className="text-[11px] font-semibold text-emerald-400">
              bge-m3
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {uniqueHashesCount.toLocaleString()} unique content hashes
          </p>
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-emerald-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>

        {/* KPI 4 */}
        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm relative overflow-hidden group hover:border-[#2d374d] transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Curriculum Tasks</span>
            <div className="size-8 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
              <Sparkles className="size-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-100 font-mono">
              {tasksCount.toLocaleString()}
            </span>
            <span className="text-[11px] font-semibold text-cyan-400">
              Progressive
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Theory, Quiz &amp; optional Coding</p>
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-cyan-500 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
      </div>

      {/* 2-Column Core Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column (col-span-7): System Health & Quick Presets */}
        <div className="lg:col-span-7 space-y-5">
          {/* System Health */}
          <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
              <div className="flex items-center gap-2">
                <Activity className="size-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-slate-200">System Infrastructure Health</h2>
              </div>
              <span className="text-[11px] font-mono text-slate-500">Updated 5s ago</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400">Supabase DB</span>
                  <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
                </div>
                <div className="text-xs font-mono font-bold text-emerald-400">Healthy (24ms)</div>
                <p className="text-[10px] text-slate-500">PostgreSQL 15 • SSL Active</p>
              </div>

              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400">FastAPI Judge</span>
                  <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
                </div>
                <div className="text-xs font-mono font-bold text-emerald-400">Online (v2.0.0)</div>
                <p className="text-[10px] text-slate-500">Docker C++ Sandbox Ready</p>
              </div>

              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400">Gemini Socratic</span>
                  <span className="size-2 rounded-full bg-cyan-400 animate-pulse" />
                </div>
                <div className="text-xs font-mono font-bold text-cyan-400">Flash 2.5 Active</div>
                <p className="text-[10px] text-slate-500">Zero-Spoiler Enforced</p>
              </div>
            </div>
          </div>

          {/* Quick Demo Presets */}
          <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Sliders className="size-4 text-purple-400" />
                  <span>Demo Presets Controller</span>
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Inject deterministic mastery states directly into target learner account.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500">Target:</span>
                <select
                  value={selectedStudentId}
                  onChange={(e) => onSelectStudentId(e.target.value)}
                  className="rounded-lg border border-[#23293b] bg-[#0d0f17] px-2.5 py-1 text-xs font-semibold text-slate-200 outline-none focus:border-blue-500 font-mono"
                >
                  {studentsList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.email} ({st.fullName || "Student"})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => onApplyPreset("preset-empty")}
                disabled={isApplyingPreset}
                className="group flex flex-col items-start gap-1 rounded-xl border border-[#23293b] bg-[#0d0f17] p-3 text-left hover:border-slate-500 hover:bg-[#151926] transition-all disabled:opacity-50"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-bold text-slate-200 group-hover:text-white">Preset 1</span>
                  <span className="text-[10px] font-mono text-slate-500">0%</span>
                </div>
                <span className="text-[11px] font-medium text-slate-400">Fresh Learner</span>
                <span className="text-[10px] text-slate-500 mt-1">All nodes locked, 0 tasks done</span>
              </button>

              <button
                type="button"
                onClick={() => onApplyPreset("preset-mid")}
                disabled={isApplyingPreset}
                className="group flex flex-col items-start gap-1 rounded-xl border border-blue-500/30 bg-blue-500/5 p-3 text-left hover:border-blue-500 hover:bg-blue-500/10 transition-all disabled:opacity-50"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-bold text-blue-300 group-hover:text-blue-200">Preset 2</span>
                  <span className="text-[10px] font-mono font-bold text-blue-400">67%</span>
                </div>
                <span className="text-[11px] font-medium text-blue-400/90">Mid-Course (AVL Focus)</span>
                <span className="text-[10px] text-slate-500 mt-1">Nodes 01-07 done, 08 active</span>
              </button>

              <button
                type="button"
                onClick={() => onApplyPreset("preset-mastered")}
                disabled={isApplyingPreset}
                className="group flex flex-col items-start gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-left hover:border-emerald-500 hover:bg-emerald-500/10 transition-all disabled:opacity-50"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-bold text-emerald-300 group-hover:text-emerald-200">Preset 3</span>
                  <span className="text-[10px] font-mono font-bold text-emerald-400">100%</span>
                </div>
                <span className="text-[11px] font-medium text-emerald-400/90">Course Mastered</span>
                <span className="text-[10px] text-slate-500 mt-1">All 10 DSA nodes completed</span>
              </button>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#1a1f2c] text-xs">
              <span className="text-slate-400">
                Active Target: <span className="font-mono text-slate-200">{selectedStudent?.email}</span>
              </span>
              <button
                type="button"
                onClick={onRestoreSeed}
                className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-amber-400 transition-colors"
              >
                <RotateCcw className="size-3" />
                <span>Reset CS101 Seed</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column (col-span-5): Real-time Recent Activity Feed */}
        <div className="lg:col-span-5">
          <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4 h-full flex flex-col">
            <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
              <div className="flex items-center gap-2">
                <Clock className="size-4 text-blue-400" />
                <h2 className="text-sm font-bold text-slate-200">Recent Activity Feed</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSection("analytics")}
                className="text-[11px] font-semibold text-blue-400 hover:text-blue-300 flex items-center gap-0.5"
              >
                <span>View All Submissions</span>
                <ChevronRight className="size-3" />
              </button>
            </div>

            <div className="space-y-3 flex-1 overflow-y-auto pr-1">
              {/* Event 1 */}
              <div className="rounded-lg border border-[#1a1f2c] bg-[#0d0f17] p-3 space-y-1 hover:border-[#283247] transition-colors">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="size-3" />
                    Passed (5/5 Tests)
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">2 mins ago</span>
                </div>
                <div className="text-xs font-semibold text-slate-200">08-code: AVL Tree Left-Right Rotation</div>
                <div className="text-[11px] text-slate-400 flex items-center justify-between pt-1">
                  <span className="font-mono">student@offbyone.demo</span>
                  <span className="text-slate-500 font-mono">14ms • 4.2 MB</span>
                </div>
              </div>

              {/* Event 2 */}
              <div className="rounded-lg border border-[#1a1f2c] bg-[#0d0f17] p-3 space-y-1 hover:border-[#283247] transition-colors">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-purple-400 font-bold flex items-center gap-1">
                    <Sparkles className="size-3" />
                    Quiz Mastered (3/3)
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">12 mins ago</span>
                </div>
                <div className="text-xs font-semibold text-slate-200">08-quiz: Balanced BST Invariants & Properties</div>
                <div className="text-[11px] text-slate-400 font-mono">student@offbyone.demo</div>
              </div>

              {/* Event 3 */}
              <div className="rounded-lg border border-[#1a1f2c] bg-[#0d0f17] p-3 space-y-1 hover:border-[#283247] transition-colors">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-cyan-400 font-bold flex items-center gap-1">
                    <Zap className="size-3" />
                    Socratic Hint Served
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">25 mins ago</span>
                </div>
                <div className="text-xs font-semibold text-slate-200">Tier 2 Structural Hint on Invariant Balance Factor</div>
                <div className="text-[11px] text-slate-400 font-mono">guest_8a4f1 • AVL Rotation</div>
              </div>

              {/* Event 4 */}
              <div className="rounded-lg border border-[#1a1f2c] bg-[#0d0f17] p-3 space-y-1 hover:border-[#283247] transition-colors">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-amber-400 font-bold flex items-center gap-1">
                    <Database className="size-3" />
                    Document Indexed
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">1 hour ago</span>
                </div>
                <div className="text-xs font-semibold text-slate-200">CS102_OOP_Cpp_Syllabus_HCMUS.pdf</div>
                <div className="text-[11px] text-slate-400 font-mono">34 chunks vectorized • 5 nodes</div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#1a1f2c]">
              <button
                type="button"
                onClick={() => onNavigateSection("database")}
                className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-[#23293b] bg-[#0d0f17] py-2 text-xs font-semibold text-slate-300 hover:text-white hover:bg-[#151926] transition-colors"
              >
                <span>Browse Full Database Explorer</span>
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
