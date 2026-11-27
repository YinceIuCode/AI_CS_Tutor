"use client"

import * as React from "react"
import {
  MessageSquare,
  ThumbsUp,
  ThumbsDown,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Filter,
  Search,
  ArrowRight,
  ExternalLink,
  ShieldAlert,
} from "lucide-react"

interface FeedbackModuleProps {
  onJumpToNode: (nodeId: string) => void
  onShowToast: (msg: string) => void
}

interface Ticket {
  id: string
  studentEmail: string
  nodeId: string
  nodeLabel: string
  category: "Content Bug" | "AI Spoiler Risk" | "Test Case Issue" | "Explanation Clarity"
  comment: string
  aiRating: "up" | "down"
  status: "Open" | "In Review" | "Resolved"
  createdAt: string
}

const INITIAL_TICKETS: Ticket[] = [
  {
    id: "FB-104",
    studentEmail: "student@offbyone.demo",
    nodeId: "avl-tree",
    nodeLabel: "08 - AVL Tree",
    category: "AI Spoiler Risk",
    comment: "AI hint tier 3 suýt nữa đưa cả hàm rotateRight, nên che bớt con trỏ root->left lại.",
    aiRating: "down",
    status: "Open",
    createdAt: "10 mins ago",
  },
  {
    id: "FB-103",
    studentEmail: "quoc.nguyen@student.hcmus.edu.vn",
    nodeId: "avl-tree",
    nodeLabel: "08 - AVL Tree",
    category: "Test Case Issue",
    comment: "Test case 3 bị Time Limit Exceeded khi nộp cây có 10,000 phần tử, đề nghị tăng timeout lên 1500ms.",
    aiRating: "down",
    status: "In Review",
    createdAt: "2 hours ago",
  },
  {
    id: "FB-102",
    studentEmail: "lan.tran@student.hcmus.edu.vn",
    nodeId: "time-complexity",
    nodeLabel: "02 - Complexity Analysis",
    category: "Explanation Clarity",
    comment: "Giải thích câu hỏi Quiz 2 về Big-O của vòng lặp lồng nhau rất dễ hiểu và trực quan!",
    aiRating: "up",
    status: "Resolved",
    createdAt: "1 day ago",
  },
  {
    id: "FB-101",
    studentEmail: "hoang.pham@student.hcmus.edu.vn",
    nodeId: "binary-search",
    nodeLabel: "04 - Binary Search",
    category: "Content Bug",
    comment: "Hình vẽ minh họa mảng nhị phân bị lệch index 1 đơn vị ở slide 4.",
    aiRating: "up",
    status: "Resolved",
    createdAt: "2 days ago",
  },
]

