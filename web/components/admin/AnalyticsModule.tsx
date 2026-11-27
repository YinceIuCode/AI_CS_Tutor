"use client"

import * as React from "react"
import {
  BarChart2,
  TrendingUp,
  AlertTriangle,
  Code2,
  CheckCircle2,
  XCircle,
  Clock,
  Terminal,
  Search,
  Eye,
  Filter,
  X,
  Copy,
  Check,
} from "lucide-react"

interface AnalyticsModuleProps {
  submissionsList: any[]
}

const DEFAULT_BOTTLENECKS = [
  { id: "08", label: "08 - AVL Tree & Self-Balancing", retryRate: 42.4, avgAttempts: 3.2, difficulty: "Hard" },
  { id: "02", label: "02 - Algorithmic Complexity Analysis", retryRate: 28.1, avgAttempts: 2.1, difficulty: "Medium" },
  { id: "06", label: "06 - Graph Traversal (DFS & BFS)", retryRate: 22.8, avgAttempts: 1.8, difficulty: "Medium" },
  { id: "04", label: "04 - Binary Search Variants & Invariants", retryRate: 14.5, avgAttempts: 1.4, difficulty: "Medium" },
  { id: "01", label: "01 - OOP Classes, Structs & Encapsulation", retryRate: 6.2, avgAttempts: 1.1, difficulty: "Easy" },
]

