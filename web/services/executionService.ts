import { ApiError, apiClient } from "./apiClient"
import {
  dispatchGamificationRewards,
  type AchievementItem,
  type CompletedNodeInfo,
  type NextLevelNode,
  type NodeEvaluation,
} from "./gamificationService"

export type JudgeVerdict =
  | "AC"
  | "WA"
  | "TLE"
  | "MLE"
  | "CE"
  | "RE"
  | "CONSTRAINT_VIOLATION"

export interface TestCaseResult {
  id: number
  index?: number
  label: string
  isSample?: boolean
  passed: boolean
  status?: string
  input: string
  expected: string
  actual: string
  hidden?: boolean
  error?: string
}

export interface ExecutionMetrics {
  runtimeMs: number
  memoryMb: string
}

export interface ComplexityAnalysis {
  timeComplexity: string
  spaceComplexity: string
  optimal: boolean
  optimalNote: string
}

export interface FaultyLineInfo {
  line: number
  codeToken: string
  shortReason: string
}

export interface ExecutionResult {
  action: "run" | "submit"
  status: "success" | "failed"
  verdict?: JudgeVerdict
  errorType?:
    | "Compilation Error"
    | "Runtime Error"
    | "Wrong Answer"
    | "Time Limit Exceeded"
    | "Memory Limit Exceeded"
    | "Constraint Violation"
  errorTitle?: string
  errorMessage?: string
  errorAction?: string
  failedTestLabel?: string
  faultyLine?: FaultyLineInfo
  metrics: ExecutionMetrics
  testCases: TestCaseResult[]
  firstFailedTest?: TestCaseResult | null
  passedCount: number
  totalCount: number
  stdout?: string
  stderr?: string
  complexity?: ComplexityAnalysis
  submissionId?: string | null
  recorded?: boolean
  newlyUnlocked?: AchievementItem[]
  xpEarned?: number
  tokensEarned?: number
  hintTokens?: number
  levelUp?: boolean
  newLevel?: number
  nodeCompleted?: boolean
  newlyCompleted?: boolean
  completedNode?: CompletedNodeInfo | null
  nextNodes?: NextLevelNode[]
  nodeEvaluation?: NodeEvaluation | null
  courseCompleted?: boolean
  capstoneJustUnlocked?: boolean
  nextTargetKind?: "course_completed" | "capstone" | "child" | "other_branch" | null
  capstoneProgress?: { completedLeaves: number; totalLeaves: number } | null
}

function buildErrorResult(action: "run" | "submit", err: unknown): ExecutionResult {
  const status = err instanceof ApiError ? err.status : 0
  const message =
    err instanceof Error ? err.message : "Backend execution service failed."

  return {
    action,
    status: "failed",
    errorType: "Runtime Error",
    errorTitle: status > 0 ? `Execution request failed (HTTP ${status}).` : "Execution service unreachable.",
    errorMessage: message,
    errorAction:
      status >= 400
        ? "Review the error details and try again."
        : "Check your connection to the execution server.",
    metrics: { runtimeMs: 0, memoryMb: "0 MB" },
    testCases: [],
    passedCount: 0,
    totalCount: 0,
    stdout: message,
  }
}

function normalizeVerdict(data: any): JudgeVerdict | undefined {
  const raw = typeof data?.verdict === "string" ? data.verdict.trim().toUpperCase() : ""
  if (
    raw === "AC" ||
    raw === "WA" ||
    raw === "TLE" ||
    raw === "MLE" ||
    raw === "CE" ||
    raw === "RE" ||
    raw === "CONSTRAINT_VIOLATION"
  ) {
    return raw
  }
  if (data?.status === "success") return "AC"
  const errorType = String(data?.errorType || "")
  if (errorType === "Constraint Violation") return "CONSTRAINT_VIOLATION"
  if (errorType === "Compilation Error") return "CE"
  if (errorType === "Wrong Answer") return "WA"
  if (errorType === "Time Limit Exceeded") return "TLE"
  if (errorType === "Memory Limit Exceeded") return "MLE"
  if (errorType === "Runtime Error") return "RE"
  return undefined
}

function normalizeTestCase(tc: any, idx: number): TestCaseResult {
  const hidden = Boolean(tc?.hidden)
  const resolvedId =
    typeof tc?.index === "number"
      ? tc.index
      : typeof tc?.id === "number"
      ? tc.id
      : idx + 1
  const isSample =
    typeof tc?.is_sample === "boolean"
      ? tc.is_sample
      : typeof tc?.isSample === "boolean"
      ? tc.isSample
      : !hidden
  return {
    id: resolvedId,
    index: resolvedId,
    label: String(tc?.label || (hidden ? `Hidden Test #${resolvedId}` : `Test Case #${resolvedId}`)),
    isSample,
    passed: Boolean(tc?.passed),
    ...(tc?.status ? { status: String(tc.status) } : {}),
    input: hidden ? "" : String(tc?.input ?? ""),
    expected: hidden ? "" : String(tc?.expected ?? tc?.expected_output ?? tc?.expectedOutput ?? ""),
    actual: hidden ? "" : String(tc?.actual ?? tc?.actual_output ?? tc?.actualOutput ?? ""),
    ...(hidden ? { hidden: true } : {}),
    ...(tc?.error ? { error: String(tc.error) } : {}),
  }
}

