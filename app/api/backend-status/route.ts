export const runtime = 'nodejs'

const PYTHON_BACKEND_URL = (process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

export async function GET() {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 1800)

  try {
    const res = await fetch(`${PYTHON_BACKEND_URL}/health`, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    })
    clearTimeout(timeout)
    if (!res.ok) {
      return Response.json({ online: false, url: PYTHON_BACKEND_URL }, { status: 200 })
    }
    const data = await res.json()
    return Response.json(
      {
        online: Boolean(data?.ok),
        url: PYTHON_BACKEND_URL,
        service: data?.service || 'holocron-python-backend',
        version: data?.version || '1.0.0',
        stats: data?.stats || {},
      },
      { status: 200 },
    )
  } catch {
    clearTimeout(timeout)
    return Response.json({ online: false, url: PYTHON_BACKEND_URL }, { status: 200 })
  }
}
