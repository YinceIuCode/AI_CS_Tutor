"use client"

import * as React from "react"
import {
  Bot,
  Crosshair,
  Flame,
  ScanEye,
  Sparkles,
  Trophy,
} from "lucide-react"

export function AchievementIcon({
  icon,
  className = "size-4",
}: {
  icon?: string
  className?: string
}) {
  switch (icon) {
    case "flame":
      return <Flame className={className} />
    case "crosshair":
      return <Crosshair className={className} />
    case "sparkles":
      return <Sparkles className={className} />
    case "scan-eye":
      return <ScanEye className={className} />
    case "bot":
      return <Bot className={className} />
    case "trophy":
    default:
      return <Trophy className={className} />
  }
}
