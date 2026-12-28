export const runtime = 'nodejs'

const PYTHON_BACKEND_URL = (process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

export async function GET() {
  try {
    const res = await fetch(`${PYTHON_BACKEND_URL}/v1/chats`, {
      method: 'GET',
      cache: 'no-store',
    })
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ ok: false, error: `Backend error (${res.status})` }))
      return Response.json(errBody, { status: res.status })
    }
    const data = await res.json()
    return Response.json(data, { status: 200 })
  } catch {
    return Response.json({ ok: false, offline: true, sessions: [] }, { status: 200 })
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json()
    const res = await fetch(`${PYTHON_BACKEND_URL}/v1/chats`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ ok: false, error: `Backend error (${res.status})` }))
      return Response.json(errBody, { status: res.status })
    }
    const data = await res.json()
    return Response.json(data, { status: 200 })
  } catch {
    return Response.json({ ok: false, offline: true }, { status: 200 })
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const res = await fetch(`${PYTHON_BACKEND_URL}/v1/chats/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ ok: false, error: `Backend error (${res.status})` }))
      return Response.json(errBody, { status: res.status })
    }
    const data = await res.json()
    return Response.json(data, { status: 200 })
  } catch {
    return Response.json({ ok: false, offline: true }, { status: 200 })
  }
}
