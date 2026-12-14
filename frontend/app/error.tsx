"use client"

import * as React from "react"
import { SystemErrorView } from "@/components/ui/SystemErrorView"

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  React.useEffect(() => {
    // Log unexpected runtime exception to console/telemetry
    console.error("[OffByOne ErrorBoundary caught exception]:", error)
  }, [error])

  return (
    <SystemErrorView
      code="500"
      tag="ERR_500 // RUNTIME_EXCEPTION"
      title="Something went wrong"
      description="An unexpected error interrupted this workspace. Your saved progress is safe."
      technicalDetail={
        error.digest
          ? `Digest: ${error.digest}\nMessage: ${error.message || "Unknown runtime exception"}`
          : error.message
          ? `Error: ${error.message}`
          : undefined
      }
      primaryAction={{
        label: "Try Again",
        onClick: () => reset(),
        iconName: "refresh",
      }}
      secondaryAction={{
        label: "Return to Home",
        href: "/",
        iconName: "home",
      }}
    />
  )
}
