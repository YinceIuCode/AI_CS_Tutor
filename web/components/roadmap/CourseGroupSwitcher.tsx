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
          className="inline-flex max-w-[165px] sm:max-w-[220px] md:max-w-[250px] cursor-pointer items-center gap-1.5 rounded-l-[11px] px-2.5 sm:px-3 text-xs font-bold text-[#111827] dark:text-[#c0caf5] hover:bg-[#EEF2FF]/70 dark:hover:bg-[#1f2437] transition-colors"
        >
          <FolderKanban className="size-3.5 shrink-0 text-[#4F46E5] dark:text-[#7aa2f7]" />
          <span className="truncate">
            {activeGroup ? activeGroup.name : "No Course"}
          </span>
          <span className="shrink-0 font-mono text-[10.5px] font-semibold text-[#4B5563] dark:text-[#bb9af7] tabular-nums">
            ({groups.length}/{MAX_COURSE_GROUPS})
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
        <div className="absolute top-[calc(100%+8px)] left-1/2 -translate-x-1/2 z-50 w-[300px] overflow-hidden rounded-xl border border-[#D1D8E3] dark:border-[#292e42] bg-[#FFFFFF] dark:bg-[#16161e] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#292e42] px-3 py-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#4B5563] dark:text-[#787c99]">
              Course Groups ({groups.length}/{MAX_COURSE_GROUPS})
            </span>
          </div>

          <div className="max-h-[240px] overflow-y-auto p-1.5 space-y-1">
            {groups.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-[#787c99]">
                No course groups yet. Create one below or upload PDFs.
              </p>
            ) : (
              groups.map((group) => {
                const isActive = group.id === activeGroupId
                return (
                  <div
                    key={group.id}
                    onClick={() => {
                      if (editingGroupId !== group.id) {
                        onSelectGroup(group.id)
                        setIsDropdownOpen(false)
                      }
                    }}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition-colors cursor-pointer ${
                      isActive
                        ? "bg-[#EEF2FF] dark:bg-[#24283b] text-[#4F46E5] dark:text-white"
                        : "hover:bg-[#F1F5F9] dark:hover:bg-[#1a1b26] text-[#111827] dark:text-[#c0caf5]"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        className={`size-2 shrink-0 rounded-full ${
                          group.roadmap ? "bg-emerald-400" : "bg-[#565f89]"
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
                          className="min-w-0 flex-1 rounded border border-[#7aa2f7] bg-[#FFFFFF] dark:bg-[#16161e] px-1.5 py-0.5 text-xs font-bold text-[#111827] dark:text-white focus:outline-none"
                        />
                      ) : (
                        <div className="min-w-0">
                          <span className="block truncate text-xs font-bold">
                            {group.name}
                          </span>
                          <span className="font-mono text-[9.5px] text-[#4B5563] dark:text-[#787c99]">
                            {group.files.length} file{group.files.length !== 1 ? "s" : ""} •{" "}
                            {group.roadmap ? `${group.roadmap.nodes.length} nodes` : "Empty roadmap"}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      {isActive && editingGroupId !== group.id && (
                        <Check className="mr-1 size-3.5 text-[#4F46E5] dark:text-[#7aa2f7]" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditingGroupId(group.id)
                          setEditingName(group.name)
                        }}
                        title="Rename group"
                        className="cursor-pointer rounded p-1 text-[#787c99] hover:text-[#111827] dark:hover:text-white"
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
                        className="inline-flex cursor-pointer items-center justify-center rounded p-1 text-[#787c99] hover:bg-red-500/15 hover:text-red-400"
                      />
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <div className="border-t border-[#E2E8F0] dark:border-[#292e42] bg-[#F8FAFC] dark:bg-[#1a1b26]/70 p-2">
            {isCreatingInline ? (
              <div className="flex items-center gap-1.5">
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
                  className="h-8 min-w-0 flex-1 rounded-md border border-[#D1D8E3] dark:border-[#3b4261] bg-[#FFFFFF] dark:bg-[#16161e] px-2.5 text-xs text-[#111827] dark:text-white placeholder:text-[#787c99] focus:border-[#7aa2f7] focus:outline-none"
                />
                <ActionButton
                  isLoading={isCreatingGroup}
                  loadingText="Creating..."
                  spinnerClassName="size-3"
                  onClick={() => void submitNewGroup()}
                  disabled={!newGroupName.trim()}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-[#4F46E5] dark:bg-[#7aa2f7] px-2.5 text-xs font-bold text-white dark:text-[#16161e] disabled:opacity-45"
                >
                  <span>Add</span>
                </ActionButton>
              </div>
            ) : (
              <button
                type="button"
                disabled={isAtLimit}
                onClick={() => setIsCreatingInline(true)}
                className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#4F46E5]/50 dark:border-[#7aa2f7]/40 bg-[#EEF2FF]/70 dark:bg-[#7aa2f7]/10 text-xs font-bold text-[#4F46E5] dark:text-[#7aa2f7] hover:bg-[#4F46E5] hover:text-white dark:hover:bg-[#7aa2f7] dark:hover:text-[#16161e] disabled:cursor-not-allowed disabled:opacity-45 transition-colors"
              >
                <Plus className="size-3.5" />
                <span>
                  {isAtLimit ? `Max ${MAX_COURSE_GROUPS}/${MAX_COURSE_GROUPS} Groups Reached` : "New Group"}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
