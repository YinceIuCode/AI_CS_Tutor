"use client"

import * as React from "react"
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  FileText,
  Loader2,
  Search,
  Trash2,
  Zap,
} from "lucide-react"
import {
  deleteAdminCoreKnowledge,
  fetchAdminKnowledgeStatus,
  uploadAdminCorePdf,
  type AdminKnowledgeStatus,
} from "@/services/adminService"

const COURSE_TAG_PRESETS = ["DSA", "MMT", "OOP", "Computer System"] as const

interface CoreKnowledgeSeedingCardProps {
  documents: any[]
  courseGroups?: any[]
  onRefreshDocuments: () => Promise<void> | void
  onShowToast: (msg: string) => void
}

interface ActiveUploadState {
  docId: string
  name: string
  stage: AdminKnowledgeStatus["stage"]
  processed: number
  total: number
  status: string
  errorMessage: string | null
}

export function CoreKnowledgeSeedingCard({
  documents,
  courseGroups = [],
  onRefreshDocuments,
  onShowToast,
}: CoreKnowledgeSeedingCardProps) {
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [courseTag, setCourseTag] = React.useState<string>("DSA")
  const [role, setRole] = React.useState<"lecture" | "syllabus">("lecture")
  const [selectedFiles, setSelectedFiles] = React.useState<File[]>([])
  const [isDragging, setIsDragging] = React.useState<boolean>(false)
  const [isUploading, setIsUploading] = React.useState<boolean>(false)
  const [deletingId, setDeletingId] = React.useState<string | null>(null)
  const [activeUploads, setActiveUploads] = React.useState<Record<string, ActiveUploadState>>({})
  const [searchQuery, setSearchQuery] = React.useState<string>("")
  const [filterGroup, setFilterGroup] = React.useState<string>("all")
  const [filterRole, setFilterRole] = React.useState<string>("all")
  const [filterStatus, setFilterStatus] = React.useState<string>("all")

  const groupNameById = React.useMemo(() => {
    const map: Record<string, string> = {}
    for (const g of courseGroups) {
      if (g?.id) {
        map[String(g.id)] = String(g.name || g.id)
      }
    }
    return map
  }, [courseGroups])

  const resolveDocScope = React.useCallback(
    (doc: any): { key: string; label: string; isGroup: boolean } => {
      const gid = doc?.group_id ? String(doc.group_id) : ""
      if (gid && groupNameById[gid]) {
        return { key: `group:${gid}`, label: groupNameById[gid], isGroup: true }
      }
      if (gid) {
        return { key: `group:${gid}`, label: gid.slice(0, 8), isGroup: true }
      }
      const rawName = String(doc?.name || doc?.file_name || "")
      const tagMatch = rawName.match(/^\[([^\]]+)\]/)
      if (tagMatch && tagMatch[1]) {
        const tag = tagMatch[1].trim()
        return { key: `tag:${tag.toLowerCase()}`, label: tag, isGroup: false }
      }
      return { key: "tag:shared", label: "Shared Core", isGroup: false }
    },
    [groupNameById]
  )

  const scopeFilterOptions = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const g of courseGroups) {
      if (g?.id) {
        map.set(`group:${String(g.id)}`, String(g.name || g.id))
      }
    }
    for (const doc of documents) {
      const scope = resolveDocScope(doc)
      if (!map.has(scope.key)) {
        map.set(scope.key, scope.label)
      }
    }
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }))
  }, [courseGroups, documents, resolveDocScope])

  const filteredDocuments = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return documents.filter((doc) => {
      const name = String(doc.name || doc.file_name || doc.id || "").toLowerCase()
      if (q && !name.includes(q)) return false
      if (filterGroup !== "all" && resolveDocScope(doc).key !== filterGroup) return false
      const docRole = String(doc.role || "lecture").toLowerCase()
      if (filterRole !== "all" && docRole !== filterRole) return false
      const docStatus = String(doc.status || "indexed").toLowerCase()
      if (filterStatus !== "all" && docStatus !== filterStatus) return false
      return true
    })
  }, [documents, searchQuery, filterGroup, filterRole, filterStatus, resolveDocScope])

  const handleFilesSelected = (fileList: FileList | File[]) => {
    const pdfs = Array.from(fileList).filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    )
    if (pdfs.length === 0) {
      onShowToast("Please select valid PDF files (.pdf).")
      return
    }
    setSelectedFiles((prev) => [...prev, ...pdfs])
  }

  const activeDocIds = React.useMemo(
    () =>
      Object.values(activeUploads)
        .filter((u) => u.stage !== "done" && u.stage !== "error")
        .map((u) => u.docId),
    [activeUploads]
  )

  React.useEffect(() => {
    if (activeDocIds.length === 0) return
    let cancelled = false
    const timer = window.setInterval(async () => {
      if (cancelled) return
      let anyFinished = false
      for (const docId of activeDocIds) {
        try {
          const st = await fetchAdminKnowledgeStatus(docId)
          if (cancelled) return
          setActiveUploads((prev) => {
            const cur = prev[docId]
            if (!cur) return prev
            return {
              ...prev,
              [docId]: {
                ...cur,
                stage: st.stage,
                processed: st.processed_chunks,
                total: st.total_chunks,
                status: st.status,
                errorMessage: st.error_message,
              },
            }
          })
          if (st.stage === "done" || st.stage === "error") {
            anyFinished = true
          }
        } catch {}
      }
      if (anyFinished && !cancelled) {
        await onRefreshDocuments()
      }
    }, 2000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [activeDocIds, onRefreshDocuments])

  const handleUploadAll = async () => {
    if (selectedFiles.length === 0 || isUploading) return
    setIsUploading(true)
    try {
      for (const file of selectedFiles) {
        const created = await uploadAdminCorePdf(file, {
          role,
          courseTag: courseTag.trim() || undefined,
        })
        const docId = String(created?.id || "")
        if (docId) {
          const isCached = created?.status === "cached"
          setActiveUploads((prev) => ({
            ...prev,
            [docId]: {
              docId,
              name: String(created?.name || file.name),
              stage: isCached ? "done" : "queued",
              processed: Number(created?.chunks_count || 0),
              total: Number(created?.chunks_count || 0),
              status: String(created?.status || "indexing"),
              errorMessage: null,
            },
          }))
        }
      }
      setSelectedFiles([])
      await onRefreshDocuments()
      onShowToast("Upload started. Pre-embedding on GPU...")
    } catch (err: any) {
      onShowToast(err?.message || "Failed to upload PDF.")
    } finally {
      setIsUploading(false)
    }
  }

  const handleDeleteDoc = async (docId: string, name: string) => {
    if (deletingId) return
    setDeletingId(docId)
    try {
      await deleteAdminCoreKnowledge(docId)
      setActiveUploads((prev) => {
        const next = { ...prev }
        delete next[docId]
        return next
      })
      await onRefreshDocuments()
      onShowToast(`Deleted "${name}".`)
    } catch (err: any) {
      onShowToast(err?.message || `Failed to delete "${name}".`)
    } finally {
      setDeletingId(null)
    }
  }

  const activeList = Object.values(activeUploads)

  return (
    <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 space-y-4 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1a1f2c] pb-3">
        <div>
          <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <CloudUpload className="size-4 text-cyan-400" />
            <span>Core Knowledge Seeding (Pre-embed PDFs)</span>
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Upload core course PDFs to pre-embed shared chunks on GPU with Delta Embedding deduplication.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[#23293b] bg-[#0d0f17] p-0.5 font-mono text-[11px]">
          <button
            type="button"
            onClick={() => setRole("lecture")}
            className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition-colors ${
              role === "lecture"
                ? "bg-blue-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Lecture
          </button>
          <button
            type="button"
            onClick={() => setRole("syllabus")}
            className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition-colors ${
              role === "syllabus"
                ? "bg-purple-600 text-white"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Syllabus
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] text-slate-400">Course Tag:</span>
        {COURSE_TAG_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setCourseTag(preset)}
            className={`cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors ${
              courseTag === preset
                ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-300"
                : "border-[#23293b] bg-[#0d0f17] text-slate-400 hover:text-slate-200"
            }`}
          >
            {preset}
          </button>
        ))}
        <input
          type="text"
          value={courseTag}
          onChange={(e) => setCourseTag(e.target.value)}
          placeholder="Custom tag (e.g. CSC10009)"
          className="h-7 w-44 rounded-md border border-[#23293b] bg-[#0d0f17] px-2 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
        />
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,application/pdf"
        onChange={(e) => {
          if (e.target.files?.length) handleFilesSelected(e.target.files)
          e.target.value = ""
        }}
        className="hidden"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setIsDragging(false)
          if (e.dataTransfer.files?.length) handleFilesSelected(e.dataTransfer.files)
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`flex cursor-pointer flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border-2 border-dashed px-4 py-3.5 transition-colors ${
          isDragging
            ? "border-cyan-400 bg-cyan-500/10"
            : "border-[#2a3146] bg-[#0d0f17]/80 hover:border-cyan-500/60"
        }`}
      >
        <div className="flex items-center gap-3 text-left">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
            <FileText className="size-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {selectedFiles.length > 0
                ? `${selectedFiles.length} PDF file(s) staged: ${selectedFiles.map((f) => f.name).join(", ")}`
                : "Drop PDF files here or click to browse"}
            </p>
            <p className="text-[11px] text-slate-500">
              Supports multi-file PDF upload up to 25 MB each.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={selectedFiles.length === 0 || isUploading}
          onClick={(e) => {
            e.stopPropagation()
            void handleUploadAll()
          }}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-3.5 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
        >
          {isUploading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <CloudUpload className="size-3.5" />
          )}
          <span>Upload &amp; Pre-embed</span>
        </button>
      </div>

      {activeList.length > 0 && (
        <div className="space-y-2">
          {activeList.map((item) => {
            const pct =
              item.stage === "done"
                ? 100
                : item.stage === "saving"
                ? 95
                : item.total > 0
                ? Math.min(92, Math.max(8, Math.round((item.processed / item.total) * 92)))
                : item.stage === "extracting"
                ? 12
                : 6
            return (
              <div
                key={item.docId}
                className="rounded-lg border border-[#1e2433] bg-[#0d0f17] px-3 py-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="truncate font-semibold text-slate-200">{item.name}</span>
                  <span className="shrink-0 text-cyan-300">
                    {item.stage === "done"
                      ? item.status === "cached"
                        ? "cached"
                        : "indexed"
                      : item.stage === "error"
                      ? "error"
                      : item.stage === "embedding" && item.total > 0
                      ? `embedding ${item.processed}/${item.total}`
                      : item.stage}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1e2433]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      item.stage === "error"
                        ? "bg-red-500"
                        : item.stage === "done"
                        ? "bg-emerald-400"
                        : "bg-cyan-400"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {item.errorMessage && (
                  <p className="font-mono text-[10px] text-red-400 break-all">
                    {item.errorMessage}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search filename..."
              className="h-8 w-52 rounded-lg border border-[#23293b] bg-[#0d0f17] pl-8 pr-2.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <select
            value={filterGroup}
            onChange={(e) => setFilterGroup(e.target.value)}
            className="h-8 rounded-lg border border-[#23293b] bg-[#0d0f17] px-2.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">All Groups &amp; Tags</option>
            {scopeFilterOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            className="h-8 rounded-lg border border-[#23293b] bg-[#0d0f17] px-2.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">All Roles</option>
            <option value="lecture">Lecture</option>
            <option value="syllabus">Syllabus</option>
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-8 rounded-lg border border-[#23293b] bg-[#0d0f17] px-2.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="all">All Status</option>
            <option value="indexed">indexed</option>
            <option value="cached">cached</option>
            <option value="indexing">indexing</option>
            <option value="error">error</option>
          </select>
        </div>

        <span className="font-mono text-[11px] text-slate-400">
          Showing {filteredDocuments.length} of {documents.length} documents
        </span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-[#1e2433]">
        <table className="w-full text-left font-mono text-[11px]">
          <thead className="border-b border-[#1e2433] bg-[#0d0f17] text-[10px] uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2">Document</th>
              <th className="px-3 py-2">Course Group / Tag</th>
              <th className="px-3 py-2">Role</th>
              <th className="px-3 py-2">Pages</th>
              <th className="px-3 py-2">Chunks</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1a1f2c]">
            {filteredDocuments.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-center text-slate-500">
                  {documents.length === 0
                    ? "No knowledge documents indexed yet."
                    : "No documents match the current filters."}
                </td>
              </tr>
            ) : (
              filteredDocuments.map((doc) => {
                const docStatus = String(doc.status || "indexed").toLowerCase()
                const scope = resolveDocScope(doc)
                return (
                  <tr key={doc.id} className="hover:bg-[#161b29]/60">
                    <td className="max-w-[260px] truncate px-3 py-2 text-slate-200" title={doc.name}>
                      {doc.name || doc.file_name || doc.id}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                          scope.isGroup
                            ? "border-purple-500/30 bg-purple-500/10 text-purple-300"
                            : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
                        }`}
                      >
                        {scope.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 uppercase text-slate-400">
                      {doc.role || "lecture"}
                    </td>
                    <td className="px-3 py-2 text-slate-300">{doc.page_count ?? 0}</td>
                    <td className="px-3 py-2 text-slate-300">{doc.chunks_count ?? 0}</td>
                    <td className="px-3 py-2">
                      {docStatus === "error" ? (
                        <span className="inline-flex items-center gap-1 text-red-400">
                          <AlertCircle className="size-3" />
                          error
                        </span>
                      ) : docStatus === "cached" ? (
                        <span className="inline-flex items-center gap-1 text-cyan-400">
                          <Zap className="size-3" />
                          cached
                        </span>
                      ) : docStatus === "indexing" ? (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Loader2 className="size-3 animate-spin" />
                          indexing
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="size-3" />
                          indexed
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={deletingId === doc.id}
                        onClick={() => void handleDeleteDoc(doc.id, doc.name || doc.id)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-50 transition-colors"
                      >
                        {deletingId === doc.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Trash2 className="size-3" />
                        )}
                        Delete
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
