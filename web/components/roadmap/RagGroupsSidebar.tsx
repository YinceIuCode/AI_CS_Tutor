"use client"

import * as React from "react"
import {
  Check,
  ChevronDown,
  CloudUpload,
  FileText,
  Loader2,
  Pin,
  Plus,
  Trash2,
  Zap,
} from "lucide-react"
import { type CourseGroup, type RagFile } from "@/components/roadmap/ragTypes"

export interface RoadmapNodeOption {
  id: string
  shortCode: string
  label: string
}

export interface RagGroupsSidebarProps {
  activeGroup: CourseGroup | null
  nodeOptions: RoadmapNodeOption[]
  isProcessing: boolean
  uploadError: string | null
  onUploadFilesToActiveGroup: (files: FileList | File[]) => void
  onAddSampleCourses: () => void
  onToggleFileRole: (fileId: string) => void
  onUpdateFilePins: (fileId: string, pinnedNodeIds: string[]) => void
  onDeleteFile: (fileId: string) => void
}

function renderFileStatusBadge(file: RagFile) {
  if (file.status === "reading") {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#7aa2f7]">
        <Loader2 className="size-2.5 animate-spin" />
        Reading...
      </span>
    )
  }
  if (file.status === "indexing") {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#bb9af7]">
        <Loader2 className="size-2.5 animate-spin" />
        Indexing (CPU)...
      </span>
    )
  }
  if (file.status === "cached") {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-amber-400">
        <Zap className="size-2.5" />
        Cached ({file.chunks})
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-emerald-400">
      <span className="size-1.5 rounded-full bg-emerald-400" />
      {file.chunks} chunks
    </span>
  )
}

function formatPinSummary(pinnedNodeIds: string[], nodeOptions: RoadmapNodeOption[]): string {
  if (pinnedNodeIds.length === 0) return "Scope: All Nodes"
  if (pinnedNodeIds.length === 1) {
    const found = nodeOptions.find((n) => n.id === pinnedNodeIds[0])
    return found ? `Pin: ${found.shortCode} ${found.label}` : "Pinned: 1 node"
  }
  if (pinnedNodeIds.length === 2) {
    const matched = pinnedNodeIds
      .map((id) => nodeOptions.find((n) => n.id === id))
      .filter(Boolean) as RoadmapNodeOption[]
    if (matched.length === 2) {
      return `Pin: ${matched[0].shortCode} ${matched[0].label.split(" ")[0]}, ${matched[1].shortCode} ${matched[1].label.split(" ")[0]}`
    }
  }
  return `Pinned: ${pinnedNodeIds.length} nodes`
}

