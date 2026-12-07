"use client"

import * as React from "react"
import {
  AlertCircle,
  Check,
  ChevronDown,
  Clock,
  CloudUpload,
  Database,
  FileText,
  Loader2,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
  Zap,
} from "lucide-react"
import {
  getIngestionEtaSummary,
  type CourseGroup,
  type RagFile,
  type RagFileRole,
} from "@/components/roadmap/ragTypes"
import {
  FileProgressBar,
  type RoadmapNodeOption,
} from "@/components/roadmap/RagGroupsSidebar"
import { getFileProgressDisplay } from "@/services"

export interface RagSourcesModalProps {
  open: boolean
  onClose: () => void
  activeGroup: CourseGroup | null
  activeGroupChunks: number
  nodeOptions: RoadmapNodeOption[]
  isProcessing: boolean
  uploadProgress?: { completed: number; total: number; currentFile?: string } | null
  isLoadingGroups?: boolean
  uploadError: string | null
  onUploadFilesToActiveGroup: (files: FileList | File[], role?: RagFileRole) => void
  onAddSampleCourses: () => void
  onToggleFileRole: (fileId: string) => void
  onUpdateFilePins: (fileId: string, pinnedNodeIds: string[]) => void
  onDeleteFile: (fileId: string) => void
  onRetryFile?: (fileId: string) => void
  retryingFileIds?: Set<string>
  onSyncRoadmap?: () => void
  isSyncingRoadmap?: boolean
}

