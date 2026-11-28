"use client"

import * as React from "react"
import {
  AlertTriangle,
  BarChart2,
  Bot,
  CheckCircle2,
  CornerDownRight,
  FileText,
  Lightbulb,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Target,
  Unlock,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { getSocraticTutorProfile } from "@/mocks/socraticTutorData"
import { TheoryInlineText } from "@/components/workspace/TheoryMarkdownView"

export interface SocraticTutorPanelProps {
  className?: string
  nodeId: string
  nodeLabel: string
  nodeComplexity: string
  taskId: string
  activeMode: "theory" | "quiz" | "coding"
  taskDetail: any
  selectedOption: string | null
  selectedQuizOptionObj: {
    id: string
    text: string
    isCorrect: boolean
  } | null
  codeRunOutcome: "initial" | "warning" | "passed"
  hintsRemaining: number
  onUpdateHintsRemaining: (nextHints: number) => void
  onFocusFaultyLine?: (lineNumber: number) => void
  onClose?: () => void
}

export function SocraticTutorPanel({
  className,
  nodeId,
  nodeLabel,
  nodeComplexity,
  taskId,
  activeMode,
  taskDetail,
  selectedOption,
  selectedQuizOptionObj,
  codeRunOutcome,
  hintsRemaining,
  onUpdateHintsRemaining,
  onFocusFaultyLine,
  onClose,
}: SocraticTutorPanelProps) {
  const profile = React.useMemo(
    () => getSocraticTutorProfile(nodeId, nodeLabel, nodeComplexity),
    [nodeId, nodeLabel, nodeComplexity]
  )

  const modeTiers = React.useMemo(
    () => profile.tiers[activeMode] || profile.tiers.coding,
    [profile, activeMode]
  )

  // Map hintsRemaining (2..0) to how many tiers are unlocked (1..3)
  // Default hintsRemaining is 2 => Tier 1 unlocked; 1 => Tier 1 & 2 unlocked; 0 => All 3 tiers unlocked
  const unlockedTierCount = React.useMemo(() => {
    if (hintsRemaining >= 2) return 1
    if (hintsRemaining === 1) return 2
    return 3
  }, [hintsRemaining])

  const [selectedTier, setSelectedTier] = React.useState<number>(1)
  const [activeResourceView, setActiveResourceView] = React.useState<
    "slide" | "dryrun" | null
  >(null)

  // Sync active tier with task changes without losing unlocked hintsRemaining state
  React.useEffect(() => {
    setActiveResourceView(null)
    setSelectedTier((prev) => Math.min(prev, unlockedTierCount))
  }, [nodeId, taskId, activeMode, unlockedTierCount])

  // Automatically highlight the highest unlocked tier when a warning occurs in coding mode
  React.useEffect(() => {
    if (activeMode === "coding" && codeRunOutcome === "warning") {
      setSelectedTier(unlockedTierCount)
    }
  }, [activeMode, codeRunOutcome, unlockedTierCount])

  const handleUnlockNextTier = React.useCallback(() => {
    if (hintsRemaining > 0) {
      const nextRemaining = hintsRemaining - 1
      onUpdateHintsRemaining(nextRemaining)
      const newlyUnlockedTier = nextRemaining === 1 ? 2 : 3
      setSelectedTier(newlyUnlockedTier)
    } else {
      // Cycle through already-unlocked tiers when all 3 are unlocked
      setSelectedTier((prev) => (prev % 3) + 1)
    }
  }, [hintsRemaining, onUpdateHintsRemaining])

  const handleSelectTierTab = React.useCallback(
    (tierNum: number) => {
      if (tierNum <= unlockedTierCount) {
        setSelectedTier(tierNum)
      } else {
        handleUnlockNextTier()
      }
    },
    [unlockedTierCount, handleUnlockNextTier]
  )

  const activeTierObj = modeTiers[selectedTier - 1] || modeTiers[0]

  // Primary context-aware Socratic guidance text based on current Task mode & student state
  const primaryGuidance = React.useMemo(() => {
    if (activeMode === "theory") {
      return {
        label: "Socratic Concept Check:",
        paragraph1: taskDetail?.socraticCheck || modeTiers[0]?.content,
        paragraph2:
          "Reflect on how this structural invariant bounds worst-case complexity before advancing to the Quiz.",
      }
    }

    if (activeMode === "quiz") {
      if (!selectedOption) {
        return {
          label: "Socratic Hint (Awaiting Selection):",
          paragraph1: taskDetail?.hints?.awaiting || modeTiers[0]?.content,
          paragraph2: null,
        }
      }
      const isRight = Boolean(selectedQuizOptionObj?.isCorrect)
      return {
        label: isRight
          ? `Socratic Verification (Option ${selectedOption} Correct):`
          : `Socratic Hint (Triggered by Option ${selectedOption}):`,
        paragraph1: isRight
          ? taskDetail?.hints?.correct
          : taskDetail?.hints?.incorrect,
        paragraph2: isRight
          ? "You have verified the invariant. Click Submit in the Quiz header to proceed to the coding task."
          : "Use the Progressive Hint Ladder below if you need to trace the invariant step by step.",
      }
    }

    // Coding mode
    if (codeRunOutcome === "passed") {
      return {
        label: "Socratic Verification (All 8/8 Tests Passed):",
        paragraph1: `Your defensive guard around Line ${profile.faultyLine.line} resolved the boundary edge case while maintaining ${nodeComplexity} complexity.`,
        paragraph2:
          "Notice how handling empty or null pointers upfront keeps the core pointer manipulation clean and O(1) in auxiliary space.",
      }
    }

    if (codeRunOutcome === "warning") {
      return {
        label:
          taskDetail?.socraticHint?.triggerLabel ||
          `Socratic Hint (Triggered by Line ${profile.faultyLine.line}):`,
        paragraph1:
          taskDetail?.socraticHint?.paragraph1 ||
          profile.faultyLine.calloutDetail,
        paragraph2:
          taskDetail?.socraticHint?.paragraph2 ||
          profile.faultyLine.suggestedFixHint,
      }
    }

    return {
      label:
        taskDetail?.socraticHint?.triggerLabel ||
        `Socratic Guidance (${nodeLabel}):`,
      paragraph1:
        taskDetail?.socraticHint?.paragraph1 || modeTiers[0]?.content,
      paragraph2: taskDetail?.socraticHint?.paragraph2 || null,
    }
  }, [
    activeMode,
    taskDetail,
    modeTiers,
    selectedOption,
    selectedQuizOptionObj,
    codeRunOutcome,
    profile,
    nodeComplexity,
    nodeLabel,
  ])

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col overflow-hidden bg-[#F8FAFC] text-[#111827] dark:bg-[#0d101a] dark:text-slate-200 select-none",
        className
      )}
    >
      {/* ==================== 1. ZERO HEADER ==================== */}
      <div className="shrink-0 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/90 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-400 shadow-xs">
              <Bot className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#111827] dark:text-slate-100 tracking-tight">
                  Zero
                </h2>
                <span
                  title="Zero-Spoiler Socratic Guidance Engine"
                  className="inline-flex items-center gap-1 rounded-full border border-[#C7D2FE] bg-[#E0E7FF] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-[#3730A3] dark:border-purple-500/30 dark:bg-purple-500/15 dark:text-purple-300"
                >
                  <ShieldCheck className="size-2.5" />
                  <span>Zero-Spoiler</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#E6F4EE] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-[#059669] dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                  <span className="size-1.5 rounded-full bg-[#059669] dark:bg-emerald-400 animate-pulse" />
                  <span>RAG</span>
                </span>
              </div>
              <p className="mt-0.5 truncate text-[10.5px] text-[#4B5563] dark:text-slate-400">
                Socratic Companion • {taskDetail?.slideLabel || profile.slideCitation.slideTitle || "Courseware Slides"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Zero"
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-[#D1D8E3] bg-[#FFFFFF] text-[#4B5563] transition-colors hover:border-[#CBD5E1] hover:text-[#111827] dark:border-slate-800 dark:bg-[#141824] dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* ==================== 2. THIN CONTEXT STRIP ==================== */}
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-[#D1D8E3] dark:border-slate-800/80 bg-[#EEF1F6] dark:bg-[#131622] px-2.5 py-1.5 text-[10.5px]">
          {activeMode === "coding" && codeRunOutcome === "warning" ? (
            <>
              <div className="flex min-w-0 items-center gap-1.5 text-rose-600 dark:text-amber-400">
                <AlertTriangle className="size-3.5 shrink-0 text-rose-500 dark:text-rose-400" />
                <span className="truncate font-medium">
                  Fault at <strong className="font-mono text-[#111827] dark:text-slate-200">Line {profile.faultyLine.line}</strong>
                </span>
              </div>
              {onFocusFaultyLine && (
                <button
                  type="button"
                  onClick={() => onFocusFaultyLine(profile.faultyLine.line)}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2 py-0.5 font-mono text-[9.5px] font-bold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-amber-300 dark:hover:bg-rose-500/25"
                >
                  <Target className="size-2.5" />
                  <span>Jump Ln {profile.faultyLine.line}</span>
                </button>
              )}
            </>
          ) : activeMode === "coding" && codeRunOutcome === "passed" ? (
            <div className="flex items-center gap-1.5 text-[#059669] dark:text-emerald-400 font-medium">
              <CheckCircle2 className="size-3.5 shrink-0" />
              <span>All 8/8 tests passed • Invariant verified</span>
            </div>
          ) : activeMode === "quiz" && selectedOption ? (
            <div className="flex items-center gap-1.5 text-[#4F46E5] dark:text-cyan-400 font-medium truncate">
              <Sparkles className="size-3.5 shrink-0 text-[#4F46E5] dark:text-indigo-400" />
              <span>Context: Option {selectedOption} chosen</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-[#4B5563] dark:text-slate-400 truncate">
              <span className="size-1.5 rounded-full bg-[#4F46E5] dark:bg-indigo-400 shrink-0" />
              <span className="truncate">
                Context: <strong className="text-[#111827] dark:text-slate-200">{nodeLabel}</strong> • {activeMode === "theory" ? "Theory" : activeMode === "quiz" ? "Quiz" : "Coding"}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ==================== 3. SCROLLABLE CONTENT BODY ==================== */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3.5 custom-scrollbar">
        {/* Concept Check Card */}
        <div className="rounded-r-xl rounded-l border border-y-[#D1D8E3] border-r-[#D1D8E3] border-l-4 border-l-[#4F46E5] bg-[#FFFFFF] dark:border-y-slate-800/80 dark:border-r-slate-800/80 dark:border-l-indigo-400 dark:bg-[#0d0f17] p-3.5 shadow-sm space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#4F46E5] dark:text-indigo-300">
            <Lightbulb className="size-3.5 shrink-0 text-[#4F46E5] dark:text-indigo-400" />
            <span>{primaryGuidance.label}</span>
          </div>

          <p className="text-xs leading-relaxed text-[#111827] dark:text-slate-300">
            <TheoryInlineText text={String(primaryGuidance.paragraph1 || "")} />
          </p>

          {primaryGuidance.paragraph2 && (
            <div className="mt-2 flex items-start gap-2 rounded-lg border border-[#C7D2FE] bg-[#EEF2FF] p-2.5 text-[11px] leading-relaxed text-[#3730A3] dark:border-slate-800 dark:bg-[#121520] dark:text-cyan-300">
              <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-[#4F46E5] dark:text-indigo-400" />
              <span>
                <TheoryInlineText text={String(primaryGuidance.paragraph2)} />
              </span>
            </div>
          )}
        </div>

        {/* 3-Tier Progressive Hint Ladder */}
        <div className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#0d0f17] p-3 space-y-2.5 shadow-sm">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-mono font-bold tracking-wider text-[#4B5563] dark:text-slate-400 uppercase">
              Progressive Hint Ladder
            </span>
            <span className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">
              {unlockedTierCount}/3 Tiers Unlocked
            </span>
          </div>

          {/* Segmented Control 3 Tiers */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#E4E9F2] dark:bg-[#121520] p-1">
            {modeTiers.map((t: any) => {
              const isUnlocked = t.tier <= unlockedTierCount
              const isSelected = selectedTier === t.tier
              return (
                <button
                  key={t.tier}
                  type="button"
                  onClick={() => handleSelectTierTab(t.tier)}
                  className={cn(
                    "flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-[10.5px] font-semibold transition-all",
                    isSelected
                      ? "border border-[#C7D2FE] bg-[#FFFFFF] text-[#4F46E5] shadow-xs font-bold dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-white"
                      : isUnlocked
                      ? "text-[#4B5563] hover:text-[#111827] hover:bg-white/60 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800/50"
                      : "text-[#94A3B8] opacity-60 hover:text-[#64748B] dark:text-slate-500 dark:opacity-60 dark:hover:text-slate-400"
                  )}
                >
                  {isUnlocked ? (
                    <Unlock className="size-3 shrink-0 text-[#4F46E5] dark:text-indigo-400" />
                  ) : (
                    <Lock className="size-3 shrink-0 text-[#94A3B8] dark:text-slate-500" />
                  )}
                  <span>Tier {t.tier}</span>
                </button>
              )
            })}
          </div>

          {activeTierObj && (
            <div className="rounded-xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#F1F5F9] dark:bg-[#121520] p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold tracking-wide uppercase text-[#4F46E5] dark:text-indigo-400">
                  Tier {activeTierObj.tier} • {activeTierObj.badge}
                </span>
              </div>
              <div className="text-xs font-bold text-[#111827] dark:text-slate-100">
                {activeTierObj.title}
              </div>
              <p className="text-[11.5px] leading-relaxed text-[#111827] dark:text-slate-300 pt-0.5">
                <TheoryInlineText text={String(activeTierObj.content || "")} />
              </p>
            </div>
          )}
        </div>

        {/* Optional Resource Preview (Slide Excerpt or Dry-Run Table) */}
        {activeResourceView && (
          <div className="rounded-xl border border-[#C7D2FE] dark:border-indigo-500/40 bg-[#F8FAFC] dark:bg-[#0d0f17] p-3 animate-in fade-in duration-150">
            <div className="flex items-center justify-between border-b border-[#D1D8E3] dark:border-slate-800 pb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#4F46E5] dark:text-cyan-400">
                {activeResourceView === "slide" ? (
                  <>
                    <FileText className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                    <span>{profile.slideCitation.slideTitle}</span>
                  </>
                ) : (
                  <>
                    <BarChart2 className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
                    <span>{profile.dryRunTable.title}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveResourceView(null)}
                className="cursor-pointer rounded-lg p-1 text-[#4B5563] hover:bg-[#E4E9F2] hover:text-[#111827] dark:text-slate-400 dark:hover:bg-[#141824] dark:hover:text-slate-200"
              >
                <X className="size-3.5" />
              </button>
            </div>

            {activeResourceView === "slide" ? (
              <div className="mt-2.5 space-y-2 text-xs">
                <div className="font-mono text-[10px] text-[#4B5563] dark:text-slate-400">
                  {profile?.slideCitation?.courseRef || "Course Reference Slide"}
                </div>
                <p className="rounded-lg border border-[#D1D8E3] dark:border-slate-800 bg-[#FFFFFF] dark:bg-[#121520] p-2.5 text-[11.5px] leading-relaxed text-[#111827] dark:text-slate-200">
                  “{profile?.slideCitation?.excerpt || "Review the key invariant and edge conditions for this algorithm."}”
                </p>
                {profile?.slideCitation?.keyInvariant && (
                  <div className="rounded-lg border border-[#A7F3D0] dark:border-emerald-500/30 bg-[#E6F4EE] dark:bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[10.5px] text-[#059669] dark:text-emerald-400 font-semibold">
                    {profile.slideCitation.keyInvariant}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-2 max-h-44 overflow-y-auto overflow-x-auto custom-scrollbar">
                <table className="w-full border-collapse text-left font-mono text-[10px]">
                  <thead>
                    <tr className="border-b border-[#D1D8E3] dark:border-slate-800 text-[#4F46E5] dark:text-cyan-400 sticky top-0 bg-[#E4E9F2] dark:bg-[#0d0f17]">
                      {(profile?.dryRunTable?.columns || ["Step", "Variable", "State"]).map((col: string) => (
                        <th key={col} className="px-2 py-1 font-semibold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800/60 text-[#111827] dark:text-slate-300">
                    {(profile?.dryRunTable?.rows || []).map(
                      (row: string[], rIdx: number) => {
                        const isLastRow = rIdx === (profile?.dryRunTable?.rows?.length ?? 0) - 1
                        return (
                          <tr
                            key={rIdx}
                            className={cn(
                              isLastRow && "bg-amber-100 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
                            )}
                          >
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="px-2 py-1">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        )
                      }
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ==================== 4. FIXED FOOTER ==================== */}
      <div className="shrink-0 space-y-2 border-t border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0d0f17]/95 p-3.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              setActiveResourceView((prev) =>
                prev === "slide" ? null : "slide"
              )
            }
            className={cn(
              "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors",
              activeResourceView === "slide"
                ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500/60 dark:bg-indigo-500/20 dark:text-indigo-300"
                : "border border-[#D1D8E3] bg-[#FFFFFF] text-[#111827] hover:border-[#CBD5E1] hover:text-[#4F46E5] dark:border-slate-800 dark:bg-[#121520] dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            )}
          >
            <FileText className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
            <span className="truncate">Lecture Slides</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setActiveResourceView((prev) =>
                prev === "dryrun" ? null : "dryrun"
              )
            }
            className={cn(
              "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors",
              activeResourceView === "dryrun"
                ? "border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5] dark:border-indigo-500/60 dark:bg-indigo-500/20 dark:text-indigo-300"
                : "border border-[#D1D8E3] bg-[#FFFFFF] text-[#111827] hover:border-[#CBD5E1] hover:text-[#4F46E5] dark:border-slate-800 dark:bg-[#121520] dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            )}
          >
            <BarChart2 className="size-3.5 text-[#4F46E5] dark:text-indigo-400" />
            <span className="truncate">Dry-Run Trace</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleUnlockNextTier}
          className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-transparent bg-[#4F46E5] hover:bg-[#4338CA] text-xs font-bold text-white shadow-xs transition-all active:scale-[0.99] dark:border-indigo-500/40 dark:bg-indigo-500/20 dark:text-indigo-300 dark:hover:bg-indigo-500/30"
        >
          <Sparkles className="size-3.5 text-white dark:text-indigo-400" />
          <span>
            {hintsRemaining > 0
              ? `Ask Zero for Next Hint (${hintsRemaining}/3 Left)`
              : "All 3 Hint Tiers Unlocked (Cycle Tiers)"}
          </span>
        </button>
      </div>
    </div>
  )
}

export default SocraticTutorPanel

