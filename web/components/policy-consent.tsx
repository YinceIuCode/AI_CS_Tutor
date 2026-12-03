"use client"

import * as React from "react"
import { ShieldCheck, X } from "lucide-react"
import { CURRENT_POLICY_VERSION } from "@/services/authService"

interface PolicyConsentCheckboxProps {
  id: string
  checked: boolean
  disabled?: boolean
  error?: string | null
  onChange: (checked: boolean) => void
  onOpenPolicy: () => void
}

export function PolicyConsentCheckbox({
  id,
  checked,
  disabled = false,
  error,
  onChange,
  onOpenPolicy,
}: PolicyConsentCheckboxProps) {
  return (
    <div className="space-y-1.5 pt-0.5">
      <label
        htmlFor={id}
        className="flex cursor-pointer items-start gap-2.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400 select-none"
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 size-3.5 shrink-0 cursor-pointer rounded border-slate-300 dark:border-slate-700 accent-[#4F46E5]"
        />
        <span>
          I agree to the{" "}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onOpenPolicy()
            }}
            className="cursor-pointer font-semibold text-[#4F46E5] dark:text-[#7aa2f7] underline underline-offset-2 hover:text-[#4338CA] dark:hover:text-[#89b4fa] transition-colors"
          >
            Terms of Service and Shared Knowledge Policy
          </button>
          , allowing anonymized text chunks and embeddings from my uploaded course materials to speed up indexing and enrich course roadmaps. Original PDFs and personal data are never shared.
        </span>
      </label>
      {error && (
        <p className="pl-6 text-[11px] font-medium text-red-500 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}

interface PolicyModalProps {
  open: boolean
  onClose: () => void
}

export function PolicyModal({ open, onClose }: PolicyModalProps) {
  React.useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown, true)
    return () => window.removeEventListener("keydown", handleKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => {
        e.stopPropagation()
        onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="policy-modal-title"
    >
      <div
        className="w-full max-w-[460px] rounded-xl border border-[#292e42] bg-[#16161e] p-5 text-[#c0caf5] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#292e42] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 text-[#7aa2f7]">
              <ShieldCheck className="size-4" />
            </div>
            <div>
              <h3 id="policy-modal-title" className="text-sm font-bold text-white">
                Terms of Service &amp; Shared Knowledge Policy
              </h3>
              <span className="inline-block font-mono text-[10px] text-[#787c99]">
                Version {CURRENT_POLICY_VERSION}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policy modal"
            className="cursor-pointer rounded-md p-1 text-[#787c99] hover:bg-[#24283b] hover:text-white transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs leading-relaxed text-[#a9b1d6]">
          <div>
            <p className="font-semibold text-white">1. What is shared</p>
            <p className="mt-0.5 text-[#9aa5ce]">
              Only processed, anonymized text chunks and vector embeddings extracted from uploaded course materials.
            </p>
          </div>
          <div>
            <p className="font-semibold text-white">2. What stays private</p>
            <p className="mt-0.5 text-[#9aa5ce]">
              Original PDF files, account identity, code submissions, and personal learning progress are never exposed to other users.
            </p>
          </div>
          <div>
            <p className="font-semibold text-white">3. Why it helps</p>
            <p className="mt-0.5 text-[#9aa5ce]">
              Reusing verified chunks speeds up PDF processing and keeps course skill trees accurate and up to date.
            </p>
          </div>
          <div>
            <p className="font-semibold text-white">4. Upload guidelines</p>
            <p className="mt-0.5 text-[#9aa5ce]">
              Only upload academic or course-related materials; do not upload confidential or personal documents.
            </p>
          </div>
        </div>

        <div className="mt-5 flex justify-end border-t border-[#292e42] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[#3b4261] bg-[#1a1b26] px-3.5 font-mono text-xs font-semibold text-[#c0caf5] hover:border-[#7aa2f7] hover:text-white transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
