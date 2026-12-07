"use client"

import * as React from "react"
import katex from "katex"
import { Copy, Check, FileText } from "lucide-react"

interface TheoryMarkdownViewProps {
  content: string
  onOpenPdfSlides?: () => void
}

const CITATION_REGEX = /\[([^\[\]]+?\.pdf)\s*[-–—]\s*(?:Trang|Page)\s*(\d+)\]/gi

const BARE_LATEX_CMD_REGEX =
  /\\(?:sqrt|frac|sum|int|prod|lim|mathbb|mathbf|mathrm|mathcal|text|alpha|beta|gamma|delta|theta|lambda|sigma|omega|pi|infty|cdot|times|pm|leq|geq|le|ge|neq|ne|approx|equiv|in|notin|subset|subseteq|cup|cap|to|rightarrow|Rightarrow|partial|nabla|vec|hat|bar|left|right|log|ln|sin|cos|tan|det|binom|forall|exists|dots|ldots|cdots)\b/

const VN_DIACRITIC_REGEX = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i

function wrapBareLatex(segment: string): string {
  if (!segment || segment.includes("$") || !BARE_LATEX_CMD_REGEX.test(segment)) {
    return segment
  }
  const trimmed = segment.trim()
  const hasProseWords =
    VN_DIACRITIC_REGEX.test(trimmed) ||
    /\b(?:the|and|for|with|from|that|this|which|where|when|then|into|over|under|using|between|because|since|therefore|choose|select|option|answer|function|value|matrix|vector|space|distance|formula|equation)\b/i.test(
      trimmed
    )
  if (!hasProseWords) {
    return `$${trimmed}$`
  }

  return segment.replace(
    /(?:[A-Za-z0-9_|^]+\s*[=<>≤≥]\s*)?(?:\\[A-Za-z]+(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*|[A-Za-z0-9_|()^+\-*/=.,\s\[\]{}])*\\[A-Za-z]+(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*(?:[\s^_0-9A-Za-z()+\-*/=.,{}\[\]|])*/g,
    (match) => {
      const m = match.trim()
      if (!m || !BARE_LATEX_CMD_REGEX.test(m)) return match
      const lead = match.slice(0, match.indexOf(m))
      const trail = match.slice(match.indexOf(m) + m.length)
      return `${lead}$${m}$${trail}`
    }
  )
}

const ESCAPED_CRLF_REGEX = /\\+r\\+n/g
const ESCAPED_LF_REGEX =
  /\\+n(?!(?:abla|eq|e|otin|u|atural|eg|i|ewline|oindent|olimits|ormalsize|ot|parallel|leq|geq|subseteq|supseteq|less|gtr|mid|vdash|Vdash)\b)/g

export function normalizeEscapedMarkdown(raw: string): string {
  if (!raw) return ""
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(ESCAPED_CRLF_REGEX, "\n")
    .replace(ESCAPED_LF_REGEX, "\n")
}

export function normalizeMathDelimiters(raw: string): string {
  if (!raw) return ""
  const segments = raw.split(/(```[\s\S]*?```|`[^`\n]+`)/g)
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment
      const delimited = segment
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner) => `$$${inner}$$`)
        .replace(/\\\((.+?)\\\)/g, (_m, inner) => `$${inner}$`)
      return wrapBareLatex(delimited)
    })
    .join("")
}

function renderKatexHtml(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    })
  } catch {
    return latex
  }
}

function renderInlineMarkdown(
  text: string,
  onOpenPdfSlides?: () => void,
  keyPrefix: string = "in"
): React.ReactNode[] {
  const normalized = normalizeMathDelimiters(text)
  const tokenPattern =
    /(\[[^\[\]]+?\.pdf\s*[-–—]\s*(?:Trang|Page)\s*\d+\]|`[^`\n]+`|\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\\$|[^$\n])+?(?<!\s)\$|\*\*[^*]+?\*\*|\*[^*\n]+?\*)/gi
  const parts = normalized.split(tokenPattern)
  const nodes: React.ReactNode[] = []

  parts.forEach((part, idx) => {
    if (!part) return
    const key = `${keyPrefix}-${idx}`

    CITATION_REGEX.lastIndex = 0
    const citeMatch = CITATION_REGEX.exec(part)
    if (citeMatch && citeMatch[0] === part) {
      const fileName = citeMatch[1].trim()
      const pageNum = citeMatch[2].trim()
      const isPageEn = /\bpage\b/i.test(part)
      const shortLabel = `${isPageEn ? "Page" : "Trang"} ${pageNum}`
      const fullTooltip = `${fileName} - ${shortLabel}`
      nodes.push(
        <button
          key={key}
          type="button"
          title={fullTooltip}
          onClick={() => onOpenPdfSlides?.()}
          className="mx-1 inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#4F46E5]/30 bg-[#EEF2FF] px-2 py-0.5 align-middle font-mono text-[10.5px] font-semibold leading-none text-[#4338CA] transition-colors hover:border-[#4F46E5]/60 hover:bg-[#E0E7FF] dark:border-[#7aa2f7]/35 dark:bg-[#7aa2f7]/15 dark:text-[#a9b1d6] dark:hover:border-[#7aa2f7]/60 dark:hover:bg-[#7aa2f7]/25 dark:hover:text-white"
        >
          <FileText className="size-2.5 shrink-0 text-[#4F46E5] dark:text-[#7aa2f7]" />
          <span>{shortLabel}</span>
        </button>
      )
      return
    }

    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      nodes.push(
        <code
          key={key}
          className="mx-0.5 rounded-md border border-[#CBD5E1]/80 bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[12px] font-medium text-[#4338CA] dark:border-slate-700/80 dark:bg-[#1a1e2e] dark:text-[#7dcfff]"
        >
          {part.slice(1, -1)}
        </code>
      )
      return
    }

    if (part.startsWith("$$") && part.endsWith("$$") && part.length > 4) {
      const html = renderKatexHtml(part.slice(2, -2), true)
      nodes.push(
        <span
          key={key}
          className="my-2 block overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )
      return
    }

    if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
      const html = renderKatexHtml(part.slice(1, -1), false)
      nodes.push(
        <span
          key={key}
          className="inline-block align-baseline"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )
      return
    }

    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      const inner = part.slice(2, -2)
      nodes.push(
        <strong
          key={key}
          className="font-semibold text-[#0F172A] dark:text-slate-100"
        >
          {renderInlineMarkdown(inner, onOpenPdfSlides, `${key}-b`)}
        </strong>
      )
      return
    }

    if (part.startsWith("*") && part.endsWith("*") && part.length >= 2) {
      const inner = part.slice(1, -1)
      nodes.push(
        <em key={key} className="italic text-[#334155] dark:text-slate-200">
          {renderInlineMarkdown(inner, onOpenPdfSlides, `${key}-i`)}
        </em>
      )
      return
    }

    const cleaned = part.replace(/\*\*/g, "")
    if (cleaned) {
      nodes.push(<React.Fragment key={key}>{cleaned}</React.Fragment>)
    }
  })

  return nodes
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = React.useState(false)

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {})
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="my-4 overflow-hidden rounded-xl border border-[#CBD5E1] bg-[#0f172a] shadow-sm dark:border-slate-800 dark:bg-[#0b0e17]">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3.5 py-2">
        <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200"
        >
          {copied ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-slate-200 custom-scrollbar">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes("|") || !trimmed.includes("-")) return false
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed)
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim())
}

