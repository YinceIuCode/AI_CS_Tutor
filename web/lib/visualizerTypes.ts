export interface HeapFieldValue {
  value: string
  type?: string
  refId?: string | null
  changed?: boolean
}

export interface HeapObject {
  id: string
  type: string
  label?: string
  fields: Record<string, HeapFieldValue>
  changed?: boolean
}

export interface StackFrame {
  id: string
  name: string
  line: number
  isActive: boolean
  locals: Record<string, HeapFieldValue>
}

export interface TraceStep {
  stepIndex: number
  line: number
  event: "line" | "call" | "return" | "exception"
  funcName: string
  stack: StackFrame[]
  globals: Record<string, HeapFieldValue>
  heap: HeapObject[]
  stdout: string
  stderr: string
}

export interface ExecutionTrace {
  steps: TraceStep[]
  totalSteps: number
  durationMs?: number
}
