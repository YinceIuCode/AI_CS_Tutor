"use client"

import * as React from "react"

function CenterSpinnerOverlay({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center"
    >
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-[#0d1117]/85 px-6 py-5 shadow-2xl backdrop-blur-md">
        <div className="size-8 rounded-full border-2 border-indigo-400/30 border-t-indigo-400 animate-spin" />
        <span className="text-sm font-medium text-slate-200">{label}</span>
      </div>
    </div>
  )
}

export function RoadmapPageSkeleton() {
  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-surface-secondary p-2.5 text-text-primary">
      <div className="grid h-full min-h-0 w-full flex-1 grid-cols-1 gap-2.5 lg:grid-cols-12 overflow-hidden opacity-40 blur-[1px]">
        <section className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-sm lg:col-span-8 xl:col-span-9">
          <div className="grid h-13 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-border-subtle bg-surface px-4 animate-pulse">
            <div className="flex items-center gap-2.5">
              <div className="size-7 rounded-lg bg-slate-200 dark:bg-[#24283b]" />
              <div className="h-4 w-24 rounded bg-slate-200 dark:bg-[#24283b]" />
              <div className="hidden h-4 w-px bg-border-subtle md:block" />
              <div className="hidden h-3.5 w-32 rounded bg-slate-200/80 dark:bg-[#1f2335] md:block" />
            </div>

            <div className="h-8 w-44 rounded-xl border border-border-subtle bg-slate-200/80 dark:bg-[#1a1b26]" />

            <div className="flex items-center justify-end gap-2">
              <div className="size-8 rounded-lg bg-slate-200 dark:bg-[#1f2335]" />
              <div className="size-8 rounded-lg bg-slate-200 dark:bg-[#1f2335]" />
              <div className="h-8 w-20 rounded-full bg-slate-200 dark:bg-[#1f2335]" />
              <div className="size-8 rounded-full bg-slate-200 dark:bg-[#24283b]" />
            </div>
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden bg-[#EEF1F6] dark:bg-[#0E1320]">
            <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-xl border border-border-subtle/70 bg-white/70 dark:bg-[#161925]/70 p-1 animate-pulse">
              <div className="h-6 w-14 rounded-lg bg-slate-200 dark:bg-[#24283b]" />
              <div className="h-6 w-20 rounded-lg bg-slate-200/70 dark:bg-[#1f2335]" />
              <div className="h-6 w-24 rounded-lg bg-slate-200/70 dark:bg-[#1f2335]" />
              <div className="h-6 w-20 rounded-lg bg-slate-200/70 dark:bg-[#1f2335]" />
            </div>

            <div className="flex h-full w-full items-center justify-center blur-[1px]">
              <div className="relative h-[380px] w-[720px] max-w-[92%] animate-pulse">
                <svg
                  viewBox="0 0 720 380"
                  className="h-full w-full"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M 110 190 C 190 190, 210 95, 290 95"
                    stroke="rgba(99, 102, 241, 0.35)"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                  />
                  <path
                    d="M 110 190 C 190 190, 210 285, 290 285"
                    stroke="rgba(99, 102, 241, 0.35)"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                  />
                  <path
                    d="M 350 95 C 430 95, 450 140, 515 140"
                    stroke="rgba(99, 102, 241, 0.3)"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                  />
                  <path
                    d="M 350 285 C 430 285, 450 240, 515 240"
                    stroke="rgba(99, 102, 241, 0.3)"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                  />
                  <path
                    d="M 555 140 C 600 140, 610 190, 645 190"
                    stroke="rgba(129, 140, 248, 0.28)"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                  />
                  <path
                    d="M 555 240 C 600 240, 610 190, 645 190"
                    stroke="rgba(129, 140, 248, 0.28)"
                    strokeWidth="2.2"
                    strokeDasharray="6 6"
                  />
                </svg>

                <div className="absolute top-[154px] left-[54px] flex flex-col items-center gap-2">
                  <div className="size-14 rounded-full border border-indigo-400/35 bg-indigo-500/15" />
                  <div className="h-9 w-36 rounded-lg border border-indigo-400/20 bg-slate-300/60 dark:bg-[#1f2335]/80" />
                </div>

                <div className="absolute top-[58px] left-[272px] flex flex-col items-center gap-2">
                  <div className="size-13 rounded-full border border-indigo-400/25 bg-indigo-500/10" />
                  <div className="h-9 w-36 rounded-lg border border-indigo-400/15 bg-slate-300/50 dark:bg-[#1f2335]/70" />
                </div>

                <div className="absolute top-[248px] left-[272px] flex flex-col items-center gap-2">
                  <div className="size-13 rounded-full border border-indigo-400/25 bg-indigo-500/10" />
                  <div className="h-9 w-36 rounded-lg border border-indigo-400/15 bg-slate-300/50 dark:bg-[#1f2335]/70" />
                </div>

                <div className="absolute top-[108px] left-[495px] flex flex-col items-center gap-2">
                  <div className="size-12 rounded-full border border-indigo-400/20 bg-indigo-500/10" />
                  <div className="h-8 w-32 rounded-lg border border-indigo-400/15 bg-slate-300/45 dark:bg-[#1f2335]/65" />
                </div>

                <div className="absolute top-[156px] left-[625px] flex flex-col items-center gap-2">
                  <div className="size-14 rounded-full border border-amber-400/30 bg-amber-500/10" />
                  <div className="h-8 w-28 rounded-lg border border-amber-400/20 bg-slate-300/45 dark:bg-[#1f2335]/65" />
                </div>
              </div>
            </div>
          </div>

          <div className="flex h-11 shrink-0 items-center justify-between border-t border-border-subtle bg-surface px-4 animate-pulse">
            <div className="flex items-center gap-4">
              <div className="h-3 w-16 rounded bg-slate-200 dark:bg-[#24283b]" />
              <div className="h-3 w-14 rounded bg-slate-200 dark:bg-[#24283b]" />
              <div className="h-3 w-14 rounded bg-slate-200 dark:bg-[#24283b]" />
            </div>
            <div className="h-7 w-24 rounded-lg bg-slate-200 dark:bg-[#24283b]" />
          </div>
        </section>

        <aside className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-[#C5DCEF] bg-[#F8FBFE] dark:border-[#292e42] dark:bg-[#1a1b26] lg:col-span-4 xl:col-span-3 shadow-sm animate-pulse">
          <div className="flex items-center justify-between gap-2.5 border-b border-[#C5DCEF] dark:border-[#292e42] bg-[#F5FAFE]/90 dark:bg-[#16161e]/70 p-3.5">
            <div className="flex items-center gap-2.5">
              <div className="size-8 rounded-lg bg-slate-200 dark:bg-[#24283b]" />
              <div className="space-y-1.5">
                <div className="h-3.5 w-28 rounded bg-slate-200 dark:bg-[#24283b]" />
                <div className="h-2.5 w-20 rounded bg-slate-200/80 dark:bg-[#1f2335]" />
              </div>
            </div>
            <div className="h-7 w-24 rounded-lg bg-slate-200 dark:bg-[#24283b]" />
          </div>

          <div className="border-b border-[#C5DCEF]/80 dark:border-[#292e42] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 rounded bg-slate-200 dark:bg-[#24283b]" />
              <div className="h-3.5 w-10 rounded bg-slate-200 dark:bg-[#24283b]" />
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-[#24283b]" />
            <div className="h-2.5 w-32 rounded bg-slate-200/70 dark:bg-[#1f2335]" />
          </div>

          <div className="flex-1 space-y-2.5 overflow-hidden p-3.5">
            <div className="flex items-center justify-between pb-1">
              <div className="h-3 w-16 rounded bg-slate-200 dark:bg-[#24283b]" />
              <div className="h-6 w-36 rounded-lg bg-slate-200/80 dark:bg-[#24283b]" />
            </div>
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 rounded-xl border border-slate-200/80 dark:border-[#292e42] bg-white/80 dark:bg-[#16161e] p-3"
              >
                <div className="size-8 shrink-0 rounded-full bg-slate-200 dark:bg-[#24283b]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3.5 w-4/5 rounded bg-slate-200 dark:bg-[#24283b]" />
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 w-14 rounded bg-slate-200/80 dark:bg-[#1f2335]" />
                    <div className="h-2.5 w-16 rounded bg-slate-200/70 dark:bg-[#1f2335]" />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="shrink-0 border-t border-[#D1D8E3] dark:border-[#292e42] p-3.5">
            <div className="h-9 w-full rounded-lg bg-slate-200 dark:bg-[#24283b]" />
          </div>
        </aside>
      </div>
      <CenterSpinnerOverlay label="Loading roadmap..." />
    </div>
  )
}

export function WorkspacePageSkeleton() {
  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#EEF1F6] dark:bg-[#0b0d14] text-[#111827] dark:text-slate-300">
      <div className="flex h-full w-full flex-col overflow-hidden opacity-40 blur-[1px]">
      <header className="flex h-14 w-full shrink-0 items-center justify-between gap-4 border-b border-[#D1D8E3] dark:border-slate-800/80 bg-[#F8FAFC]/95 dark:bg-[#0b0d14]/90 px-4 sm:px-6 animate-pulse">
        <div className="flex items-center gap-3">
          <div className="h-8 w-24 rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="h-4 w-px bg-slate-300 dark:bg-slate-800" />
          <div className="h-4 w-44 rounded bg-slate-200 dark:bg-slate-800" />
        </div>

        <div className="hidden md:flex items-center gap-1 rounded-xl border border-[#D1D8E3] dark:border-slate-800 bg-[#E4E9F2] dark:bg-[#0d0f17] p-1">
          <div className="h-7 w-24 rounded-lg bg-white dark:bg-indigo-500/20" />
          <div className="h-7 w-20 rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
          <div className="h-7 w-24 rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
        </div>

        <div className="flex items-center gap-2">
          <div className="h-8 w-28 rounded-lg bg-indigo-500/20" />
          <div className="size-8 rounded-lg bg-slate-200 dark:bg-slate-800" />
          <div className="h-8 w-16 rounded-full bg-slate-200 dark:bg-slate-800" />
          <div className="size-8 rounded-full bg-slate-200 dark:bg-slate-800" />
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-[1440px] flex-1 min-h-0 grid-cols-1 gap-6 overflow-hidden p-6 lg:grid-cols-12 animate-pulse">
        <div className="flex flex-col gap-5 lg:col-span-8">
          <div className="rounded-2xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <div className="h-5 w-20 rounded-full bg-indigo-500/20" />
              <div className="h-5 w-28 rounded-full bg-slate-200 dark:bg-slate-800" />
            </div>
            <div className="h-7 w-3/4 rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="space-y-2.5 pt-2">
              <div className="h-3.5 w-full rounded bg-slate-200/90 dark:bg-slate-800/90" />
              <div className="h-3.5 w-11/12 rounded bg-slate-200/80 dark:bg-slate-800/80" />
              <div className="h-3.5 w-4/5 rounded bg-slate-200/80 dark:bg-slate-800/80" />
              <div className="h-3.5 w-5/6 rounded bg-slate-200/70 dark:bg-slate-800/70" />
              <div className="h-3.5 w-2/3 rounded bg-slate-200/70 dark:bg-slate-800/70" />
            </div>
            <div className="mt-4 h-36 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0d101a]" />
            <div className="space-y-2.5 pt-2">
              <div className="h-3.5 w-full rounded bg-slate-200/80 dark:bg-slate-800/80" />
              <div className="h-3.5 w-9/12 rounded bg-slate-200/70 dark:bg-slate-800/70" />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4 lg:col-span-4">
          <div className="rounded-2xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-5 space-y-3.5">
            <div className="h-4 w-32 rounded bg-indigo-500/20" />
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-start gap-2.5">
                <div className="mt-1 size-2 shrink-0 rounded-full bg-indigo-400/50" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3 w-3/4 rounded bg-slate-200/70 dark:bg-slate-800/70" />
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-[#D1D8E3] dark:border-slate-800/80 bg-[#FFFFFF] dark:bg-[#121520] p-5 space-y-3">
            <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-9 w-full rounded-xl bg-slate-200/80 dark:bg-slate-800/80" />
            <div className="h-9 w-full rounded-xl bg-indigo-500/15" />
          </div>
        </div>
      </div>
      </div>
      <CenterSpinnerOverlay label="Loading lesson..." />
    </div>
  )
}
