import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://kcpgwxsibuqgkudgbjgd.supabase.co"
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_DCMS9ckBfOOVZSMzwIpO1g_FrSOLZP1"

  let user: any = null
  let userRole: string | null = null

  // 1. Kiểm tra session từ Supabase SSR client
  try {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    })

    const { data } = await supabase.auth.getUser()
    if (data?.user) {
      user = data.user
      userRole = data.user.user_metadata?.role || null
    }
  } catch {
    // Supabase auth check failed or unavailable
  }

  // 2. Fallback: Kiểm tra session cookie lưu trữ từ frontend/demo (algopath_auth_session)
  if (!user) {
    const sessionCookie = request.cookies.get("algopath_auth_session")?.value
    if (sessionCookie) {
      try {
        const parsed = JSON.parse(decodeURIComponent(sessionCookie))
        const emailLower = String(parsed?.email || "").toLowerCase()
        const isLegacyGuest =
          parsed?.is_guest === true ||
          parsed?.accountType === "guest" ||
          parsed?.account_type === "guest" ||
          emailLower.startsWith("guest_") ||
          emailLower === "guest@offbyone.demo" ||
          emailLower.endsWith("@offbyone.local")
        if (parsed && parsed.email && !isLegacyGuest) {
          user = parsed
          userRole = parsed.role || "student"
        }
      } catch {
        // malformed cookie
      }
    }
  }

  const { pathname } = request.nextUrl

  // 3. Bảo vệ route /admin/:path* ở tầng Server
  if (pathname.startsWith("/admin")) {
    // Nếu chưa đăng nhập: redirect 307 về /?auth=login để mở AuthModal
    if (!user) {
      const loginUrl = new URL("/?auth=login", request.url)
      return NextResponse.redirect(loginUrl, { status: 307 })
    }

    // Nếu đã đăng nhập nhưng không phải admin hoặc tutor: chuyển hướng về /roadmap
    if (userRole && userRole !== "admin" && userRole !== "tutor") {
      const roadmapUrl = new URL("/roadmap", request.url)
      return NextResponse.redirect(roadmapUrl, { status: 307 })
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Matcher chỉ áp dụng cho các route /admin
     * Tự động loại trừ toàn bộ static files (_next/static, _next/image, favicon.ico)
     */
    "/admin/:path*",
  ],
}