export function TheoryInlineText({
  text,
  onOpenPdfSlides,
}: {
  text: string
  onOpenPdfSlides?: () => void
}) {
  return <>{renderInlineMarkdown(text || "", onOpenPdfSlides, "ti")}</>
}

export function TheoryMarkdownView({
  content,
  onOpenPdfSlides,
}: TheoryMarkdownViewProps) {
  const renderedBlocks = React.useMemo(() => {
    const unescaped = normalizeEscapedMarkdown(content || "")
    const normalizedContent = normalizeMathDelimiters(unescaped)
    const lines = normalizedContent.split("\n")
    const blocks: React.ReactNode[] = []
    let i = 0
    let headingCount = 0

    while (i < lines.length) {
      const rawLine = lines[i]
      const trimmed = rawLine.trim()

      if (!trimmed) {
        i++
        continue
      }

      if (trimmed.startsWith("```")) {
        const lang = trimmed.slice(3).trim()
        const codeLines: string[] = []
        i++
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i])
          i++
        }
        if (i < lines.length) i++
        blocks.push(
          <CodeBlock
            key={`code-${i}`}
            language={lang}
            code={codeLines.join("\n")}
          />
        )
        continue
      }

      if (trimmed.startsWith("$$")) {
        if (trimmed.endsWith("$$") && trimmed.length > 4) {
          const latex = trimmed.slice(2, -2).trim()
          blocks.push(
            <div
              key={`math-${i}`}
              className="my-4 overflow-x-auto py-1 text-[#0F172A] dark:text-slate-100"
              dangerouslySetInnerHTML={{ __html: renderKatexHtml(latex, true) }}
            />
          )
          i++
          continue
        }
        const mathLines: string[] = [trimmed.slice(2)]
        i++
        while (i < lines.length && !lines[i].trim().endsWith("$$")) {
          mathLines.push(lines[i])
          i++
        }
        if (i < lines.length) {
          const endLine = lines[i].trim()
          if (endLine.length > 2) {
            mathLines.push(endLine.slice(0, -2))
          }
          i++
        }
        blocks.push(
          <div
            key={`math-${i}`}
            className="my-4 overflow-x-auto py-1 text-[#0F172A] dark:text-slate-100"
            dangerouslySetInnerHTML={{ __html: renderKatexHtml(mathLines.join("\n"), true) }}
          />
        )
        continue
      }

      if (/^([-*_]){3,}$/.test(trimmed)) {
        blocks.push(
          <hr
            key={`hr-${i}`}
            className="my-6 border-t border-[#E2E8F0] dark:border-slate-800/90"
          />
        )
        i++
        continue
      }

      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/)
      if (headingMatch) {
        const level = headingMatch[1].length
        const headingText = headingMatch[2].trim()
        const numPrefix = headingText.match(/^(\d+)[\.\)]\s+(.+)$/)
        const isFirst = headingCount === 0
        headingCount++

        if (level <= 2) {
          blocks.push(
            <div
              key={`h-${i}`}
              className={`${isFirst ? "mt-1" : "mt-8"} mb-3 border-b border-[#E2E8F0] pb-2.5 dark:border-slate-800/80`}
            >
              <h4 className="flex items-center gap-2.5 text-[16px] font-bold tracking-tight text-[#0F172A] dark:text-slate-100">
                {numPrefix && (
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-[#C7D2FE] bg-[#EEF2FF] font-mono text-[11px] font-bold text-[#4F46E5] dark:border-indigo-500/35 dark:bg-indigo-500/15 dark:text-indigo-300">
                    {numPrefix[1]}
                  </span>
                )}
                <span>
                  {renderInlineMarkdown(
                    numPrefix ? numPrefix[2] : headingText,
                    onOpenPdfSlides,
                    `h2-${i}`
                  )}
                </span>
              </h4>
            </div>
          )
        } else {
          blocks.push(
            <h5
              key={`h3-${i}`}
              className="mt-5 mb-2 flex items-center gap-2 text-[14.5px] font-bold text-[#1E293B] dark:text-slate-100"
            >
              {numPrefix && (
                <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-[#F1F5F9] px-1.5 font-mono text-[10.5px] font-bold text-[#4F46E5] dark:bg-slate-800 dark:text-indigo-300">
                  {numPrefix[1]}
                </span>
              )}
              <span>
                {renderInlineMarkdown(
                  numPrefix ? numPrefix[2] : headingText,
                  onOpenPdfSlides,
                  `h3-${i}`
                )}
              </span>
            </h5>
          )
        }
        i++
        continue
      }

      if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableRow(trimmed)
        i += 2
        const rows: string[][] = []
        while (i < lines.length && lines[i].trim().includes("|")) {
          rows.push(splitTableRow(lines[i]))
          i++
        }
        blocks.push(
          <div
            key={`tbl-${i}`}
            className="my-4 overflow-x-auto rounded-xl border border-[#D1D8E3] dark:border-slate-800"
          >
            <table className="w-full border-collapse text-left text-[13px]">
              <thead className="bg-[#F8FAFC] dark:bg-[#0d101b]">
                <tr>
                  {headers.map((h, hIdx) => (
                    <th
                      key={hIdx}
                      className="border-b border-[#D1D8E3] px-3.5 py-2.5 font-semibold text-[#0F172A] dark:border-slate-800 dark:text-slate-100"
                    >
                      {renderInlineMarkdown(h, onOpenPdfSlides, `th-${i}-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800/80">
                {rows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="bg-white transition-colors hover:bg-[#F8FAFC] dark:bg-[#121520] dark:hover:bg-[#161a29]"
                  >
                    {headers.map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className="px-3.5 py-2.5 leading-6 text-[#374151] dark:text-slate-300"
                      >
                        {renderInlineMarkdown(row[cIdx] || "", onOpenPdfSlides, `td-${i}-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
        continue
      }

      if (trimmed.startsWith(">")) {
        const quoteLines: string[] = []
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ""))
          i++
        }
        blocks.push(
          <blockquote
            key={`bq-${i}`}
            className="my-4 rounded-xl border-l-3 border-[#4F46E5] bg-[#EEF2FF]/65 px-4 py-3 text-[13.5px] font-normal leading-7 text-[#1E293B] dark:border-[#7aa2f7] dark:bg-[#7aa2f7]/10 dark:text-slate-200"
          >
            {quoteLines.map((ql, qIdx) => (
              <p key={qIdx} className={qIdx > 0 ? "mt-1.5" : ""}>
                {renderInlineMarkdown(ql, onOpenPdfSlides, `bq-${i}-${qIdx}`)}
              </p>
            ))}
          </blockquote>
        )
        continue
      }

      const bulletMatch = rawLine.match(/^(\s*)([-*+])\s+(.+)$/)
      if (bulletMatch) {
        const listItems: { indent: number; text: string }[] = []
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)([-*+])\s+(.+)$/)
          if (!m) break
          listItems.push({ indent: Math.min(2, Math.floor(m[1].length / 2)), text: m[3].trim() })
          i++
        }
        blocks.push(
          <ul key={`ul-${i}`} className="my-3 space-y-2.5">
            {listItems.map((item, liIdx) => (
              <li
                key={liIdx}
                style={{ paddingLeft: `${item.indent * 18}px` }}
                className="flex items-start gap-2.5 text-[14px] font-normal leading-7 text-[#374151] dark:text-slate-300"
              >
                <span
                  className={`mt-2.5 shrink-0 rounded-full ${
                    item.indent > 0
                      ? "size-1.5 border border-[#4F46E5] dark:border-[#7aa2f7]"
                      : "size-1.5 bg-[#4F46E5] dark:bg-[#7aa2f7]"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  {renderInlineMarkdown(item.text, onOpenPdfSlides, `ul-${i}-${liIdx}`)}
                </span>
              </li>
            ))}
          </ul>
        )
        continue
      }

      const orderedMatch = rawLine.match(/^(\s*)(\d+)[\.\)]\s+(.+)$/)
      if (orderedMatch) {
        const listItems: { num: string; indent: number; text: string }[] = []
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)(\d+)[\.\)]\s+(.+)$/)
          if (!m) break
          listItems.push({
            num: m[2],
            indent: Math.min(2, Math.floor(m[1].length / 2)),
            text: m[3].trim(),
          })
          i++
        }
        blocks.push(
          <ol key={`ol-${i}`} className="my-3 space-y-2.5">
            {listItems.map((item, liIdx) => (
              <li
                key={liIdx}
                style={{ paddingLeft: `${item.indent * 18}px` }}
                className="flex items-start gap-2.5 text-[14px] font-normal leading-7 text-[#374151] dark:text-slate-300"
              >
                <span className="mt-1 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md border border-[#C7D2FE] bg-[#EEF2FF] px-1.5 font-mono text-[10.5px] font-bold text-[#4F46E5] dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300">
                  {item.num}
                </span>
                <span className="min-w-0 flex-1">
                  {renderInlineMarkdown(item.text, onOpenPdfSlides, `ol-${i}-${liIdx}`)}
                </span>
              </li>
            ))}
          </ol>
        )
        continue
      }

      const paraLines: string[] = [trimmed]
      i++
      while (i < lines.length) {
        const nextRaw = lines[i]
        const nextTrim = nextRaw.trim()
        if (
          !nextTrim ||
          nextTrim.startsWith("```") ||
          nextTrim.startsWith("$$") ||
          nextTrim.startsWith("#") ||
          nextTrim.startsWith(">") ||
          /^([-*_]){3,}$/.test(nextTrim) ||
          /^(\s*)([-*+])\s+/.test(nextRaw) ||
          /^(\s*)(\d+)[\.\)]\s+/.test(nextRaw) ||
          (nextTrim.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break
        }
        paraLines.push(nextTrim)
        i++
      }

      blocks.push(
        <p
          key={`p-${i}`}
          className="my-3 text-[14px] font-normal leading-7 text-[#374151] dark:text-slate-300"
        >
          {renderInlineMarkdown(paraLines.join(" "), onOpenPdfSlides, `p-${i}`)}
        </p>
      )
    }

    return blocks
  }, [content, onOpenPdfSlides])

  return <div className="theory-markdown font-normal">{renderedBlocks}</div>
}