export function FeedbackModule({ onJumpToNode, onShowToast }: FeedbackModuleProps) {
  const [tickets, setTickets] = React.useState<Ticket[]>(INITIAL_TICKETS)
  const [filterStatus, setFilterStatus] = React.useState<string>("all")
  const [filterCategory, setFilterCategory] = React.useState<string>("all")
  const [searchTerm, setSearchTerm] = React.useState<string>("")

  const filteredTickets = React.useMemo(() => {
    return tickets.filter((t) => {
      const matchStatus = filterStatus === "all" || t.status === filterStatus
      const matchCategory = filterCategory === "all" || t.category === filterCategory
      const matchSearch =
        !searchTerm ||
        t.comment.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.studentEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.nodeLabel.toLowerCase().includes(searchTerm.toLowerCase())
      return matchStatus && matchCategory && matchSearch
    })
  }, [tickets, filterStatus, filterCategory, searchTerm])

  const handleToggleStatus = (ticketId: string) => {
    setTickets((prev) =>
      prev.map((t) => {
        if (t.id === ticketId) {
          const nextStatus = t.status === "Resolved" ? "Open" : "Resolved"
          onShowToast(`Ticket ${ticketId} status changed to ${nextStatus}`)
          return { ...t, status: nextStatus }
        }
        return t
      })
    )
  }

  const openTicketsCount = tickets.filter((t) => t.status !== "Resolved").length

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1e2433] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100 flex items-center gap-2">
            <span>Student Feedback & Bug Reports</span>
            {openTicketsCount > 0 ? (
              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-400 border border-amber-500/20">
                {openTicketsCount} Pending Action
              </span>
            ) : (
              <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400 border border-emerald-500/20">
                All Resolved
              </span>
            )}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Review reported task anomalies, test case issues, and student satisfaction ratings on Socratic AI hints.
          </p>
        </div>
      </div>

      {/* Top Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-400">Total Submitted Reports</div>
          <div className="mt-2 text-2xl font-bold text-slate-100 font-mono">28</div>
          <p className="text-[11px] text-slate-500 mt-1">From 4 cohorts</p>
        </div>

        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-400">Active Open Issues</div>
          <div className="mt-2 text-2xl font-bold text-amber-400 font-mono">{openTicketsCount}</div>
          <p className="text-[11px] text-slate-500 mt-1">Requires curriculum team review</p>
        </div>

        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-400">AI Spoiler Alerts</div>
          <div className="mt-2 text-2xl font-bold text-purple-400 font-mono">1</div>
          <p className="text-[11px] text-slate-500 mt-1">Flagged for guardrail tuning</p>
        </div>

        <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-400">AI Hint Helpful Rating</div>
          <div className="mt-2 text-2xl font-bold text-emerald-400 font-mono">94.2%</div>
          <p className="text-[11px] text-slate-500 mt-1">Based on student thumbs up/down</p>
        </div>
      </div>

      {/* Table & Filters */}
      <div className="rounded-xl border border-[#1e2433] bg-[#121520] p-5 shadow-sm space-y-4">
        {/* Filter bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1a1f2c] pb-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-blue-400" />
            <span className="text-xs font-bold text-slate-200">Feedback Tickets Stream</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status Filter */}
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-lg border border-[#23293b] bg-[#0d0f17] px-2.5 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-blue-500"
            >
              <option value="all">All Statuses</option>
              <option value="Open">Open</option>
              <option value="In Review">In Review</option>
              <option value="Resolved">Resolved</option>
            </select>

            {/* Category Filter */}
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="rounded-lg border border-[#23293b] bg-[#0d0f17] px-2.5 py-1.5 text-xs font-semibold text-slate-200 outline-none focus:border-blue-500"
            >
              <option value="all">All Categories</option>
              <option value="Content Bug">Content Bug</option>
              <option value="AI Spoiler Risk">AI Spoiler Risk</option>
              <option value="Test Case Issue">Test Case Issue</option>
              <option value="Explanation Clarity">Explanation Clarity</option>
            </select>

            {/* Search */}
            <div className="relative">
              <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search ticket..."
                className="w-48 rounded-lg border border-[#23293b] bg-[#0d0f17] pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Tickets Table */}
        <div className="overflow-x-auto rounded-lg border border-[#1e2433]">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-[#0d0f17] text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-b border-[#1e2433]">
              <tr>
                <th className="py-2.5 px-3">Ticket ID</th>
                <th className="py-2.5 px-3">Learner</th>
                <th className="py-2.5 px-3">Target Node</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Description</th>
                <th className="py-2.5 px-3 text-center">AI Rating</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a1f2c]">
              {filteredTickets.map((t) => (
                <tr key={t.id} className="hover:bg-[#161a27] transition-colors">
                  <td className="py-2.5 px-3 font-mono font-bold text-slate-400">{t.id}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300">{t.studentEmail}</td>
                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => onJumpToNode(t.nodeId)}
                      className="text-blue-400 hover:underline font-semibold flex items-center gap-1"
                      title="Open in Curriculum Visual Builder"
                    >
                      <span>{t.nodeLabel}</span>
                      <ExternalLink className="size-3" />
                    </button>
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                        t.category === "AI Spoiler Risk"
                          ? "bg-purple-500/10 text-purple-400 border-purple-500/30"
                          : t.category === "Test Case Issue"
                          ? "bg-amber-500/10 text-amber-400 border-amber-500/30"
                          : t.category === "Content Bug"
                          ? "bg-rose-500/10 text-rose-400 border-rose-500/30"
                          : "bg-cyan-500/10 text-cyan-400 border-cyan-500/30"
                      }`}
                    >
                      {t.category}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-300 max-w-xs truncate" title={t.comment}>
                    {t.comment}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    {t.aiRating === "up" ? (
                      <ThumbsUp className="size-3.5 text-emerald-400 inline-block" />
                    ) : (
                      <ThumbsDown className="size-3.5 text-rose-400 inline-block" />
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                        t.status === "Resolved"
                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                          : t.status === "In Review"
                          ? "bg-blue-500/10 text-blue-400 border-blue-500/30"
                          : "bg-amber-500/10 text-amber-400 border-amber-500/30"
                      }`}
                    >
                      {t.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(t.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors border ${
                        t.status === "Resolved"
                          ? "border-[#293247] text-slate-400 hover:text-white"
                          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                      }`}
                    >
                      {t.status === "Resolved" ? "Reopen" : "Mark Resolved"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
