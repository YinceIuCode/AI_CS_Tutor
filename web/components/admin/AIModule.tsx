"use client"

import * as React from "react"
import {
  Cpu,
  Database,
  Layers,
  Loader2,
  RefreshCw,
  Server,
  Sparkles,
  Zap,
} from "lucide-react"
import { fetchAdminAiStatus, type AdminAiStatusResponse } from "@/services/adminService"

interface AIModuleProps {
  onShowToast: (msg: string) => void
}

export function AIModule({ onShowToast }: AIModuleProps) {
  const [status, setStatus] = React.useState<AdminAiStatusResponse | null>(null)
  const [loading, setLoading] = React.useState<boolean>(true)
  const [error, setError] = React.useState<string | null>(null)

  const loadStatus = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchAdminAiStatus()
      setStatus(data)
    } catch (err: any) {
      const msg = err?.message || "Failed to fetch live AI status."
      setError(msg)
      onShowToast(msg)
    } finally {
      setLoading(false)
    }
  }, [onShowToast])

  React.useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const models = status?.models
  const stats = status?.stats
  const embeddingProvider = models?.embedding_provider || "Ollama Local"
  const fastProvider = models?.fast_llm_provider || "Ollama Local"
  const strongProvider =
    models?.strong_llm_provider ||
    (models?.use_external_llm ? "University 27B API" : fastProvider)
  const embeddingExecLabel =
    embeddingProvider === "Ollama Local"
      ? models?.embedding_num_gpu === null || models?.embedding_num_gpu === undefined
        ? "Ollama Local (Full GPU)"
        : models.embedding_num_gpu === 0
        ? "Ollama Local (CPU)"
        : `Ollama Local (num_gpu=${models.embedding_num_gpu})`
      : `${embeddingProvider} (${models?.embedding_dimensions || 1024}d · batch ${models?.embedding_batch_size || 32})`

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1e2433] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <span>AI Architecture &amp; RAG Telemetry</span>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/20">
              Live Config
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time model routing configuration and Delta Embedding deduplication metrics from the backend.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadStatus()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#23293b] bg-[#141824] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-blue-500/50 hover:text-white disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {loading && !status ? (
        <div className="flex items-center justify-center rounded-xl border border-[#1e2433] bg-[#121520] py-16 text-xs text-slate-400 gap-2">
          <Loader2 className="size-4 animate-spin text-blue-400" />
          <span>Loading live AI configuration...</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
                    <Zap className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-100">Embedding Tier</p>
                    <p className="text-[10.5px] text-slate-400">RAG &amp; Delta Embedding</p>
                  </div>
                </div>
                <span className="size-2 rounded-full bg-emerald-400" />
              </div>
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] px-3 py-2 font-mono text-xs text-cyan-300 truncate" title={models?.embedding_model}>
                {models?.embedding_model || "bge-m3"}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span>Provider</span>
                <span className="truncate text-slate-200">{embeddingExecLabel}</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-lg border border-purple-500/30 bg-purple-500/10 text-purple-400">
                    <Cpu className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-100">Fast LLM</p>
                    <p className="text-[10.5px] text-slate-400">Theory, Quiz &amp; OffByOne AI Fallback</p>
                  </div>
                </div>
                <span className="size-2 rounded-full bg-emerald-400" />
              </div>
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] px-3 py-2 font-mono text-xs text-purple-300 truncate" title={models?.fast_llm_model}>
                {models?.fast_llm_model || "qwen2.5-coder:7b"}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span>Provider</span>
                <span className="truncate text-slate-200">{fastProvider}</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex size-8 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-500/10 text-blue-400">
                    <Server className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-100">Strong Reasoning LLM</p>
                    <p className="text-[10.5px] text-slate-400">DAG, Coding &amp; OffByOne AI Chat</p>
                  </div>
                </div>
                <span
                  className={`size-2 rounded-full ${
                    models?.use_external_llm ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
              </div>
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] px-3 py-2 font-mono text-xs text-blue-300 truncate" title={models?.strong_llm_model}>
                {models?.strong_llm_model || "qwen2.5-coder:7b"}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span>Provider</span>
                <span className="truncate text-slate-200">
                  {strongProvider}
                  {models?.use_external_llm && models?.external_fallback_to_ollama
                    ? ` + ${fastProvider} Fallback`
                    : ""}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <Database className="size-4 text-emerald-400" />
                <span>Shared Knowledge &amp; Delta Embedding Stats</span>
              </h2>
              {status?.checkedAt && (
                <span className="font-mono text-[10.5px] text-slate-500">
                  Synced {new Date(status.checkedAt).toLocaleTimeString()}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-4">
                <span className="text-[11px] text-slate-400">Knowledge Documents</span>
                <p className="mt-1.5 font-mono text-2xl font-bold text-slate-100">
                  {(stats?.documents_count ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-4">
                <span className="text-[11px] text-slate-400">Total Chunks</span>
                <p className="mt-1.5 font-mono text-2xl font-bold text-cyan-300">
                  {(stats?.chunks_count ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-4">
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Layers className="size-3 text-purple-400" />
                  Unique Content Hashes
                </span>
                <p className="mt-1.5 font-mono text-2xl font-bold text-purple-300">
                  {(stats?.unique_content_hashes ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-4">
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Sparkles className="size-3 text-emerald-400" />
                  Delta Cache Hits Saved
                </span>
                <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-400">
                  {(stats?.dedup_saved_chunks ?? 0).toLocaleString()}
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
