import type { NextConfig } from "next"

const apiOrigin = (() => {
  const raw = (process.env.NEXT_PUBLIC_API_URL || "").trim()
  if (!raw) return ""
  try {
    return new URL(raw).origin
  } catch {
    return ""
  }
})()

const isProd = process.env.NODE_ENV === "production"

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  devIndicators: false,
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  experimental: {
    // @ts-ignore
    agentUpgrade: "security",
  },
  async headers() {
    const cspDirectives = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
      "worker-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' blob: data: https:",
      `connect-src 'self' http://localhost:8000 http://127.0.0.1:8000 ${apiOrigin} https://kcpgwxsibuqgkudgbjgd.supabase.co wss://kcpgwxsibuqgkudgbjgd.supabase.co https://*.supabase.co`.replace(/\s+/g, " "),
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ]

    const securityHeaders = [
      {
        key: "X-Frame-Options",
        value: "DENY",
      },
      {
        key: "X-Content-Type-Options",
        value: "nosniff",
      },
      {
        key: "Referrer-Policy",
        value: "strict-origin-when-cross-origin",
      },
      ...(isProd
        ? [
            {
              key: "Strict-Transport-Security",
              value: "max-age=63072000; includeSubDomains; preload",
            },
          ]
        : []),
      {
        key: "Content-Security-Policy",
        value: cspDirectives.join("; "),
      },
    ]

    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ]
  },
  async redirects() {
    return [
      {
        source: "/login",
        destination: "/?auth=login",
        permanent: false,
      },
      {
        source: "/auth",
        destination: "/?auth=login",
        permanent: false,
      },
    ]
  },
}

export default nextConfig
