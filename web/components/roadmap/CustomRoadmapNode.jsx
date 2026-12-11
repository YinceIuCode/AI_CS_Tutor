"use client"

import * as React from "react"
import { Handle, Position } from "@xyflow/react"
import { Check, FileText, Lock, Sparkles, Trophy } from "lucide-react"
import { isCapstoneRoadmapNode } from "@/lib/graphLayout"
import { formatNormalizedDifficulty, getNormalizedDifficulty } from "./ragTypes"

function CustomRoadmapNode({ data }) {
  const status = data?.status || "locked"
  const isCapstone = isCapstoneRoadmapNode(data)
  const isSelected = Boolean(data?.isSelected)
  const isFilterMatch = Boolean(data?.isFilterMatch)
  const isFilterDimmed = Boolean(data?.isFilterDimmed)
  const completedTasks = data?.completedTasks ?? 0
  const totalTasks = Array.isArray(data?.tasks)
    ? data.tasks.length
    : (data?.totalTasks ?? 0)
  const isPrefetching = Boolean(data?.isPrefetching) && totalTasks === 0
  const taskCountLabel =
    totalTasks > 0
      ? `${completedTasks}/${totalTasks}`
      : isPrefetching
      ? "Preparing..."
      : status === "locked"
      ? "—"
      : "Ready"
  const progress =
    data?.progress ??
    (totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0)
  const groundingStatus = data?.groundingStatus || "grounded"
  const matchedGroupCount = data?.matchedGroupCount ?? 0
  const matchedFileCount = data?.matchedFileCount ?? 0
  const hasGeneratedContent = totalTasks > 0 || Boolean(data?.hasGeneratedTasks)
  const hasUpdateAvailable =
    groundingStatus === "update_available" && status !== "locked" && hasGeneratedContent
  const isUngrounded = groundingStatus === "ungrounded"

  // Delayed Hover Preview state (450ms delay)
  const [showHoverPreview, setShowHoverPreview] = React.useState(false)
  const hoverTimerRef = React.useRef(null)

  const handleMouseEnter = React.useCallback(() => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current)
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setShowHoverPreview(true)
    }, 450)
  }, [])

  const handleMouseLeave = React.useCallback(() => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
    setShowHoverPreview(false)
  }, [])

  // Hide hover preview immediately if the full Pop-up Modal is opened for this node
  React.useEffect(() => {
    if (isSelected) {
      setShowHoverPreview(false)
    }
  }, [isSelected])

  React.useEffect(() => {
    return () => {
      if (hoverTimerRef.current) {
        window.clearTimeout(hoverTimerRef.current)
      }
    }
  }, [])

  // SVG Radial Progress Ring geometry (76x76 viewBox, r = 33)
  const radius = 33
  const circumference = 2 * Math.PI * radius
  const dashOffset =
    status === "completed"
      ? 0
      : status === "locked"
        ? circumference
        : circumference - (Math.max(progress, 18) / 100) * circumference

  const ringStroke =
    status === "completed"
      ? "#10b981"
      : isCapstone
        ? status === "current"
          ? "#f59e0b"
          : "#78716c"
        : status === "current"
          ? "#60a5fa"
          : "#414868"

  const coreStyle =
    status === "completed"
      ? isCapstone
        ? "border-[2.5px] border-amber-500 bg-amber-50 text-amber-600 dark:border-amber-400 dark:bg-amber-500/20 dark:text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.3)]"
        : "border-[2.5px] border-[#059669] bg-[#E6F4EE] text-[#059669] dark:border-[#10b981] dark:bg-[#0d2822] dark:text-[#34d399] shadow-[0_0_12px_rgba(5,150,105,0.2)] dark:shadow-[0_0_12px_rgba(16,185,129,0.25)]"
      : status === "current"
        ? isCapstone
          ? "border-[3px] border-amber-500 bg-amber-50 text-amber-700 dark:border-amber-400 dark:bg-amber-500/20 dark:text-amber-300 shadow-[0_0_18px_rgba(245,158,11,0.35)]"
          : "border-[3px] border-[#4F46E5] bg-[#E0E7FF] text-[#3730A3] dark:border-[#60a5fa] dark:bg-[#172544] dark:text-[#60a5fa] shadow-[0_0_14px_rgba(79,70,229,0.25)] dark:shadow-[0_0_14px_rgba(59,130,246,0.3)]"
        : isCapstone
          ? "border-2 border-dashed border-amber-400/70 bg-amber-50/70 text-amber-700/80 dark:border-amber-500/45 dark:bg-[#1f1c18] dark:text-amber-300/70"
          : "border-2 border-dashed border-[#D1D8E3] bg-[#FFFFFF] text-[#6B7280] dark:border-[#414868] dark:bg-[#1a1b26] dark:text-[#787c99]"

  const portColor =
    status === "completed"
      ? "!border-[#059669] !bg-[#E6F4EE] dark:!border-[#10b981] dark:!bg-[#0d2822]"
      : isCapstone
        ? "!border-amber-500 !bg-amber-50 dark:!border-amber-400 dark:!bg-[#241e14]"
        : status === "current"
          ? "!border-[#4F46E5] !bg-[#E0E7FF] dark:!border-[#60a5fa] dark:!bg-[#172544]"
          : "!border-[#D1D8E3] !bg-[#FFFFFF] dark:!border-[#414868] dark:!bg-[#1a1b26]"

  const complexityColor =
    status === "completed"
      ? "text-[#059669] dark:text-[#34d399] font-mono font-bold text-[11px]"
      : status === "current"
        ? "text-[#4F46E5] dark:text-[#60a5fa] font-mono font-bold text-[11px]"
        : "text-[#6B7280] dark:text-[#787c99] font-mono text-[11px]"

  const statusLabel =
    status === "completed"
      ? "Completed"
      : status === "current"
        ? "In Progress"
        : "Locked"

  const statusBadgeClass =
    status === "completed"
      ? "border-[#A7F3D0] bg-[#E6F4EE] text-[#059669] dark:border-[#10b981]/40 dark:bg-[#10b981]/15 dark:text-[#34d399]"
      : status === "current"
        ? "border-[#C7D2FE] bg-[#E0E7FF] text-[#3730A3] dark:border-[#60a5fa]/40 dark:bg-[#60a5fa]/15 dark:text-[#60a5fa]"
        : "border-[#D1D8E3] bg-[#F8FAFC] text-[#6B7280] dark:border-[#414868] dark:bg-[#24283b] dark:text-[#787c99]"

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`group relative flex w-[184px] cursor-pointer flex-col items-center select-none transition-opacity duration-200 ${
        isFilterDimmed
          ? "opacity-25 hover:opacity-60"
          : isFilterMatch
            ? "opacity-100"
            : status === "locked" && !isSelected
              ? "opacity-75 hover:opacity-100"
              : "opacity-100"
      }`}
    >
      {/* ==================== HOVER PREVIEW CARD (450ms DELAY, COMPACT SUMMARY ONLY) ==================== */}
      {showHoverPreview && !isSelected && (
        <div
          role="tooltip"
          className="pointer-events-none absolute bottom-[calc(100%+12px)] left-1/2 z-50 w-[215px] -translate-x-1/2 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="rounded-lg border border-border-subtle bg-surface p-3 shadow-md">
            {/* 1. Tên chủ đề & Trạng thái */}
            <div className="flex items-start justify-between gap-2">
              <span className="line-clamp-1 text-xs font-bold text-text-primary">
                {data?.label}
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-bold uppercase ${statusBadgeClass}`}
              >
                {status === "current" && <Sparkles className="size-2.5" />}
                {statusLabel}
              </span>
            </div>

            {/* 2. Tiến trình & Số lượng nhiệm vụ */}
            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="font-medium text-text-secondary">
                  Tasks:{" "}
                  <strong className="font-mono text-text-primary tabular-nums">
                    {taskCountLabel}
                  </strong>
                </span>
                <span className={`font-mono font-bold tabular-nums ${complexityColor}`}>
                  {progress}%
                </span>
              </div>

              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    status === "completed"
                      ? "bg-success"
                      : status === "current"
                        ? "bg-primary"
                        : "bg-border"
                  }`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            {/* 3. Gợi ý click (Không có nút Enter Workspace) */}
            <div className="mt-2 border-t border-border-subtle/80 pt-1.5 text-center font-mono text-[9.5px] text-text-muted">
              Click node to view task details
            </div>
          </div>

          {/* Mũi tên trỏ xuống viên ngọc */}
          <div className="mx-auto -mt-1.5 size-2.5 rotate-45 border-r border-b border-border bg-surface-elevated" />
        </div>
      )}

      {/* ==================== 1. MULTI-RING SKILL ORB (76x76px) ==================== */}
      <div
        data-tour={data?.shortCode === "01" ? "first-node" : undefined}
        className="relative flex size-[76px] items-center justify-center"
      >
        {/* Left Target Port anchored cleanly outside the Left Rim of the Orb */}
        <Handle
          type="target"
          position={Position.Left}
          isConnectable={false}
          style={{ top: "50%", left: "-3px" }}
          className={`!size-2.5 !rounded-full !border-2 ${portColor}`}
        />

        {/* Right Source Port anchored cleanly outside the Right Rim of the Orb */}
        {!isCapstone && (
          <Handle
            type="source"
            position={Position.Right}
            isConnectable={false}
            style={{ top: "50%", right: "-3px" }}
            className={`!size-2.5 !rounded-full !border-2 ${portColor}`}
          />
        )}

        {isSelected ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2.5 rounded-full border-2 border-[#4F46E5] dark:border-[#7aa2f7] shadow-[0_0_22px_rgba(79,70,229,0.45)] dark:shadow-[0_0_24px_rgba(122,162,247,0.55)]"
          />
        ) : isFilterMatch ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-full border border-cyan-400/70 dark:border-[#7dcfff]/75 shadow-[0_0_18px_rgba(56,189,248,0.35)] transition-all duration-200"
          />
        ) : null}

        {/* Outer SVG Radial Progress Ring + Decorative Orbit Track */}
        <svg
          viewBox="0 0 76 76"
          className="pointer-events-none absolute inset-0 size-full -rotate-90"
          aria-hidden="true"
        >
          {/* Background Orbit Track */}
          <circle
            cx="38"
            cy="38"
            r={radius}
            fill="none"
            stroke={status === "locked" ? "#414868" : status === "completed" ? "rgba(16, 185, 129, 0.2)" : "rgba(96, 165, 250, 0.2)"}
            strokeWidth={status === "locked" ? "2" : "2.5"}
            strokeDasharray={status === "locked" ? "4 4" : undefined}
          />
          {/* Dynamic Mastery Arc */}
          {status !== "locked" && (
            <circle
              cx="38"
              cy="38"
              r={radius}
              fill="none"
              stroke={ringStroke}
              strokeWidth="3.25"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-300"
            />
          )}
        </svg>

        <div
          className={`relative z-10 flex size-[56px] items-center justify-center rounded-full transition-transform duration-200 group-hover:scale-105 ${coreStyle} ${
            isSelected ? "scale-105" : ""
          }`}
        >
          {isCapstone ? (
            status === "completed" ? (
              <Trophy className="size-6 text-amber-500 dark:text-amber-300" strokeWidth={2.25} />
            ) : status === "current" ? (
              <Trophy className="size-6 text-amber-600 dark:text-amber-300" strokeWidth={2.25} />
            ) : (
              <Trophy className="size-5 text-amber-600/70 dark:text-amber-400/65" strokeWidth={2} />
            )
          ) : (
            <>
              {status === "completed" && (
                <Check className="size-6 text-[#34d399]" strokeWidth={2.5} />
              )}
              {status === "current" && (
                <span className="font-mono text-sm font-bold text-white tracking-tight">
                  {data?.shortCode || "01"}
                </span>
              )}
              {status === "locked" && (
                <Lock className="size-4.5 text-[#787c99]" strokeWidth={2} />
              )}
            </>
          )}
        </div>
      </div>

      <div
        className={`relative z-10 mt-2 flex flex-col items-center rounded-lg border bg-white dark:bg-[#1f2335] px-3 py-2 text-center transition-all w-[184px] ${
          isSelected
            ? "border-[#4F46E5] dark:border-[#7aa2f7] ring-2 ring-[#4F46E5]/30 dark:ring-[#7aa2f7]/35 shadow-[0_0_20px_rgba(79,70,229,0.28)] dark:shadow-[0_0_22px_rgba(122,162,247,0.35)]"
            : isCapstone
              ? "border-amber-400/70 dark:border-amber-500/50 bg-amber-50/40 dark:bg-[#221e28] shadow-sm dark:shadow-[0_0_16px_rgba(245,158,11,0.14)]"
              : "border-[#D1D8E3] dark:border-[#3b4261] shadow-sm dark:shadow-lg"
        }`}
      >
        {isCapstone && (
          <span className="mb-1 inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-100 px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-300">
            <Trophy className="size-2.5 shrink-0" />
            <span>Capstone · Final Review</span>
          </span>
        )}
        {hasUpdateAvailable && (
          <span
            title="New document available"
            className="absolute -top-1 -right-1 z-20 size-2.5 rounded-full bg-[#bb9af7] ring-2 ring-[#1f2335]"
          />
        )}

        <span className="line-clamp-2 text-[12px] font-bold tracking-tight leading-snug text-[#111827] dark:text-[#ffffff]">
          {data?.label}
        </span>

        <div className="mt-1 flex w-full items-center justify-center gap-1.5 whitespace-nowrap font-mono text-[10.5px] tabular-nums">
          {(() => {
            const displayBadge = formatNormalizedDifficulty(getNormalizedDifficulty(data))
            return (
              <span
                className={`truncate max-w-[116px] ${complexityColor}`}
                title={displayBadge}
              >
                {displayBadge}
              </span>
            )
          })()}
          <span className="shrink-0 text-text-muted opacity-50">•</span>
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold ${
              isPrefetching
                ? "bg-[#bb9af7]/15 text-[#7c3aed] dark:bg-[#bb9af7]/20 dark:text-[#bb9af7] animate-pulse"
                : "bg-[#E4E9F2] dark:bg-[#292e42] text-[#4F46E5] dark:text-[#c0caf5]"
            }`}
          >
            {taskCountLabel}
          </span>
        </div>

        {(groundingStatus === "grounded" || groundingStatus === "update_available") && matchedFileCount > 0 && (
          <div className="mt-1.5 inline-flex items-center gap-1 rounded border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#1d4ed8] dark:text-[#7aa2f7]">
            <FileText className="size-2.5" />
            <span>
              {matchedFileCount} {matchedFileCount === 1 ? "doc" : "docs"}
            </span>
          </div>
        )}

        {isUngrounded && (
          <span className="mt-1.5 rounded bg-[#292e42]/45 px-1.5 py-0.5 font-mono text-[9.5px] text-[#94A3B8] dark:text-amber-200/55">
            No slide
          </span>
        )}
      </div>
    </div>
  )
}

const MemoizedCustomRoadmapNode = React.memo(CustomRoadmapNode)
export { MemoizedCustomRoadmapNode as CustomRoadmapNode }
export default MemoizedCustomRoadmapNode
