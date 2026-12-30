export const IS_DESKTOP_EXPORT = process.env.NEXT_PUBLIC_DESKTOP_EXPORT === '1'

const DESKTOP_BACKEND_BASE = (
  process.env.NEXT_PUBLIC_PYTHON_BACKEND_URL || 'http://127.0.0.1:8000'
).replace(/\/+$/, '')

/**
 * Resolves a frontend API path to either the Next.js proxy route (web/dev)
 * or directly to the bundled local Python backend (static Tauri DMG export).
 */
export function apiUrl(path: string, action?: 'tidy'): string {
  if (!IS_DESKTOP_EXPORT) {
    return path
  }

  const [pathname, search] = path.split('?')
  const qs = search ? `?${search}` : ''

  switch (pathname) {
    case '/api/backend-status':
      return `${DESKTOP_BACKEND_BASE}/v1/health`
    case '/api/chat':
      return `${DESKTOP_BACKEND_BASE}/v1/chat/stream`
    case '/api/title':
      return `${DESKTOP_BACKEND_BASE}/v1/chat/title`
    case '/api/chats':
      return `${DESKTOP_BACKEND_BASE}/v1/chats${qs}`
    case '/api/chats/search':
      return `${DESKTOP_BACKEND_BASE}/v1/chats/search${qs}`
    case '/api/memory':
      return action === 'tidy'
        ? `${DESKTOP_BACKEND_BASE}/v1/memory/tidy`
        : `${DESKTOP_BACKEND_BASE}/v1/memory${qs}`
    case '/api/rag':
      return `${DESKTOP_BACKEND_BASE}/v1/rag${qs}`
    case '/api/models/verify':
      return `${DESKTOP_BACKEND_BASE}/v1/models/verify`
    case '/api/models/probe':
      return `${DESKTOP_BACKEND_BASE}/v1/models/probe`
    case '/api/transcribe':
      return `${DESKTOP_BACKEND_BASE}/v1/audio/transcribe`
    default:
      return `${DESKTOP_BACKEND_BASE}${path}`
  }
}

let cachedBackendToken: string | null = null
let pendingTokenPromise: Promise<string | null> | null = null

async function getDesktopBackendToken(): Promise<string | null> {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
    return null
  }
  if (cachedBackendToken) return cachedBackendToken
  if (!pendingTokenPromise) {
    pendingTokenPromise = import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<string>('get_backend_token'))
      .then((token) => {
        cachedBackendToken = token || null
        return cachedBackendToken
      })
      .catch(() => null)
  }
  return pendingTokenPromise
}

/**
 * Fetch wrapper that automatically attaches the per-session `X-Holocron-Token`
 * header when talking to the bundled Python backend in the Tauri desktop app.
 */
export async function apiFetch(
  path: string,
  init?: RequestInit,
  action?: 'tidy',
): Promise<Response> {
  const url = apiUrl(path, action)
  if (!IS_DESKTOP_EXPORT) {
    return fetch(url, init)
  }

  const token = await getDesktopBackendToken()
  if (!token) {
    return fetch(url, init)
  }

  const headers = new Headers(init?.headers)
  headers.set('X-Holocron-Token', token)
  return fetch(url, { ...init, headers })
}
