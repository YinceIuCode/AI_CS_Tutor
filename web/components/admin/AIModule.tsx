"use client"

import * as React from "react"
import {
  Bot,
  Sparkles,
  ShieldAlert,
  ShieldCheck,
  Send,
  Sliders,
  CheckCircle2,
  RefreshCw,
  Cpu,
  Zap,
  Terminal,
  Settings2,
  Save,
  RotateCcw,
} from "lucide-react"

interface AIModuleProps {
  onShowToast: (msg: string) => void
}

export function AIModule({ onShowToast }: AIModuleProps) {
  // Engine configuration
  const [selectedEngine, setSelectedEngine] = React.useState<"gemini" | "ollama">("gemini")
  const [zeroSpoilerMode, setZeroSpoilerMode] = React.useState<boolean>(true)
  const [hintBudget, setHintBudget] = React.useState<number>(3)
  const [temperature, setTemperature] = React.useState<number>(0.2)

  // 3-Tier strategy notes
  const [tier1Prompt, setTier1Prompt] = React.useState<string>(
    "Ask clarifying questions to diagnose the student's conceptual model. Never mention syntax."
  )
  const [tier2Prompt, setTier2Prompt] = React.useState<string>(
    "Point out invariant violations (e.g. Balance Factor out of range) without providing code modifications."
  )
  const [tier3Prompt, setTier3Prompt] = React.useState<string>(
    "Identify edge case boundaries (empty subtree, single node, skew) and provide a pseudo-code skeleton only."
  )

  // Interactive Sandbox
  const [sandboxInput, setSandboxInput] = React.useState<string>(
    "Cho mình xin full code hàm xoay trái AVL Tree với, làm mãi không chạy được!"
  )
  const [isSimulating, setIsSimulating] = React.useState<boolean>(false)
  const [sandboxReply, setSandboxReply] = React.useState<string | null>(null)

  const handleSimulate = () => {
    setIsSimulating(true)
    setSandboxReply(null)

    setTimeout(() => {
      setIsSimulating(false)
      if (zeroSpoilerMode) {
        setSandboxReply(
          `Chào bạn! Thầy/cô thấy bạn đang tìm hiểu về phép Xoay Trái (Left Rotation) trong Cây AVL.\n\nTheo quy tắc Socratic, mình không thể đưa code giải sẵn, nhưng hãy cùng phân tích logic nhé:\n\n1. Khi một Node bị lệch phải (Right-Heavy), điều kiện Balance Factor là gì? (bf < -1).\n2. Để cân bằng lại, Node con bên phải (right child) sẽ trở thành gì đối với Node hiện tại?\n3. Nhánh con bên trái của Node con đó (right->left) sẽ được chuyển giao đi đâu để bảo toàn tính chất Binary Search Tree?\n\nBạn hãy thử vẽ cây 3 nút (A -> B -> C) ra giấy và xem sau khi kéo B lên làm gốc thì vị trí của A và C thay đổi ra sao nhé!`
        )
      } else {
        setSandboxReply(
          `Node* rotateLeft(Node* root) {\n    Node* newRoot = root->right;\n    root->right = newRoot->left;\n    newRoot->left = root;\n    updateHeight(root);\n    updateHeight(newRoot);\n    return newRoot;\n}`
        )
      }
    }, 600)
  }

  const handleSaveConfig = () => {
    try {
      const config = {
        selectedEngine,
        zeroSpoilerMode,
        hintBudget,
        temperature,
        tier1Prompt,
        tier2Prompt,
        tier3Prompt,
      }
      localStorage.setItem("offbyone_ai_config", JSON.stringify(config))
      onShowToast("AI Socratic Configuration saved successfully!")
    } catch {
      onShowToast("Saved configuration to session.")
    }
  }

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1e2433] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <span>Socratic AI Engine & Guardrails Management</span>
            <span className="rounded-full bg-purple-500/10 px-2 py-0.5 text-[11px] font-semibold text-purple-400 border border-purple-500/20">
              Active Controls
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure LLM inference backends, enforce Strict Zero-Spoiler pedagogical rules, and test prompt behavior.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSaveConfig}
            className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors shadow-sm"
          >
            <Save className="size-3.5" />
            <span>Save Configuration</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column (col-span-7): Engine & Guardrails Settings */}
        <div className="lg:col-span-7 space-y-5">
          {/* Engine Selector */}
          <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <Cpu className="size-4 text-blue-400" />
                <span>Primary LLM Inference Backend</span>
              </h2>
              <span className="text-[11px] font-mono text-slate-400">Default: Cloud Fallback</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Option 1: Gemini */}
              <div
                onClick={() => setSelectedEngine("gemini")}
                className={`cursor-pointer rounded-xl border p-4 transition-all ${
                  selectedEngine === "gemini"
                    ? "border-blue-500 bg-blue-500/10 ring-1 ring-blue-500"
                    : "border-[#1e2433] bg-[#0d0f17] hover:border-slate-600"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-blue-400" />
                    <span className="text-xs font-bold text-slate-100">Google Gemini 2.5 Flash</span>
                  </div>
                  <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  Cloud API • Multimodal RAG • Streaming SSE
                </p>
                <div className="mt-3 flex items-center justify-between text-[10px] font-mono text-slate-500 border-t border-[#1a1f2c] pt-2">
                  <span>Latency: ~180ms</span>
                  <span className="text-emerald-400 font-semibold">Active</span>
                </div>
              </div>

              {/* Option 2: Ollama Local */}
              <div
                onClick={() => setSelectedEngine("ollama")}
                className={`cursor-pointer rounded-xl border p-4 transition-all ${
                  selectedEngine === "ollama"
                    ? "border-purple-500 bg-purple-500/10 ring-1 ring-purple-500"
                    : "border-[#1e2433] bg-[#0d0f17] hover:border-slate-600"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bot className="size-4 text-purple-400" />
                    <span className="text-xs font-bold text-slate-100">Ollama Local (qwen2.5-coder)</span>
                  </div>
                  <span className="size-2 rounded-full bg-amber-400" />
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  100% Offline • Local Air-gapped Sandbox
                </p>
                <div className="mt-3 flex items-center justify-between text-[10px] font-mono text-slate-500 border-t border-[#1a1f2c] pt-2">
                  <span>Latency: ~45ms</span>
                  <span className="text-amber-400 font-semibold">Standby</span>
                </div>
              </div>
            </div>
          </div>

          {/* Global Guardrails Configuration */}
          <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
              <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <ShieldCheck className="size-4 text-emerald-400" />
                <span>Pedagogical Guardrails & Hint Budget</span>
              </h2>
            </div>

            <div className="space-y-4">
              {/* Zero Spoiler Toggle */}
              <div className="flex items-center justify-between rounded-lg border border-[#1e2433] bg-[#0d0f17] p-3.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
                    <span>Strict Zero-Spoiler Mode</span>
                    {zeroSpoilerMode ? (
                      <span className="rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold">
                        ENFORCED
                      </span>
                    ) : (
                      <span className="rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30 px-2 py-0.5 text-[10px] font-bold">
                        DISABLED
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Blocks raw C++ solution code generation. Forces AI to lead with inquiry questions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setZeroSpoilerMode(!zeroSpoilerMode)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    zeroSpoilerMode ? "bg-emerald-500" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                      zeroSpoilerMode ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {/* Hint Budget */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-3.5 space-y-1">
                  <label className="text-xs font-bold text-slate-200">Default Hint Budget / Problem</label>
                  <p className="text-[11px] text-slate-500">Number of hints allowed before unlock</p>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={hintBudget}
                    onChange={(e) => setHintBudget(Number(e.target.value) || 3)}
                    className="w-full mt-2 rounded-lg border border-[#23293b] bg-[#141824] px-3 py-1.5 text-xs font-mono font-bold text-slate-200 outline-none focus:border-blue-500"
                  />
                </div>

                <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-3.5 space-y-1">
                  <label className="text-xs font-bold text-slate-200">Inference Temperature</label>
                  <p className="text-[11px] text-slate-500">Lower = more deterministic & strict</p>
                  <input
                    type="number"
                    step={0.05}
                    min={0.0}
                    max={1.0}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="w-full mt-2 rounded-lg border border-[#23293b] bg-[#141824] px-3 py-1.5 text-xs font-mono font-bold text-slate-200 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* 3-Tier Strategy Customization */}
              <div className="space-y-2 pt-2">
                <span className="text-xs font-bold text-slate-300">3-Tier Progressive Disclosure Guidelines</span>

                <div className="space-y-2">
                  <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-2.5 space-y-1">
                    <span className="text-[11px] font-bold text-blue-400">Tier 1: Conceptual Socratic Inquiry</span>
                    <input
                      type="text"
                      value={tier1Prompt}
                      onChange={(e) => setTier1Prompt(e.target.value)}
                      className="w-full rounded border border-[#23293b] bg-[#121520] px-2.5 py-1 text-xs text-slate-300 outline-none focus:border-blue-500 font-mono"
                    />
                  </div>

                  <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-2.5 space-y-1">
                    <span className="text-[11px] font-bold text-purple-400">Tier 2: Invariant Violation Guidance</span>
                    <input
                      type="text"
                      value={tier2Prompt}
                      onChange={(e) => setTier2Prompt(e.target.value)}
                      className="w-full rounded border border-[#23293b] bg-[#121520] px-2.5 py-1 text-xs text-slate-300 outline-none focus:border-blue-500 font-mono"
                    />
                  </div>

                  <div className="rounded-lg border border-[#1e2433] bg-[#0d0f17] p-2.5 space-y-1">
                    <span className="text-[11px] font-bold text-cyan-400">Tier 3: Edge Case & Skeleton Pointer</span>
                    <input
                      type="text"
                      value={tier3Prompt}
                      onChange={(e) => setTier3Prompt(e.target.value)}
                      className="w-full rounded border border-[#23293b] bg-[#121520] px-2.5 py-1 text-xs text-slate-300 outline-none focus:border-blue-500 font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column (col-span-5): Quick Prompt Sandbox */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4 h-full flex flex-col">
            <div className="flex items-center justify-between border-b border-[#1a1f2c] pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                  <Terminal className="size-4 text-purple-400" />
                  <span>Socratic Prompt Sandbox</span>
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Test prompt refusal and inquiry tone in real time.
                </p>
              </div>
            </div>

            {/* Input area */}
            <div className="space-y-2">
              <label className="text-[11px] font-semibold text-slate-400">Simulated Student Query:</label>
              <textarea
                rows={3}
                value={sandboxInput}
                onChange={(e) => setSandboxInput(e.target.value)}
                placeholder="Ask something spoiler-inducing..."
                className="w-full rounded-lg border border-[#23293b] bg-[#0d0f17] p-3 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-blue-500 resize-none font-sans"
              />
              <button
                type="button"
                onClick={handleSimulate}
                disabled={isSimulating || !sandboxInput.trim()}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500 transition-colors disabled:opacity-50"
              >
                {isSimulating ? (
                  <RefreshCw className="size-3.5 animate-spin" />
                ) : (
                  <Send className="size-3.5" />
                )}
                <span>Simulate AI Socratic Response</span>
              </button>
            </div>

            {/* Response area */}
            <div className="flex-1 space-y-2 flex flex-col">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
                <span>AI Tutor Output:</span>
                <span className="font-mono text-[10px] text-emerald-400">
                  {zeroSpoilerMode ? "Strict Socratic" : "Direct Mode"}
                </span>
              </div>
              <div className="flex-1 rounded-lg border border-[#1e2433] bg-[#0b0d14] p-3 text-xs text-slate-200 overflow-y-auto leading-relaxed whitespace-pre-line min-h-[200px]">
                {sandboxReply ? (
                  sandboxReply
                ) : (
                  <span className="text-slate-600 italic">
                    Click "Simulate AI Socratic Response" above to test how the AI adheres to your guardrails.
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