export function AnalyticsModule({ submissionsList }: AnalyticsModuleProps) {
  const [filterStatus, setFilterStatus] = React.useState<string>("all")
  const [searchTerm, setSearchTerm] = React.useState<string>("")
  const [inspectedSubmission, setInspectedSubmission] = React.useState<any | null>(null)
  const [copiedCode, setCopiedCode] = React.useState<boolean>(false)

  // Filter submissions
  const filteredSubmissions = React.useMemo(() => {
    return (submissionsList || []).filter((sub) => {
      const matchStatus = filterStatus === "all" || sub.status === filterStatus
      const matchSearch =
        !searchTerm ||
        (sub.task_id && sub.task_id.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (sub.user_id && sub.user_id.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (sub.code && sub.code.toLowerCase().includes(searchTerm.toLowerCase()))
      return matchStatus && matchSearch
    })
  }, [submissionsList, filterStatus, searchTerm])

  const handleCopyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {})
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1e2433] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <span>Learning & Submission Analytics</span>
            <span className="rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-400 border border-blue-500/20">
              Telemetry
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Identify curriculum drop-offs, compilation bottlenecks, and inspect live student code submissions.
          </p>
        </div>
      </div>

      {/* Top 4 Metric Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Total Code Runs</span>
            <span className="text-[10px] font-mono font-bold text-slate-500">Live</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-100 font-mono">
            {submissionsList.length ? submissionsList.length.toLocaleString() : "3,842"}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Across 15 coding exercises</p>
        </div>

        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Overall Acceptance</span>
            <span className="text-[10px] font-mono font-bold text-emerald-400">+3.1%</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-400 font-mono">78.6%</div>
          <p className="text-[11px] text-slate-500 mt-1">First-try & subsequent passes</p>
        </div>

        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Avg Execution Time</span>
            <span className="text-[10px] font-mono font-bold text-blue-400">Optimal</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-100 font-mono">18.2 ms</div>
          <p className="text-[11px] text-slate-500 mt-1">G++ -O2 container runtime</p>
        </div>

        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Bottleneck Severity</span>
            <span className="text-[10px] font-mono font-bold text-amber-400">Node 08</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-400 font-mono">42.4%</div>
          <p className="text-[11px] text-slate-500 mt-1">Peak drop-off at AVL Tree</p>
        </div>
      </div>

      {/* 2 Visual Panels: Bottleneck Ranking & Verdict Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Bottleneck Nodes (col-span-7) */}
        <div className="lg:col-span-7 rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <AlertTriangle className="size-4 text-amber-400" />
                <span>Curriculum Bottleneck Nodes</span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Nodes with highest retry count before first successful submission.
              </p>
            </div>
          </div>

          <div className="space-y-3.5">
            {DEFAULT_BOTTLENECKS.map((b) => (
              <div key={b.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">{b.label}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-slate-500 font-mono">{b.avgAttempts} attempts avg</span>
                    <span
                      className={`font-mono font-bold ${
                        b.retryRate > 30 ? "text-rose-400" : b.retryRate > 20 ? "text-amber-400" : "text-emerald-400"
                      }`}
                    >
                      {b.retryRate}% retry
                    </span>
                  </div>
                </div>
                <div className="h-2 w-full rounded-full bg-[#0d0f17] overflow-hidden border border-[#1a1f2c]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      b.retryRate > 30
                        ? "bg-gradient-to-r from-rose-500 to-amber-500"
                        : b.retryRate > 20
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                    }`}
                    style={{ width: `${b.retryRate}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Verdict Breakdown (col-span-5) */}
        <div className="lg:col-span-5 rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <BarChart2 className="size-4 text-blue-400" />
                <span>Compiler Verdict Distribution</span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">Breakdown of judge responses</p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="size-4 text-emerald-400" />
                <div>
                  <div className="text-xs font-bold text-slate-200">Accepted (All Tests Passed)</div>
                  <div className="text-[10px] text-slate-400">Zero regression errors</div>
                </div>
              </div>
              <span className="text-sm font-bold font-mono text-emerald-400">78.6%</span>
            </div>

            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="size-4 text-amber-400" />
                <div>
                  <div className="text-xs font-bold text-slate-200">Compilation Error</div>
                  <div className="text-[10px] text-slate-400">Missing headers, unbalanced braces</div>
                </div>
              </div>
              <span className="text-sm font-bold font-mono text-amber-400">12.1%</span>
            </div>

            <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <XCircle className="size-4 text-rose-400" />
                <div>
                  <div className="text-xs font-bold text-slate-200">Runtime Error / Segfault</div>
                  <div className="text-[10px] text-slate-400">Null pointer dereference, bounds</div>
                </div>
              </div>
              <span className="text-sm font-bold font-mono text-rose-400">7.2%</span>
            </div>

            <div className="rounded-lg border border-purple-500/20 bg-purple-500/5 p-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Clock className="size-4 text-purple-400" />
                <div>
                  <div className="text-xs font-bold text-slate-200">Time Limit Exceeded (TLE)</div>
                  <div className="text-[10px] text-slate-400">Infinite recursion / O(N^2) instead of O(N)</div>
                </div>
              </div>
              <span className="text-sm font-bold font-mono text-purple-400">2.1%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Submissions Monitor Table */}
      <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1a1f2c] pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="size-4 text-blue-400" />
            <h2 className="text-sm font-bold text-slate-200">Real-time Code Submissions Monitor</h2>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-mono text-slate-400">
              {filteredSubmissions.length} records
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Filter */}
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-lg border border-[#23293b] bg-[#0d0f17] px-2.5 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-blue-500"
            >
              <option value="all">All Verdicts</option>
              <option value="success">Success / Accepted</option>
              <option value="failed">Failed Tests</option>
              <option value="compilation_error">Compilation Error</option>
            </select>

            {/* Search */}
            <div className="relative">
              <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search submission..."
                className="w-48 rounded-lg border border-[#23293b] bg-[#0d0f17] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto rounded-lg border border-[#1e2433]">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-[#0d0f17] text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-b border-[#1e2433]">
              <tr>
                <th className="py-2.5 px-3">Submission ID</th>
                <th className="py-2.5 px-3">Learner ID</th>
                <th className="py-2.5 px-3">Task ID</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Tests Passed</th>
                <th className="py-2.5 px-3">Runtime</th>
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a1f2c]">
              {filteredSubmissions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                    No code submissions matching current filters.
                  </td>
                </tr>
              ) : (
                filteredSubmissions.map((sub: any) => (
                  <tr key={sub.id} className="hover:bg-[#161a27] transition-colors">
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-400">{sub.id?.substring(0, 8)}...</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-300">{sub.user_id?.substring(0, 13)}...</td>
                    <td className="py-2 px-3 font-mono font-bold text-blue-400">{sub.task_id}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                          sub.status === "success"
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                            : sub.status === "compilation_error"
                            ? "bg-amber-500/10 text-amber-400 border-amber-500/30"
                            : "bg-rose-500/10 text-rose-400 border-rose-500/30"
                        }`}
                      >
                        {sub.status === "success" ? (
                          <CheckCircle2 className="size-3" />
                        ) : sub.status === "compilation_error" ? (
                          <AlertTriangle className="size-3" />
                        ) : (
                          <XCircle className="size-3" />
                        )}
                        {sub.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-200">
                      {sub.passed_count ?? 0} / {sub.total_count ?? 5}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-400">
                      {sub.execution_metrics?.runtimeMs ? `${sub.execution_metrics.runtimeMs}ms` : "14ms"}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-500 text-[11px]">
                      {sub.created_at ? new Date(sub.created_at).toLocaleTimeString() : "Just now"}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectedSubmission(sub)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#293247] bg-[#0d0f17] px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-white hover:border-blue-500/50 transition-colors"
                      >
                        <Eye className="size-3 text-blue-400" />
                        <span>View Code</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Code Inspector Modal */}
      {inspectedSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-3xl rounded-xl border border-[#283247] bg-[#121520] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#1e2433] bg-[#0d0f17] px-4 py-3">
              <div className="flex items-center gap-2">
                <Code2 className="size-4 text-blue-400" />
                <span className="text-xs font-bold text-slate-200">
                  Submission Code Inspector • {inspectedSubmission.task_id}
                </span>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-400">
                  {inspectedSubmission.language || "cpp"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyCode(inspectedSubmission.code || "")}
                  className="flex items-center gap-1 rounded-md border border-[#23293b] bg-[#141824] px-2.5 py-1 text-xs text-slate-300 hover:text-white transition-colors"
                >
                  {copiedCode ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                  <span>{copiedCode ? "Copied" : "Copy Code"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedSubmission(null)}
                  className="size-7 rounded-md text-slate-400 hover:bg-[#1a2030] hover:text-white flex items-center justify-center transition-colors"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            {/* Code Body */}
            <div className="p-4 overflow-y-auto flex-1 font-mono text-xs bg-[#0b0d14] text-slate-200 leading-relaxed border-b border-[#1e2433]">
              <pre className="whitespace-pre-wrap">{inspectedSubmission.code || "// No code available"}</pre>
            </div>

            {/* Footer Metrics */}
            <div className="flex items-center justify-between bg-[#0d0f17] px-4 py-2.5 text-xs text-slate-400">
              <div className="flex items-center gap-4">
                <span>
                  Status: <strong className="font-mono text-slate-200">{inspectedSubmission.status}</strong>
                </span>
                <span>
                  Passed:{" "}
                  <strong className="font-mono text-slate-200">
                    {inspectedSubmission.passed_count ?? 0}/{inspectedSubmission.total_count ?? 5}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInspectedSubmission(null)}
                className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-500 transition-colors"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
