import type { ProblemDetail } from "@/components/workspace/ProblemDescriptionPanel"

export function normalizeTaskToProblemDetail(
  source: any,
  fallbackTitle?: string
): ProblemDetail | null {
  if (!source || typeof source !== "object") return null

  const fallbackExamples = Array.isArray(source.testCases)
    ? source.testCases.slice(0, 3).map((tc: any, i: number) => ({
        input: tc.input || "",
        output: tc.expected ?? tc.expectedOutput ?? tc.output ?? "",
        explanation: tc.explanation || `Sample test case ${i + 1}`,
      }))
    : []

  if (source.problem && typeof source.problem === "object") {
    const p = source.problem
    let descText = ""
    if (typeof p.description === "string") {
      descText = p.description
    } else if (p.description && typeof p.description === "object") {
      const paragraphs = [p.description.paragraph1, p.description.paragraph2].filter(Boolean)
      descText =
        paragraphs.length > 0
          ? paragraphs.join("\n\n")
          : typeof p.description.description === "string"
          ? p.description.description
          : typeof p.description.summaryLead === "string"
          ? p.description.summaryLead
          : "Problem Specification"
    } else if (typeof p.summaryLead === "string") {
      descText = p.summaryLead
    } else {
      descText = "No description provided."
    }

    return {
      ...p,
      title: p.title || source.title || fallbackTitle || "Problem Specification",
      difficulty: (p.difficulty || "Medium") as "Easy" | "Medium" | "Hard",
      description: descText,
      inputFormat:
        p.inputFormat || "Standard input format according to C++ function signature.",
      outputFormat: p.outputFormat || "Standard output format or return value.",
      examples:
        Array.isArray(p.examples) && p.examples.length > 0 ? p.examples : fallbackExamples,
      constraints: Array.isArray(p.constraints)
        ? p.constraints
        : p.constraints && typeof p.constraints === "object"
        ? p.constraints
        : ["C++17 / C++20 compliance", "Optimal time and memory bounds"],
      libraryConstraints:
        !Array.isArray(source.constraints) &&
        source.constraints &&
        typeof source.constraints === "object"
          ? source.constraints
          : !Array.isArray(p.constraints) && p.constraints && typeof p.constraints === "object"
          ? p.constraints
          : null,
    }
  }

  if (typeof source.description === "object" && source.description !== null) {
    const descObj = source.description
    const paragraphs = [descObj.paragraph1, descObj.paragraph2].filter(Boolean)
    const textDescription =
      paragraphs.length > 0
        ? paragraphs.join("\n\n")
        : typeof descObj.description === "string"
        ? descObj.description
        : typeof descObj.summaryLead === "string"
        ? descObj.summaryLead
        : "Problem Specification"

    return {
      title: descObj.title || source.title || fallbackTitle || "Problem Specification",
      difficulty: (descObj.difficulty || source.difficulty || "Medium") as
        | "Easy"
        | "Medium"
        | "Hard",
      description: textDescription,
      inputFormat:
        descObj.inputFormat ||
        source.inputFormat ||
        "Standard input format according to C++ function signature.",
      outputFormat:
        descObj.outputFormat ||
        source.outputFormat ||
        "Standard output format or return value.",
      examples: Array.isArray(descObj.examples) ? descObj.examples : fallbackExamples,
      constraints: descObj.constraints ||
        source.constraints || [
          "C++17 / C++20 compliance",
          "Optimal time and memory bounds",
        ],
    }
  }

  if (
    source.problemStatement ||
    source.description ||
    source.markdown ||
    source.content
  ) {
    return {
      title: source.title || fallbackTitle || "Problem Specification",
      difficulty: (source.difficulty || "Medium") as "Easy" | "Medium" | "Hard",
      description:
        typeof source.problemStatement === "string" && source.problemStatement.trim()
          ? source.problemStatement
          : typeof source.description === "string"
          ? source.description
          : typeof source.markdown === "string"
          ? source.markdown
          : typeof source.content === "string"
          ? source.content
          : "No description provided.",
      inputFormat: source.inputFormat || "Standard Input as described.",
      outputFormat: source.outputFormat || "Standard Output result.",
      examples: fallbackExamples,
      constraints: source.constraints || [
        "1 <= N <= 10^5",
        "Time Limit: 2.0s",
        "Memory Limit: 256MB",
      ],
    }
  }

  return null
}
