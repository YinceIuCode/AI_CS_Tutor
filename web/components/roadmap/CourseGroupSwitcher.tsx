"use client"

import * as React from "react"
import {
  Check,
  ChevronDown,
  FolderKanban,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"
import {
  MAX_COURSE_GROUPS,
  type CourseGroup,
} from "@/components/roadmap/ragTypes"
import { ActionButton } from "@/components/ui/action-button"

export interface CourseGroupSwitcherProps {
  groups: CourseGroup[]
  activeGroupId: string | null
  isCreatingGroup?: boolean
  deletingGroupId?: string | null
  onSelectGroup: (groupId: string) => void
  onCreateGroup: (name: string) => void | Promise<void>
  onRenameGroup: (groupId: string, nextName: string) => void
  onDeleteGroup: (groupId: string) => void | Promise<void>
}

export function CourseGroupSwitcher({
  groups,
  activeGroupId,
  isCreatingGroup = false,
  deletingGroupId = null,
  onSelectGroup,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
}: CourseGroupSwitcherProps) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const [isDropdownOpen, setIsDropdownOpen] = React.useState(false)
  const [isCreatingInline, setIsCreatingInline] = React.useState(false)
  const [newGroupName, setNewGroupName] = React.useState("")
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null)
  const [editingName, setEditingName] = React.useState("")

  const activeGroup = groups.find((g) => g.id === activeGroupId) || null
  const isAtLimit = groups.length >= MAX_COURSE_GROUPS
  const isEmpty = groups.length === 0

  const handleQuickCreateClick = () => {
    if (isAtLimit) return
    setIsDropdownOpen(true)
    setIsCreatingInline(true)
    setEditingGroupId(null)
  }

  React.useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false)
        setIsCreatingInline(false)
        setEditingGroupId(null)
      }
    }
    document.addEventListener("mousedown", handleOutside)
    return () => document.removeEventListener("mousedown", handleOutside)
  }, [])

  const submitNewGroup = async () => {
    const trimmed = newGroupName.trim()
    if (!trimmed || isAtLimit || isCreatingGroup) return
    await onCreateGroup(trimmed)
    setNewGroupName("")
    setIsCreatingInline(false)
    setIsDropdownOpen(false)
  }

  const commitRename = (groupId: string) => {
    const trimmed = editingName.trim()
    if (trimmed) {
      onRenameGroup(groupId, trimmed)
    }
    setEditingGroupId(null)
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <div
        className={`inline-flex h-8.5 items-stretch rounded-xl border bg-[#F8FAFC] dark:bg-[#161925] shadow-xs transition-colors ${
          isEmpty
            ? "border-indigo-400/50 dark:border-indigo-500/40"
            : "border-[#D1D8E3] dark:border-[#292e42]"
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setIsDropdownOpen((prev) => !prev)
            setIsCreatingInline(false)
          }}
          aria-expanded={isDropdownOpen}
          title={`${groups.length} of ${MAX_COURSE_GROUPS} course groups`}
          className="inline-flex max-w-[195px] sm:max-w-[250px] md:max-w-[280px] cursor-pointer items-center gap-1.5 rounded-l-[11px] px-2.5 sm:px-3 text-xs font-bold text-[#111827] dark:text-[#c0caf5] hover:bg-[#EEF2FF]/70 dark:hover:bg-[#1f2437] transition-colors"
        >
          <FolderKanban className="size-3.5 shrink-0 text-[#4F46E5] dark:text-[#7aa2f7]" />
          <span className="truncate">
            {activeGroup ? activeGroup.name : "No Course"}
          </span>
          <span
            title={`${groups.length} of ${MAX_COURSE_GROUPS} course groups`}
            className={`shrink-0 text-[11px] font-medium rounded-full px-1.5 py-0.5 leading-none tabular-nums border ${
              isAtLimit
                ? "text-amber-700 border-amber-400/50 bg-amber-50 dark:text-amber-300 dark:border-amber-400/30 dark:bg-amber-500/10"
                : "text-slate-600 bg-slate-200/70 border-slate-300/80 dark:text-slate-400 dark:bg-white/5 dark:border-white/10"
            }`}
          >
            {groups.length}/{MAX_COURSE_GROUPS}
          </span>
          <ChevronDown
            className={`size-3.5 shrink-0 text-[#4B5563] dark:text-[#787c99] transition-transform duration-150 ${
              isDropdownOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        <div className="my-1.5 w-px shrink-0 bg-[#D1D8E3] dark:bg-[#292e42]" />

        <button
          type="button"
          data-tour="group-create"
          disabled={isAtLimit}
          onClick={handleQuickCreateClick}
          title={isAtLimit ? "Maximum 5 courses reached" : "Create a new course"}
          aria-label={isAtLimit ? "Maximum 5 courses reached" : "Create a new course"}
          className={`inline-flex shrink-0 items-center justify-center rounded-r-[11px] transition-all ${
            isAtLimit
              ? "w-8 opacity-40 cursor-not-allowed text-[#6B7280] dark:text-[#565f89]"
              : isEmpty
              ? "gap-1 px-2.5 text-xs font-semibold whitespace-nowrap cursor-pointer bg-indigo-600 text-white hover:bg-indigo-500 dark:bg-indigo-500/25 dark:text-indigo-200 dark:hover:bg-indigo-500/40"
              : "w-8 cursor-pointer text-[#4F46E5] hover:bg-[#EEF2FF] dark:text-[#7aa2f7] dark:hover:bg-[#7aa2f7]/15"
          }`}
        >
          <Plus className="size-3.5 shrink-0 stroke-[2.5]" />
          {isEmpty && <span>New Course</span>}
        </button>
      </div>

      {isDropdownOpen && (
        <div className="absolute top-[calc(100%+8px)] left-1/2 -translate-x-1/2 z-50 w-72 rounded-xl border border-[#D1D8E3] bg-white/95 p-2 shadow-2xl shadow-slate-900/15 backdrop-blur-xl dark:border-white/15 dark:bg-[#0f1526]/95 dark:shadow-black/70">
          <div className="flex items-center justify-between px-2 pt-0.5 pb-2 border-b border-slate-200/80 dark:border-white/10">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Course Groups
            </span>
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-600 tabular-nums dark:text-indigo-300">
              {groups.length} / {MAX_COURSE_GROUPS}
            </span>
          </div>

          <div className="mt-1.5 max-h-[240px] space-y-1 overflow-y-auto">
            {groups.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-slate-400">
                No course groups yet. Create one below or upload PDFs.
              </p>
            ) : (
              groups.map((group) => {
                const isActive = group.id === activeGroupId
                const nodeCount = group.roadmap?.nodes?.length || 0
                return (
                  <div
                    key={group.id}
                    onClick={() => {
                      if (editingGroupId !== group.id) {
                        onSelectGroup(group.id)
                        setIsDropdownOpen(false)
                      }
                    }}
                    className={`group flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                      isActive
                        ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:text-white"
                        : "border-transparent text-slate-900 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.05]"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span
                        className={`size-2 shrink-0 rounded-full transition-all ${
                          isActive
                            ? "bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.8)]"
                            : "bg-slate-400/60 dark:bg-slate-600/60"
                        }`}
                      />
                      {editingGroupId === group.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={editingName}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEditingName(e.target.value)}
                          onBlur={() => commitRename(group.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitRename(group.id)
                            if (e.key === "Escape") setEditingGroupId(null)
                          }}
                          className="min-w-0 flex-1 rounded border border-indigo-400 bg-white px-1.5 py-0.5 text-xs font-bold text-slate-900 focus:outline-none dark:bg-[#0b0f19] dark:text-white"
                        />
                      ) : (
                        <div className="min-w-0">
                          <span className="block truncate text-xs font-bold">
                            {group.name}
                          </span>
                          {nodeCount > 0 ? (
                            <span className="block font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {group.files.length} file{group.files.length !== 1 ? "s" : ""} &middot; {nodeCount} node{nodeCount !== 1 ? "s" : ""}
                            </span>
                          ) : group.files.length > 0 ? (
                            <span className="block font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {group.files.length} file{group.files.length !== 1 ? "s" : ""} &middot;{" "}
                              <span className="italic text-slate-500">Empty roadmap</span>
                            </span>
                          ) : (
                            <span className="block font-mono text-[10px] italic text-slate-500">
                              Empty roadmap
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {isActive && editingGroupId !== group.id && (
                        <Check className="mr-1 size-3.5 text-indigo-500 dark:text-indigo-400" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditingGroupId(group.id)
                          setEditingName(group.name)
                        }}
                        title="Rename group"
                        className="cursor-pointer rounded p-1 text-slate-400 opacity-40 transition-all group-hover:opacity-100 hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-white"
                      >
                        <Pencil className="size-3" />
                      </button>
                      <ActionButton
                        isLoading={deletingGroupId === group.id}
                        disabled={Boolean(deletingGroupId)}
                        loadingText=""
                        icon={<Trash2 className="size-3" />}
                        spinnerClassName="size-3"
                        onClick={(e) => {
                          e.stopPropagation()
                          void onDeleteGroup(group.id)
                        }}
                        title={deletingGroupId === group.id ? "Deleting..." : "Delete group"}
                        className="inline-flex cursor-pointer items-center justify-center rounded p-1 text-slate-400 opacity-40 transition-all group-hover:opacity-100 hover:bg-rose-500/10 hover:text-rose-400"
                      />
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <div className="mt-2 border-t border-slate-200/80 pt-2 dark:border-white/10">
            {isCreatingInline ? (
              <div data-tour="group-create-form" className="flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submitNewGroup()
                    if (e.key === "Escape") setIsCreatingInline(false)
                  }}
                  placeholder="e.g. CS102 - OOP"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-white/15 dark:bg-[#0b0f19] dark:text-white dark:placeholder:text-slate-500"
                />
                <ActionButton
                  isLoading={isCreatingGroup}
                  loadingText="Creating..."
                  spinnerClassName="size-3"
                  onClick={() => void submitNewGroup()}
                  disabled={!newGroupName.trim()}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-45"
                >
                  <span>Add</span>
                </ActionButton>
              </div>
            ) : (
              <button
                type="button"
                disabled={isAtLimit}
                onClick={() => setIsCreatingInline(true)}
                className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 text-xs font-semibold text-slate-600 transition-colors hover:border-indigo-400/60 hover:bg-indigo-500/10 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/15 dark:text-slate-300 dark:hover:border-indigo-400/60 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
              >
                <Plus className="size-3.5" />
                <span>
                  {isAtLimit ? `Max ${MAX_COURSE_GROUPS}/${MAX_COURSE_GROUPS} Groups Reached` : "New Course Group"}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
