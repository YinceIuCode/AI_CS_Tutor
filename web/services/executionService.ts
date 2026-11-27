import { ApiError, apiClient } from "./apiClient"
import { simulateRunCode, simulateSubmitCode } from "@/mocks/mockExecution"

export interface TestCaseResult {
  id: number
  label: string
  passed: boolean
  input: string
  expected: string
  actual: string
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
  errorType?:
    | "Compilation Error"
    | "Runtime Error"
    | "Wrong Answer"
    | "Time Limit Exceeded"
    | "Memory Limit Exceeded"
  errorTitle?: string
  errorMessage?: string
  errorAction?: string
  failedTestLabel?: string
  faultyLine?: FaultyLineInfo
  metrics: ExecutionMetrics
  testCases: TestCaseResult[]
  passedCount: number
  totalCount: number
  stdout?: string
  complexity?: ComplexityAnalysis
}

function isNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 0
  }
  return true
}

function isOfflineMockAllowed(): boolean {
  return process.env.NEXT_PUBLIC_ALLOW_OFFLINE_MOCK === "true"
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

function mapBackendResponse(action: "run" | "submit", data: any): ExecutionResult {
  return {
    action,
    status: data.status || "failed",
    metrics: data.metrics || { runtimeMs: 0, memoryMb: "0 MB" },
    passedCount: data.passedCount ?? 0,
    totalCount: data.totalCount ?? 0,
    testCases: data.testCases || [],
    stdout: data.stdout || "",
    errorType: data.errorType,
    errorTitle: data.errorTitle,
    errorMessage: data.errorMessage,
    errorAction: data.errorAction,
    failedTestLabel: data.failedTestLabel,
    faultyLine: data.faultyLine,
    ...(data.complexity ? { complexity: data.complexity } : {}),
  }
}

export async function runCode(
  taskId: string,
  code: string,
  language: string = "C++",
  taskDetail?: any
): Promise<ExecutionResult> {
  try {
    const data = await apiClient.post<any>("/api/code/run", { taskId, code, language })
    if (data) {
      return mapBackendResponse("run", data)
    }
    return buildErrorResult("run", new ApiError("Empty response from execution server.", 502))
  } catch (err) {
    if (isNetworkError(err) && isOfflineMockAllowed()) {
      return simulateRunCode(taskId, code, language, taskDetail)
    }
    return buildErrorResult("run", err)
  }
}

export async function submitCode(
  taskId: string,
  code: string,
  language: string = "C++",
  taskDetail?: any
): Promise<ExecutionResult> {
  try {
    const data = await apiClient.post<any>("/api/code/submit", { taskId, code, language })
    if (data) {
      return mapBackendResponse("submit", data)
    }
    return buildErrorResult("submit", new ApiError("Empty response from grading server.", 502))
  } catch (err) {
    if (isNetworkError(err) && isOfflineMockAllowed()) {
      return simulateSubmitCode(taskId, code, language, taskDetail)
    }
    return buildErrorResult("submit", err)
  }
}
