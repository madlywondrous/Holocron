export const runtime = 'nodejs'

const PYTHON_BACKEND_URL = (process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

export async function GET() {
  try {
    const res = await fetch(`${PYTHON_BACKEND_URL}/v1/rag/documents`, {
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
    return Response.json({ ok: false, offline: true, documents: [] }, { status: 200 })
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const endpoint = body?.action === 'search' ? '/v1/rag/search' : '/v1/rag/documents'
    const res = await fetch(`${PYTHON_BACKEND_URL}${endpoint}`, {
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

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url)
    const id = searchParams.get('id') || ''
    const clearAll = searchParams.get('clearAll') || ''
    const qs = new URLSearchParams()
    if (id) qs.set('id', id)
    if (clearAll) qs.set('clearAll', clearAll)

    const res = await fetch(`${PYTHON_BACKEND_URL}/v1/rag/documents?${qs.toString()}`, {
      method: 'DELETE',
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
