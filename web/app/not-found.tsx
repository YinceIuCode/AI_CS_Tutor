"use client"

import { SystemErrorView } from "@/components/ui/SystemErrorView"

export default function NotFound() {
  return (
    <SystemErrorView
      code="404"
      tag="ERR_404 // INDEX_OUT_OF_BOUNDS"
      title="Page not found"
      description="The route or roadmap node you requested doesn't exist or has been moved."
      primaryAction={{
        label: "Back to Roadmap",
        href: "/roadmap",
        iconName: "compass",
      }}
      secondaryAction={{
        label: "Go Home",
        href: "/",
        iconName: "home",
      }}
    />
  )
}
