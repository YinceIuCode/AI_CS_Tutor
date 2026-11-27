const STORAGE_KEYS = {
  AUTH_SESSION: "algopath_auth_session",
  ACCESS_TOKEN: "algopath_access_token",
  RATE_LIMIT: "algopath_auth_rate_limit",
} as const

function isBrowser(): boolean {
  return typeof window !== "undefined"
}

export const storage = {
  session: {
    get<T = any>(key: string, defaultValue: T | null = null): T | null {
      if (!isBrowser()) return defaultValue
      try {
        const item = window.sessionStorage.getItem(key)
        return item ? (JSON.parse(item) as T) : defaultValue
      } catch {
        return defaultValue
      }
    },
    set(key: string, value: any): void {
      if (!isBrowser()) return
      try {
        window.sessionStorage.setItem(key, JSON.stringify(value))
      } catch (err) {
        console.error("Storage set error:", err)
      }
    },
    remove(key: string): void {
      if (!isBrowser()) return
      try {
        window.sessionStorage.removeItem(key)
      } catch {}
    },
    clear(): void {
      if (!isBrowser()) return
      try {
        window.sessionStorage.clear()
      } catch {}
    },
  },

  local: {
    get<T = any>(key: string, defaultValue: T | null = null): T | null {
      if (!isBrowser()) return defaultValue
      try {
        const item = window.localStorage.getItem(key)
        return item ? (JSON.parse(item) as T) : defaultValue
      } catch {
        return defaultValue
      }
    },
    set(key: string, value: any): void {
      if (!isBrowser()) return
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch (err) {
        console.error("LocalStorage set error:", err)
      }
    },
    remove(key: string): void {
      if (!isBrowser()) return
      try {
        window.localStorage.removeItem(key)
      } catch {}
    },
  },

  auth: {
    getUser<T = any>(): T | null {
      return storage.session.get<T>(STORAGE_KEYS.AUTH_SESSION)
    },
    setUser(user: any): void {
      storage.session.set(STORAGE_KEYS.AUTH_SESSION, user)
      if (isBrowser()) {
        try {
          document.cookie = `algopath_auth_session=${encodeURIComponent(JSON.stringify(user))}; path=/; SameSite=Lax`
        } catch {}
      }
    },
    clearUser(): void {
      storage.session.remove(STORAGE_KEYS.AUTH_SESSION)
      if (isBrowser()) {
        try {
          document.cookie = `algopath_auth_session=; path=/; max-age=0; SameSite=Lax`
        } catch {}
      }
    },
    getAccessToken(): string | null {
      return storage.session.get<string>(STORAGE_KEYS.ACCESS_TOKEN)
    },
    setAccessToken(token: string): void {
      storage.session.set(STORAGE_KEYS.ACCESS_TOKEN, token)
    },
    clearAccessToken(): void {
      storage.session.remove(STORAGE_KEYS.ACCESS_TOKEN)
    },
    getRateLimit(email: string) {
      const map = storage.session.get<Record<string, { count: number; lockedUntil: number }>>(
        STORAGE_KEYS.RATE_LIMIT,
        {}
      )
      return map?.[email] || { count: 0, lockedUntil: 0 }
    },
    setRateLimit(email: string, data: { count: number; lockedUntil: number }) {
      const map = storage.session.get<Record<string, any>>(STORAGE_KEYS.RATE_LIMIT, {}) || {}
      map[email] = data
      storage.session.set(STORAGE_KEYS.RATE_LIMIT, map)
    },
    clearRateLimit(email: string) {
      const map = storage.session.get<Record<string, any>>(STORAGE_KEYS.RATE_LIMIT, {}) || {}
      delete map[email]
      storage.session.set(STORAGE_KEYS.RATE_LIMIT, map)
    },
  },
}
