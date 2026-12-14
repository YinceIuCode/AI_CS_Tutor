"use client"

import * as React from "react"
import { SystemErrorView } from "@/components/ui/SystemErrorView"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  React.useEffect(() => {
    console.error("[OffByOne GlobalError caught root layout exception]:", error)
  }, [error])

  return (
    <html lang="en">
      <body className="m-0 p-0 font-sans antialiased bg-[#090b11] text-[#F8FAFC]">
        <SystemErrorView
          code="500"
          tag="ERR_500 // CRITICAL_SYSTEM_FAULT"
          title="Application encountered a critical error"
          description="The root application shell encountered an unhandled exception. Reloading may resolve this state."
          technicalDetail={
            error.digest
              ? `Digest: ${error.digest}\nMessage: ${error.message || "Root layout failure"}`
              : error.message
              ? `Error: ${error.message}`
              : undefined
          }
          primaryAction={{
            label: "Reload Application",
            onClick: () => {
              if (typeof window !== "undefined") {
                window.location.reload()
              } else {
                reset()
              }
            },
            iconName: "refresh",
          }}
          showNavigation={false}
        />
      </body>
    </html>
  )
}
