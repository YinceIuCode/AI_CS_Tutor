import { apiClient } from "./apiClient"
import type { ExecutionTrace } from "@/lib/visualizerTypes"
import {
  dispatchGamificationRewards,
  type AchievementItem,
  type NextLevelNode,
} from "./gamificationService"

export interface VisualizerRuntimeError {
  message: string
  line: number
}

export interface VisualizerTraceResponse {
  ok: boolean
  trace?: ExecutionTrace
  runtime_error?: VisualizerRuntimeError | null
  error_type?: "compile" | "runtime" | "environment"
  message?: string
  line?: number
  newlyUnlocked?: AchievementItem[]
  xpEarned?: number
  nodeCompleted?: boolean
  nextNodes?: NextLevelNode[]
}

export async function fetchVisualizerTrace(payload: {
  code: string
  language: "cpp" | "python"
  stdin?: string
}): Promise<VisualizerTraceResponse> {
  try {
    const res = await apiClient.post<VisualizerTraceResponse>(
      "/api/visualizer/trace",
      {
        code: payload.code,
        language: payload.language,
        stdin: payload.stdin || "",
      },
      { unwrapEnvelope: false }
    )
    if (res && typeof res.ok === "boolean") {
      if (res.ok) {
        dispatchGamificationRewards({
          newlyUnlocked: res.newlyUnlocked,
          xpEarned: res.xpEarned,
          nodeCompleted: res.nodeCompleted,
          nextNodes: res.nextNodes,
        })
      }
      return res
    }
    return {
      ok: false,
      error_type: "environment",
      message: "Invalid response from visualizer API.",
      line: 1,
    }
  } catch (err: any) {
    return {
      ok: false,
      error_type: "environment",
      message: err?.message || "Cannot connect to visualizer backend.",
      line: 1,
    }
  }
}
