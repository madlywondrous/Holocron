export const runtime = 'nodejs'

const PYTHON_BACKEND_URL = (process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

/**
 * Thin proxy to the Holocron Python backend (`POST /v1/models/probe`).
 * Opt-in 1-token access test for a bounded shortlist of models on a configured endpoint.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json()
    let backendRes: Response
    try {
      backendRes = await fetch(`${PYTHON_BACKEND_URL}/v1/models/probe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45000),
      })
    } catch {
      return Response.json(
        { ok: false, error: `Python backend is offline at ${PYTHON_BACKEND_URL}.` },
        { status: 503 },
      )
    }

    const data = await backendRes.json().catch(() => ({
      ok: false,
      error: `Invalid response from Python backend (HTTP ${backendRes.status}).`,
    }))
    return Response.json(data, { status: backendRes.ok ? 200 : backendRes.status })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to probe model access.'
    return Response.json({ ok: false, error: message }, { status: 500 })
  }
}
