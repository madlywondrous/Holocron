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