function NodeScopeMultiSelect({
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
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Scope for ${fileName}`}
        className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-md border border-[#D1D8E3] dark:border-[#292e42] bg-[#F8FAFC] dark:bg-[#1a1b26] px-2 py-1 font-mono text-[10.5px] text-[#111827] dark:text-[#c0caf5] hover:border-[#7aa2f7] transition-colors"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <Pin className="size-3 shrink-0 text-[#4B5563] dark:text-[#7aa2f7]" />
          <span className="truncate">{formatPinSummary(pinnedNodeIds, nodeOptions)}</span>
        </span>
        <ChevronDown
          className={`size-3 shrink-0 text-[#4B5563] dark:text-[#787c99] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="absolute right-0 left-0 z-40 mt-1 overflow-hidden rounded-lg border border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e] shadow-xl">
          <div className="max-h-[200px] overflow-y-auto p-1 custom-description-scrollbar">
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

export function RagGroupsSidebar({
  activeGroup,
  nodeOptions,
  isProcessing,
  uploadError,
  onUploadFilesToActiveGroup,
  onAddSampleCourses,
  onToggleFileRole,
  onUpdateFilePins,
  onDeleteFile,
}: RagGroupsSidebarProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = React.useState(false)

  const files = activeGroup?.files || []
  const hasRoadmap = Boolean(activeGroup?.roadmap && nodeOptions.length > 0)

  return (
    <div className="flex flex-1 flex-col min-h-0 px-3.5 py-3 overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,application/pdf"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onUploadFilesToActiveGroup(e.target.files)
          }
          e.target.value = ""
        }}
        className="hidden"
      />

      <div className="shrink-0 mb-3">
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
              onUploadFilesToActiveGroup(e.dataTransfer.files)
            }
          }}
          onClick={() => {
            if (!isProcessing) fileInputRef.current?.click()
          }}
          className={`rounded-xl border-2 border-dashed p-3 transition-all flex flex-col items-center text-center cursor-pointer ${
            isDragging
              ? "border-[#4F46E5] bg-[#EEF2FF] dark:border-[#bb9af7] dark:bg-[#bb9af7]/10"
              : "border-[#94A3B8] hover:border-[#4F46E5] bg-[#E4E9F2] dark:border-[#3b4261] dark:hover:border-[#bb9af7]/70 dark:bg-[#16161e]/70"
          }`}
        >
          <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[#4F46E5] dark:bg-[#bb9af7]/15 dark:border-[#bb9af7]/30 dark:text-[#bb9af7] flex items-center justify-center mb-1.5">
            <CloudUpload className="size-4 stroke-[1.75]" />
          </div>

          <p className="text-xs font-bold text-[#111827] dark:text-white mb-0.5">
            {activeGroup
              ? `Add PDFs to "${activeGroup.name}"`
              : "Drop Syllabus or Lecture PDFs here"}
          </p>
          <p className="text-[10.5px] text-[#4B5563] dark:text-[#787c99] mb-2.5">
            Isolated RAG per Course Group • Multi-file PDF
          </p>

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              disabled={isProcessing}
              onClick={(e) => {
                e.stopPropagation()
                fileInputRef.current?.click()
              }}
              className="px-3 py-1.5 rounded-md bg-[#4F46E5] hover:bg-[#4338CA] text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50 dark:bg-[#bb9af7] dark:hover:bg-[#bb9af7]/90 dark:text-[#16161e]"
            >
              <FileText className="size-3.5 stroke-[2]" />
              <span>Choose PDF</span>
            </button>

            <button
              type="button"
              disabled={isProcessing}
              onClick={(e) => {
                e.stopPropagation()
                onAddSampleCourses()
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#FFFFFF] hover:bg-[#F1F5F9] text-[#111827] border border-[#D1D8E3] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1 dark:bg-[#24283b] dark:hover:bg-[#292e42] dark:text-[#c0caf5] dark:border-[#3b4261]"
            >
              <Plus className="size-3" />
              <span>Add Sample</span>
            </button>
          </div>

          {uploadError && (
            <p className="mt-1.5 text-[10.5px] font-semibold text-red-500 dark:text-red-400">
              {uploadError}
            </p>
          )}
        </div>
      </div>

      <div className="shrink-0 mb-2 flex items-center justify-between">
        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#787c99]">
          Indexed Knowledge Documents
        </span>
        <span className="font-mono text-[10px] font-semibold text-[#4F46E5] dark:text-[#7aa2f7]">
          {files.length} {files.length === 1 ? "file" : "files"}
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1 custom-description-scrollbar">
        {files.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF]/60 dark:bg-[#16161e]/40 p-5 text-center">
            <p className="text-xs font-semibold text-[#111827] dark:text-[#c0caf5]">
              {activeGroup ? `No PDFs in ${activeGroup.name}` : "No active course sources"}
            </p>
            <p className="mt-1 text-[11px] text-[#4B5563] dark:text-[#787c99]">
              Drop PDFs above or click <span className="font-mono">+ Add Sample</span> to load CS101 DSA &amp; CS102 OOP groups.
            </p>
          </div>
        ) : (
          files.map((file) => {
            const isSyllabus = file.role === "syllabus"
            return (
              <div
                key={file.id}
                className="rounded-xl border border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e]/85 p-2.5 space-y-2 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText
                      className={`size-4 shrink-0 ${
                        isSyllabus
                          ? "text-[#7c3aed] dark:text-[#bb9af7]"
                          : "text-[#1d4ed8] dark:text-[#7aa2f7]"
                      }`}
                    />
                    <div className="min-w-0">
                      <span
                        className="block truncate text-xs font-bold text-[#111827] dark:text-[#c0caf5]"
                        title={file.name}
                      >
                        {file.name}
                      </span>
                      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-[#4B5563] dark:text-[#565f89]">
                        <span>{file.sizeLabel}</span>
                        <span>•</span>
                        {renderFileStatusBadge(file)}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleFileRole(file.id)}
                      title="Click to switch between Syllabus and Lecture"
                      className={`cursor-pointer rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase transition-colors ${
                        isSyllabus
                          ? "border-[#bb9af7]/50 bg-[#bb9af7]/15 text-[#7c3aed] dark:text-[#bb9af7]"
                          : "border-[#7aa2f7]/50 bg-[#7aa2f7]/15 text-[#1d4ed8] dark:text-[#7aa2f7]"
                      }`}
                    >
                      {isSyllabus ? "Syllabus" : "Lecture"}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteFile(file.id)}
                      title="Remove PDF"
                      className="cursor-pointer rounded p-1 text-[#4B5563] dark:text-[#565f89] hover:bg-red-500/15 hover:text-red-500 dark:hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                {hasRoadmap && (
                  <NodeScopeMultiSelect
                    fileName={file.name}
                    pinnedNodeIds={file.pinnedNodeIds}
                    nodeOptions={nodeOptions}
                    onChange={(nextIds) => onUpdateFilePins(file.id, nextIds)}
                  />
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
