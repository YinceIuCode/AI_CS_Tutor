"use client"

import * as React from "react"
import {
  Award,
  BookOpen,
  Bot,
  Brain,
  Bug,
  CheckCircle2,
  Crosshair,
  Crown,
  Flame,
  Layers,
  Map,
  ScanEye,
  Sparkles,
  Star,
  TrendingUp,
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
    case "map":
      return <Map className={className} />
    case "check-circle":
      return <CheckCircle2 className={className} />
    case "book-open":
      return <BookOpen className={className} />
    case "brain":
      return <Brain className={className} />
    case "bug":
      return <Bug className={className} />
    case "crown":
      return <Crown className={className} />
    case "trending-up":
      return <TrendingUp className={className} />
    case "star":
      return <Star className={className} />
    case "award":
      return <Award className={className} />
    case "layers":
      return <Layers className={className} />
    case "trophy":
    default:
      return <Trophy className={className} />
  }
}