function renderStatusMeta(file: RagFile) {
  if (file.status === "reading" || file.status === "indexing") {
    const progress = getFileProgressDisplay(file)
    if (file.stage === "queued") {
      return (
        <span className="inline-flex items-center font-mono text-[10px] text-[#64748B] dark:text-slate-400">
          <span className="truncate">{progress.label}</span>
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#7c3aed] dark:text-[#bb9af7]">
        <Loader2 className="size-2.5 animate-spin shrink-0" />
        <span className="truncate">{progress.label}</span>
      </span>
    )
  }
  if (file.status === "cached") {
    return (
      <span
        title="Loaded instantly from existing vectors"
        className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
      >
        <span className="size-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
        <span>{file.chunks} chunks</span>
        <span className="inline-flex items-center gap-0.5 text-[#0891b2] dark:text-[#7dcfff]">
          <Zap className="size-2.5" />
          Instant
        </span>
      </span>
    )
  }
  if (file.status === "error") {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-red-500 dark:text-red-400">
        <AlertCircle className="size-2.5" />
        Error
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
      <span className="size-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
      <span>{file.chunks} chunks</span>
    </span>
  )
}

function formatScopeLabel(pinnedNodeIds: string[], nodeOptions: RoadmapNodeOption[]): string {
  if (pinnedNodeIds.length === 0) return "All Nodes"
  if (pinnedNodeIds.length === 1) {
    const found = nodeOptions.find((n) => n.id === pinnedNodeIds[0])
    return found ? `${found.shortCode} ${found.label}` : "1 node"
  }
  return `${pinnedNodeIds.length} nodes`
}

function CompactScopeSelect({
  fileName,
  pinnedNodeIds,
  nodeOptions,
  onChange,
}: {
  fileName: string
  pinnedNodeIds: string[]
  nodeOptions: RoadmapNodeOption[]
  onChange: (nextIds: string[]) => void
}) {
  const [open, setOpen] = React.useState(false)
  const ref = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handleOutside)
    return () => document.removeEventListener("mousedown", handleOutside)
  }, [open])

  const isAllNodes = pinnedNodeIds.length === 0

  const toggleNode = (nodeId: string) => {
    if (pinnedNodeIds.includes(nodeId)) {
      onChange(pinnedNodeIds.filter((id) => id !== nodeId))
    } else {
      onChange([...pinnedNodeIds, nodeId])
    }
  }

  return (
    <div ref={ref} className="relative w-[150px] shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Scope for ${fileName}`}
        title={formatScopeLabel(pinnedNodeIds, nodeOptions)}
        className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-md border border-[#D1D8E3] dark:border-[#292e42] bg-[#F8FAFC] dark:bg-[#1a1b26] px-2 py-1 font-mono text-[10.5px] text-[#111827] dark:text-[#c0caf5] hover:border-[#7aa2f7] transition-colors"
      >
        <span className="flex min-w-0 items-center gap-1">
          <Pin className="size-3 shrink-0 text-[#4B5563] dark:text-[#7aa2f7]" />
          <span className="truncate">{formatScopeLabel(pinnedNodeIds, nodeOptions)}</span>
        </span>
        <ChevronDown
          className={`size-3 shrink-0 text-[#4B5563] dark:text-[#787c99] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-1 w-[220px] overflow-hidden rounded-lg border border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e] shadow-xl">
          <div className="max-h-[210px] overflow-y-auto p-1 custom-description-scrollbar">
            <button
              type="button"
              onClick={() => onChange([])}
              className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[10.5px] transition-colors ${
                isAllNodes
                  ? "bg-[#EEF2FF] text-[#4F46E5] dark:bg-[#7aa2f7]/15 dark:text-[#7aa2f7] font-bold"
                  : "text-[#111827] dark:text-[#c0caf5] hover:bg-[#F1F5F9] dark:hover:bg-[#1a1b26]"
              }`}
            >
              <span
                className={`flex size-3.5 shrink-0 items-center justify-center rounded border ${
                  isAllNodes
                    ? "border-[#4F46E5] bg-[#4F46E5] dark:border-[#7aa2f7] dark:bg-[#7aa2f7] text-white dark:text-[#16161e]"
                    : "border-[#94A3B8] dark:border-[#3b4261]"
                }`}
              >
                {isAllNodes && <Check className="size-2.5 stroke-[3]" />}
              </span>
              <span>All Nodes</span>
            </button>

            <div className="my-1 h-px bg-[#E2E8F0] dark:bg-[#292e42]" />

            {nodeOptions.map((opt) => {
              const checked = pinnedNodeIds.includes(opt.id)
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleNode(opt.id)}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[10.5px] transition-colors ${
                    checked
                      ? "bg-[#EEF2FF]/70 text-[#4F46E5] dark:bg-[#bb9af7]/10 dark:text-[#bb9af7] font-semibold"
                      : "text-[#111827] dark:text-[#c0caf5] hover:bg-[#F1F5F9] dark:hover:bg-[#1a1b26]"
                  }`}
                >
                  <span
                    className={`flex size-3.5 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? "border-[#4F46E5] bg-[#4F46E5] dark:border-[#bb9af7] dark:bg-[#bb9af7] text-white dark:text-[#16161e]"
                        : "border-[#94A3B8] dark:border-[#3b4261]"
                    }`}
                  >
                    {checked && <Check className="size-2.5 stroke-[3]" />}
                  </span>
                  <span className="truncate">
                    {opt.shortCode} {opt.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function RagSourcesModal({
  open,
  onClose,
  activeGroup,
  activeGroupChunks,
  nodeOptions,
  isProcessing,
  uploadProgress = null,
  isLoadingGroups = false,
  uploadError,
  onUploadFilesToActiveGroup,
  onAddSampleCourses,
  onToggleFileRole,
  onUpdateFilePins,
  onDeleteFile,
  onRetryFile,
  retryingFileIds,
  onSyncRoadmap,
  isSyncingRoadmap = false,
}: RagSourcesModalProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const [uploadRole, setUploadRole] = React.useState<RagFileRole>("lecture")

  React.useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [open, onClose])

  const files = activeGroup?.files || []
  const hasRoadmap = Boolean(activeGroup?.roadmap && nodeOptions.length > 0)
  const ingestionEta = React.useMemo(() => getIngestionEtaSummary(files), [files])
  const unsyncedCount = React.useMemo(() => {
    if (!hasRoadmap) return 0
    return files.filter(
      (f) =>
        (f.status === "indexed" || f.status === "cached") &&
        (!Array.isArray(f.pinnedNodeIds) || f.pinnedNodeIds.length === 0)
    ).length
  }, [files, hasRoadmap])

  if (!open) return null

  const showSyncBar = Boolean(onSyncRoadmap && ((hasRoadmap && unsyncedCount > 0) || isSyncingRoadmap))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Knowledge Sources"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[82vh] w-[92vw] max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#C5DCEF] bg-[#F8FBFE] shadow-2xl dark:border-[#292e42] dark:bg-[#1a1b26]"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,application/pdf"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onUploadFilesToActiveGroup(e.target.files, uploadRole)
            }
            e.target.value = ""
          }}
          className="hidden"
        />

        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#C5DCEF] bg-[#F5FAFE] px-5 py-3.5 dark:border-[#292e42] dark:bg-[#16161e]">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#8EC5E8] bg-[#D8EEFA] text-[#1D6FA5] dark:border-[#7aa2f7]/30 dark:bg-[#7aa2f7]/15 dark:text-[#7aa2f7]">
              <Database className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-bold text-[#0F2942] dark:text-white">
                  {activeGroup ? activeGroup.name : "No Active Course"}
                </h2>
                <span className="shrink-0 rounded-md border border-[#C5DCEF] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1D6FA5] dark:border-[#292e42] dark:bg-[#1a1b26] dark:text-[#7dcfff]">
                  Knowledge Sources
                </span>
              </div>
              <p className="mt-0.5 font-mono text-[11px] text-[#4B6B88] dark:text-slate-400">
                {files.length} {files.length === 1 ? "file" : "files"} ·{" "}
                <span className="font-semibold text-[#1D6FA5] dark:text-[#7aa2f7]">
                  {activeGroupChunks} chunks
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Knowledge Sources"
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#C5DCEF] bg-[#FFFFFF] text-[#4B6B88] hover:text-[#0F2942] dark:border-[#292e42] dark:bg-[#1a1b26] dark:text-slate-400 dark:hover:text-white transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        {uploadProgress && (
          <div className="shrink-0 space-y-1.5 border-b border-[#4F46E5]/25 bg-[#EEF2FF]/70 px-5 py-2.5 dark:border-[#7aa2f7]/25 dark:bg-[#7aa2f7]/10">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-mono font-semibold text-[#1D6FA5] dark:text-[#7aa2f7]">
                <Loader2 className="size-3 animate-spin shrink-0" />
                <span className="truncate">
                  Loading {uploadProgress.completed}/{uploadProgress.total} files
                  {uploadProgress.currentFile ? ` · ${uploadProgress.currentFile}` : "..."}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[10.5px] font-bold text-[#4F46E5] dark:text-[#7aa2f7] tabular-nums">
                {Math.round(
                  (uploadProgress.completed / Math.max(1, uploadProgress.total)) * 100
                )}
                %
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#CBD5E1]/70 dark:bg-[#24283b]">
              <div
                className="h-full rounded-full bg-[#4F46E5] dark:bg-[#7aa2f7] transition-all duration-300"
                style={{
                  width: `${Math.max(
                    6,
                    Math.round(
                      (uploadProgress.completed / Math.max(1, uploadProgress.total)) * 100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {showSyncBar && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-purple-500/25 bg-purple-500/10 px-5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-purple-900 dark:text-purple-200">
                {isSyncingRoadmap
                  ? "Syncing new documents with Roadmap..."
                  : `${unsyncedCount} new ${unsyncedCount === 1 ? "document" : "documents"} not synced with Roadmap`}
              </p>
              <p className="font-mono text-[10.5px] text-purple-700/80 dark:text-purple-300/70">
                Core courses: instant · New subjects: ~1–3 min
              </p>
            </div>
            <button
              type="button"
              disabled={isSyncingRoadmap || isProcessing}
              onClick={onSyncRoadmap}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-500/20 px-3 py-1.5 font-mono text-[11px] font-semibold text-purple-800 hover:bg-purple-500/30 disabled:cursor-not-allowed disabled:opacity-50 dark:text-purple-100 transition-colors"
            >
              {isSyncingRoadmap ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="size-3.5" />
              )}
              <span>{isSyncingRoadmap ? "Syncing..." : "Sync Roadmap"}</span>
            </button>
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#C5DCEF]/80 overflow-hidden dark:divide-[#292e42] md:grid-cols-12 md:divide-x md:divide-y-0">
          <div className="flex flex-col justify-between gap-4 overflow-y-auto p-5 md:col-span-5 custom-description-scrollbar">
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  if (!isProcessing) setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDragging(false)
                  if (!isProcessing && e.dataTransfer.files?.length) {
                    onUploadFilesToActiveGroup(e.dataTransfer.files, uploadRole)
                  }
                }}
                onClick={() => {
                  if (!isProcessing) fileInputRef.current?.click()
                }}
                className={`flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed p-5 text-center transition-all ${
                  isDragging
                    ? "border-[#4F46E5] bg-[#EEF2FF] dark:border-[#bb9af7] dark:bg-[#bb9af7]/10"
                    : "border-[#94A3B8]/80 bg-[#FFFFFF] hover:border-[#4F46E5] dark:border-[#3b4261] dark:bg-[#16161e]/70 dark:hover:border-[#7aa2f7]/70"
                }`}
              >
                <div className="mb-2.5 flex size-10 items-center justify-center rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] dark:border-[#7aa2f7]/30 dark:bg-[#7aa2f7]/15 dark:text-[#7aa2f7]">
                  <CloudUpload className="size-5 stroke-[1.75]" />
                </div>

                <p className="text-xs font-bold text-[#0F2942] dark:text-white">
                  {activeGroup
                    ? `Add PDFs to "${activeGroup.name}"`
                    : "Drop Syllabus or Lecture PDFs here"}
                </p>
                <p className="mt-1 text-[11px] text-[#64748B] dark:text-slate-400">
                  Drag &amp; drop multi-file PDFs or browse below
                </p>

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mt-3.5 inline-flex items-center rounded-lg border border-[#D1D8E3] bg-[#F8FAFC] p-0.5 font-mono text-[10.5px] dark:border-[#292e42] dark:bg-[#1a1b26]"
                >
                  <button
                    type="button"
                    onClick={() => setUploadRole("lecture")}
                    className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition-colors ${
                      uploadRole === "lecture"
                        ? "bg-[#4F46E5] text-white dark:bg-[#7aa2f7] dark:text-[#16161e]"
                        : "text-[#4B5563] hover:text-[#111827] dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    Lecture
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadRole("syllabus")}
                    className={`cursor-pointer rounded-md px-3 py-1 font-semibold transition-colors ${
                      uploadRole === "syllabus"
                        ? "bg-[#4F46E5] text-white dark:bg-[#bb9af7] dark:text-[#16161e]"
                        : "text-[#4B5563] hover:text-[#111827] dark:text-slate-400 dark:hover:text-white"
                    }`}
                  >
                    Syllabus
                  </button>
                </div>

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mt-3.5 flex w-full flex-wrap items-center justify-center gap-2"
                >
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#4F46E5] px-3 text-xs font-semibold text-white hover:bg-[#4338CA] disabled:opacity-50 dark:bg-[#7aa2f7] dark:text-[#16161e] dark:hover:bg-[#89b4fa] transition-colors"
                  >
                    <CloudUpload className="size-3.5" />
                    <span>Choose PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={onAddSampleCourses}
                    className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[#C5DCEF] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#1D6FA5] hover:bg-[#EEF6FC] disabled:opacity-50 dark:border-[#3b4261] dark:bg-[#1a1b26] dark:text-[#c0caf5] dark:hover:bg-[#24283b] transition-colors"
                  >
                    <Plus className="size-3.5" />
                    <span>Add Sample</span>
                  </button>
                </div>
              </div>

              {ingestionEta && ingestionEta.activeCount > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 px-3 py-2 font-mono text-[10.5px] text-[#1D6FA5] dark:text-[#7dcfff]">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Clock className="size-3.5 shrink-0" />
                    <span className="truncate">
                      Indexing {ingestionEta.activeCount} file(s)
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold">{ingestionEta.etaLabel}</span>
                </div>
              )}

              {uploadError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>

            <p className="text-center font-mono text-[10.5px] text-[#64748B] dark:text-slate-500">
              Academic PDFs only · Originals stay private.
            </p>
          </div>

          <div className="flex min-h-0 flex-col overflow-hidden md:col-span-7">
            <div className="flex shrink-0 items-center justify-between border-b border-[#C5DCEF]/70 bg-[#F5FAFE]/70 px-5 py-2.5 dark:border-[#292e42] dark:bg-[#16161e]/50">
              <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#4B6B88] dark:text-slate-400">
                Indexed Knowledge Documents
              </span>
              <span className="font-mono text-[11px] font-semibold text-[#1D6FA5] dark:text-[#7aa2f7] tabular-nums">
                {files.length} {files.length === 1 ? "file" : "files"}
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2 custom-description-scrollbar">
              {isLoadingGroups ? (
                <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#64748B] dark:text-slate-400">
                  <Loader2 className="size-4 animate-spin" />
                  <span>Loading documents...</span>
                </div>
              ) : files.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C5DCEF] bg-[#FFFFFF]/60 px-6 py-12 text-center dark:border-[#292e42] dark:bg-[#16161e]/40">
                  <FileText className="mb-2 size-7 text-[#94A3B8] dark:text-slate-500" />
                  <p className="text-xs font-semibold text-[#0F2942] dark:text-slate-200">
                    No documents uploaded yet
                  </p>
                  <p className="mt-1 text-[11px] text-[#64748B] dark:text-slate-400">
                    Upload your course syllabus or lecture PDFs on the left to ground this Roadmap.
                  </p>
                </div>
              ) : (
                files.map((file) => {
                  const isRetrying = Boolean(retryingFileIds?.has(file.id))
                  return (
                    <div
                      key={file.id}
                      className="rounded-xl border border-[#C5DCEF]/90 bg-[#FFFFFF] px-3 py-2.5 transition-colors hover:border-[#8EC5E8] dark:border-[#292e42] dark:bg-[#16161e]/80 dark:hover:border-[#3b4261]"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#EEF6FC] text-[#1D6FA5] dark:bg-[#1f2335] dark:text-[#7aa2f7]">
                            <FileText className="size-3.5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              title={file.name}
                              className="truncate text-xs font-semibold text-[#0F2942] dark:text-[#c0caf5]"
                            >
                              {file.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] text-[#64748B] dark:text-slate-400">
                                {file.sizeLabel}
                              </span>
                              <span className="text-[#94A3B8] dark:text-slate-600">·</span>
                              {renderStatusMeta(file)}
                              <button
                                type="button"
                                onClick={() => onToggleFileRole(file.id)}
                                title="Click to toggle Lecture / Syllabus role"
                                className={`cursor-pointer rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-colors ${
                                  file.role === "syllabus"
                                    ? "bg-purple-500/15 text-purple-700 hover:bg-purple-500/25 dark:text-purple-300"
                                    : "bg-sky-500/12 text-[#1D6FA5] hover:bg-sky-500/20 dark:bg-[#7aa2f7]/15 dark:text-[#7dcfff]"
                                }`}
                              >
                                {file.role}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {nodeOptions.length > 0 && (
                            <CompactScopeSelect
                              fileName={file.name}
                              pinnedNodeIds={file.pinnedNodeIds || []}
                              nodeOptions={nodeOptions}
                              onChange={(nextIds) => onUpdateFilePins(file.id, nextIds)}
                            />
                          )}

                          {file.status === "error" && onRetryFile && (
                            <button
                              type="button"
                              disabled={isRetrying}
                              onClick={() => onRetryFile(file.id)}
                              title="Retry indexing"
                              className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-amber-500/35 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300 transition-colors"
                            >
                              {isRetrying ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="size-3.5" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onDeleteFile(file.id)}
                            aria-label={`Delete ${file.name}`}
                            title="Delete document"
                            className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-[#64748B] hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500 dark:text-slate-500 dark:hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-1.5">
                        <FileProgressBar file={file} />
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
