export const runtime = 'nodejs'

const PYTHON_BACKEND_URL = (process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const res = await fetch(`${PYTHON_BACKEND_URL}/v1/audio/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({
      ok: false,
      error: `Backend error (${res.status})`,
    }))
    return Response.json(data, { status: res.status })
  } catch {
    return Response.json(
      { ok: false, error: 'Python backend is offline. Start it with make dev.' },
      { status: 503 },
    )
  }
}