function mapBackendResponse(action: "run" | "submit", data: any): ExecutionResult {
  const verdict = normalizeVerdict(data)
  const status: "success" | "failed" =
    verdict === "AC" || data?.status === "success" ? "success" : "failed"
  const rawCases = Array.isArray(data?.test_results)
    ? data.test_results
    : Array.isArray(data?.testCases)
    ? data.testCases
    : []
  const testCases = rawCases.map(normalizeTestCase)
  const rawFirstFailed = data?.first_failed_test ?? data?.firstFailedTest
  const firstFailedTest: TestCaseResult | null = rawFirstFailed
    ? normalizeTestCase(
        rawFirstFailed,
        Math.max(0, Number(rawFirstFailed?.index || rawFirstFailed?.id || 1) - 1)
      )
    : testCases.find((tc: TestCaseResult) => !tc.passed) || null
  const stderr =
    typeof data?.stderr === "string" && data.stderr.trim()
      ? data.stderr
      : verdict === "CE" || verdict === "RE" || data?.errorType === "Compilation Error"
      ? String(data?.errorMessage || "")
      : ""

  return {
    action,
    status,
    ...(verdict ? { verdict } : {}),
    metrics: data?.metrics || { runtimeMs: 0, memoryMb: "0 MB" },
    passedCount: data?.passedCount ?? testCases.filter((tc: TestCaseResult) => tc.passed).length,
    totalCount: data?.totalCount ?? testCases.length,
    testCases,
    firstFailedTest,
    stdout: String(data?.stdout || ""),
    ...(stderr ? { stderr } : {}),
    errorType: data?.errorType,
    errorTitle: data?.errorTitle,
    errorMessage: data?.errorMessage,
    errorAction: data?.errorAction,
    failedTestLabel: data?.failedTestLabel || firstFailedTest?.label,
    faultyLine: data?.faultyLine,
    ...(data?.complexity ? { complexity: data.complexity } : {}),
    ...(data?.submissionId !== undefined ? { submissionId: data.submissionId } : {}),
    ...(typeof data?.recorded === "boolean" ? { recorded: data.recorded } : {}),
    ...(Array.isArray(data?.newlyUnlocked) ? { newlyUnlocked: data.newlyUnlocked } : {}),
    ...(typeof data?.xpEarned === "number" ? { xpEarned: data.xpEarned } : {}),
    ...(typeof (data?.tokensEarned ?? data?.tokens_earned) === "number"
      ? { tokensEarned: Number(data?.tokensEarned ?? data?.tokens_earned) }
      : {}),
    ...(typeof (data?.hintTokens ?? data?.hint_tokens) === "number"
      ? { hintTokens: Number(data?.hintTokens ?? data?.hint_tokens) }
      : {}),
    ...(typeof data?.levelUp === "boolean" ? { levelUp: data.levelUp } : {}),
    ...(typeof data?.newLevel === "number" ? { newLevel: data.newLevel } : {}),
    ...(typeof data?.nodeCompleted === "boolean" ? { nodeCompleted: data.nodeCompleted } : {}),
    ...(typeof (data?.newlyCompleted ?? data?.newly_completed) === "boolean"
      ? { newlyCompleted: Boolean(data?.newlyCompleted ?? data?.newly_completed) }
      : {}),
    ...(data?.completedNode ? { completedNode: data.completedNode } : {}),
    ...(Array.isArray(data?.nextNodes) ? { nextNodes: data.nextNodes } : {}),
    ...(data?.nodeEvaluation ? { nodeEvaluation: data.nodeEvaluation } : {}),
    ...(typeof data?.courseCompleted === "boolean" ? { courseCompleted: data.courseCompleted } : {}),
    ...(typeof data?.capstoneJustUnlocked === "boolean"
      ? { capstoneJustUnlocked: data.capstoneJustUnlocked }
      : {}),
    ...(data?.nextTargetKind !== undefined ? { nextTargetKind: data.nextTargetKind } : {}),
    ...(data?.capstoneProgress ? { capstoneProgress: data.capstoneProgress } : {}),
  }
}

export async function runCode(
  taskId: string,
  code: string,
  language: string = "C++",
  taskDetail?: any
): Promise<ExecutionResult> {
  try {
    const data = await apiClient.post<any>("/exercise/runs", { taskId, code, language })
    if (data) {
      return mapBackendResponse("run", data)
    }
    return buildErrorResult("run", new ApiError("Empty response from execution server.", 502))
  } catch (err) {
    return buildErrorResult("run", err)
  }
}

export async function submitCode(
  taskId: string,
  code: string,
  language: string = "C++",
  taskDetail?: any,
  nodeMetrics?: Record<string, any> | null
): Promise<ExecutionResult> {
  try {
    const data = await apiClient.post<any>("/exercise/submissions", {
      taskId,
      code,
      language,
      ...(nodeMetrics ? { nodeMetrics } : {}),
    })
    if (data) {
      const mapped = mapBackendResponse("submit", data) as any
      dispatchGamificationRewards({
        newlyUnlocked: mapped.newlyUnlocked,
        xpEarned: mapped.xpEarned,
        tokensEarned: mapped.tokensEarned,
        hintTokens: mapped.hintTokens,
        levelUp: mapped.levelUp,
        newLevel: mapped.newLevel,
        nodeCompleted: mapped.nodeCompleted,
        newlyCompleted: mapped.newlyCompleted,
        completedNode: mapped.completedNode,
        nextNodes: mapped.nextNodes,
        nodeEvaluation: mapped.nodeEvaluation,
        courseCompleted: mapped.courseCompleted,
        capstoneJustUnlocked: mapped.capstoneJustUnlocked,
        nextTargetKind: mapped.nextTargetKind,
        capstoneProgress: mapped.capstoneProgress,
      })
      return mapped
    }
    return buildErrorResult("submit", new ApiError("Empty response from grading server.", 502))
  } catch (err) {
    return buildErrorResult("submit", err)
  }
}
