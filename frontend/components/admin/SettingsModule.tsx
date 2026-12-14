"use client"

import * as React from "react"
import {
  Settings,
  Shield,
  Activity,
  RotateCcw,
  Trash2,
  Download,
  Search,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  Database,
  Lock,
  Save,
} from "lucide-react"

export interface AuditLogEntry {
  id: string
  timestamp: string
  category: "DATABASE" | "PRESET" | "CURRICULUM" | "USER_ROLE" | "AI_CONFIG" | "SYSTEM"
  description: string
  operator: string
  status: "SUCCESS" | "FAILED"
}

interface SettingsModuleProps {
  auditLogs: AuditLogEntry[]
  onClearLogs: () => void
  onRestoreSeed: () => void
  onClearCache: () => void
  onShowToast: (msg: string) => void
}

export function SettingsModule({
  auditLogs,
  onClearLogs,
  onRestoreSeed,
  onClearCache,
  onShowToast,
}: SettingsModuleProps) {
  const [activeSubTab, setActiveSubTab] = React.useState<"settings" | "audit">("settings")
  const [sandboxTimeout, setSandboxTimeout] = React.useState<number>(2000)
  const [sandboxMemory, setSandboxMemory] = React.useState<number>(256)
  const [maintenanceMode, setMaintenanceMode] = React.useState<boolean>(false)
  const [rateLimitGuest, setRateLimitGuest] = React.useState<number>(10)
  const [rateLimitUser, setRateLimitUser] = React.useState<number>(60)
  const [logSearch, setLogSearch] = React.useState<string>("")

  const handleSaveSettings = () => {
    try {
      localStorage.setItem(
        "offbyone_system_settings",
        JSON.stringify({ sandboxTimeout, sandboxMemory, maintenanceMode, rateLimitGuest, rateLimitUser })
      )
      onShowToast("System settings saved successfully!")
    } catch {
      onShowToast("Settings updated for active session.")
    }
  }

  const handleExportLogs = () => {
    const blob = new Blob([JSON.stringify(auditLogs, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `audit_logs_${new Date().toISOString().substring(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    onShowToast("Audit logs exported to JSON!")
  }

  const filteredLogs = React.useMemo(() => {
    if (!logSearch.trim()) return auditLogs
    return auditLogs.filter(
      (l) =>
        l.description.toLowerCase().includes(logSearch.toLowerCase()) ||
        l.category.toLowerCase().includes(logSearch.toLowerCase()) ||
        l.operator.toLowerCase().includes(logSearch.toLowerCase())
    )
  }, [auditLogs, logSearch])

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1e2433] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <span>System Settings & Audit Logs</span>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300 border border-slate-700">
              Operations
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Manage sandbox execution bounds, rate limits, maintenance flags, and inspect chronological administrator audit trails.
          </p>
        </div>

        {/* Sub-tab pills */}
        <div className="flex items-center rounded-lg border border-[#23293b] bg-[#0d0f17] p-1">
          <button
            type="button"
            onClick={() => setActiveSubTab("settings")}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition-all ${
              activeSubTab === "settings"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            System Settings
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("audit")}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition-all ${
              activeSubTab === "audit"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Audit Logs ({auditLogs.length})
          </button>
        </div>
      </div>

      {activeSubTab === "settings" ? (
        <div className="space-y-5">
          {/* Maintenance Banner Preview */}
          {maintenanceMode && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-center justify-between text-amber-300 text-xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0 text-amber-400" />
                <span>
                  <strong>Maintenance Mode Active:</strong> Student workspace submissions are currently paused. Only Admins can modify datasets.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMaintenanceMode(false)}
                className="rounded-md border border-amber-500/40 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/30"
              >
                Deactivate
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* C++ Sandbox Configuration */}
            <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Shield className="size-4 text-blue-400" />
                  <span>C++ Execution Sandbox Boundaries</span>
                </h2>
                <span className="text-[11px] font-mono text-slate-400">Docker Isolated</span>
              </div>

              <div className="space-y-4 text-xs">
                <div>
                  <label className="font-bold text-slate-300">Max Execution Timeout (ms)</label>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Submissions exceeding this duration trigger Time Limit Exceeded (TLE).
                  </p>
                  <input
                    type="number"
                    value={sandboxTimeout}
                    onChange={(e) => setSandboxTimeout(Number(e.target.value) || 2000)}
                    className="mt-1.5 w-full rounded-lg border border-[#23293b] bg-[#0d0f17] px-3 py-1.5 font-mono text-slate-200 outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-300">Container Memory Limit (MB)</label>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    RAM cap per test execution process to prevent out-of-memory crashes.
                  </p>
                  <input
                    type="number"
                    value={sandboxMemory}
                    onChange={(e) => setSandboxMemory(Number(e.target.value) || 256)}
                    className="mt-1.5 w-full rounded-lg border border-[#23293b] bg-[#0d0f17] px-3 py-1.5 font-mono text-slate-200 outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-300">Disallowed Header Guards</label>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    System headers blocked by compilation pre-check parser.
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                    <span className="rounded bg-rose-500/10 text-rose-400 px-2 py-0.5 border border-rose-500/20">
                      &lt;sys/socket.h&gt;
                    </span>
                    <span className="rounded bg-rose-500/10 text-rose-400 px-2 py-0.5 border border-rose-500/20">
                      &lt;unistd.h&gt;
                    </span>
                    <span className="rounded bg-rose-500/10 text-rose-400 px-2 py-0.5 border border-rose-500/20">
                      system()
                    </span>
                    <span className="rounded bg-rose-500/10 text-rose-400 px-2 py-0.5 border border-rose-500/20">
                      fork()
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Rate Limiting & Operations */}
            <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Sliders className="size-4 text-purple-400" />
                  <span>Platform Rate Limits & Safety</span>
                </h2>
                <span className="text-[11px] font-mono text-slate-400">Sliding Window</span>
              </div>

              <div className="space-y-4 text-xs">
                {/* Maintenance toggle */}
                <div className="flex items-center justify-between rounded-lg border border-[#1e2433] bg-[#0d0f17] p-3">
                  <div>
                    <div className="font-bold text-slate-200">Maintenance Mode</div>
                    <div className="text-[11px] text-slate-500">Show maintenance banner to non-admin visitors</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMaintenanceMode(!maintenanceMode)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                      maintenanceMode ? "bg-amber-500" : "bg-slate-700"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                        maintenanceMode ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-300">Guest Rate Limit (req/min)</label>
                    <input
                      type="number"
                      value={rateLimitGuest}
                      onChange={(e) => setRateLimitGuest(Number(e.target.value) || 10)}
                      className="mt-1.5 w-full rounded-lg border border-[#23293b] bg-[#0d0f17] px-3 py-1.5 font-mono text-slate-200 outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-300">Registered Rate Limit (req/min)</label>
                    <input
                      type="number"
                      value={rateLimitUser}
                      onChange={(e) => setRateLimitUser(Number(e.target.value) || 60)}
                      className="mt-1.5 w-full rounded-lg border border-[#23293b] bg-[#0d0f17] px-3 py-1.5 font-mono text-slate-200 outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                {/* Maintenance actions */}
                <div className="pt-2 border-t border-[#1a1f2c] space-y-2">
                  <span className="font-bold text-slate-300">System Maintenance Actions</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={onClearCache}
                      className="flex items-center gap-1.5 rounded-lg border border-[#293247] bg-[#0d0f17] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white hover:border-slate-500 transition-colors"
                    >
                      <RotateCcw className="size-3 text-cyan-400" />
                      <span>Clear Session Storage</span>
                    </button>
                    <button
                      type="button"
                      onClick={onRestoreSeed}
                      className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
                    >
                      <Database className="size-3 text-amber-400" />
                      <span>Restore CS101 Seed</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveSettings}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 transition-colors shadow-sm"
            >
              <Save className="size-3.5" />
              <span>Save System Settings</span>
            </button>
          </div>
        </div>
      ) : (
        /* Sub-tab 2: Audit Logs */
        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1a1f2c] pb-3">
            <div className="flex items-center gap-2">
              <Activity className="size-4 text-blue-400" />
              <h2 className="text-sm font-bold text-slate-200">Session Audit Logs</h2>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-mono text-slate-400">
                {filteredLogs.length} events
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter audit log..."
                  className="w-48 rounded-lg border border-[#23293b] bg-[#0d0f17] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="button"
                onClick={handleExportLogs}
                className="flex items-center gap-1.5 rounded-lg border border-[#23293b] bg-[#0d0f17] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors"
              >
                <Download className="size-3 text-blue-400" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={onClearLogs}
                className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
                title="Clear Session Audit Logs"
              >
                <Trash2 className="size-3" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#1e2433]">
            <table className="w-full text-left text-xs text-slate-300 font-mono">
              <thead className="bg-[#0d0f17] text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-b border-[#1e2433]">
                <tr>
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3">Operator</th>
                  <th className="py-2.5 px-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a1f2c]">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500 font-sans">
                      No audit events recorded for current session.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#161a27] transition-colors">
                      <td className="py-2.5 px-3 text-slate-500 text-[11px]">{log.timestamp}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold border ${
                            log.category === "PRESET"
                              ? "bg-purple-500/10 text-purple-400 border-purple-500/30"
                              : log.category === "DATABASE"
                              ? "bg-blue-500/10 text-blue-400 border-blue-500/30"
                              : log.category === "USER_ROLE"
                              ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/30"
                              : log.category === "CURRICULUM"
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                              : "bg-amber-500/10 text-amber-400 border-amber-500/30"
                          }`}
                        >
                          [{log.category}]
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-200 font-sans">{log.description}</td>
                      <td className="py-2.5 px-3 text-slate-400 text-[11px]">{log.operator}</td>
                      <td className="py-2.5 px-3 text-right">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                          <CheckCircle2 className="size-3" />
                          <span>{log.status}</span>
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
