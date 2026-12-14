import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import "katex/dist/katex.min.css"
import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { QueryProvider } from "@/components/query-provider"
import { GamificationProvider } from "@/components/gamification/GamificationProvider"
import { cn } from "@/lib/utils"
import { BRAND } from "@/config/brand"

export const metadata: Metadata = {
  title: `${BRAND.name} — ${BRAND.slogan}`,
  description: `${BRAND.description}. ${BRAND.tagline}`,
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon.png", sizes: "64x64", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/icon-192.png",
  },
}

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      className={cn("antialiased scroll-smooth", fontMono.variable, "font-sans", geist.variable)}
    >
      <body suppressHydrationWarning>
        <QueryProvider>
          <ThemeProvider>
            <GamificationProvider>{children}</GamificationProvider>
          </ThemeProvider>
        </QueryProvider>
      </body>
    </html>
  )
}
