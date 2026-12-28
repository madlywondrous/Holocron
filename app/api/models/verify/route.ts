import {
  detectPresetFromApiKey,
  detectPresetFromUrl,
  getCloudPresetById,
} from '@/lib/providers-catalog'

export const runtime = 'nodejs'

const PYTHON_BACKEND_URL = (process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

/**
 * Thin proxy to the Holocron Python backend (`POST /v1/models/verify`).
 * Resolves unambiguous API key prefixes locally before sending a single probe
 * so unrecognized keys are never sprayed across multiple third-party vendors.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json()
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : ''
    const rawProvider = typeof body?.provider === 'string' ? body.provider.trim() : ''
    const rawPresetId = typeof body?.presetId === 'string' ? body.presetId.trim() : rawProvider
    const rawBaseUrl = typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : ''
    const isLocal = Boolean(body?.isLocal)

    if (!isLocal && !apiKey) {
      return Response.json({ ok: false, error: 'API key is required.' }, { status: 400 })
    }

    const keyDetected = !isLocal ? detectPresetFromApiKey(apiKey) : undefined
    const explicitPreset =
      !isLocal && rawPresetId && rawPresetId !== 'auto'
        ? getCloudPresetById(rawPresetId) ?? detectPresetFromUrl(rawBaseUrl)
        : !isLocal
          ? detectPresetFromUrl(rawBaseUrl)
          : undefined

    const activePreset = keyDetected ?? explicitPreset

    if (!isLocal && !activePreset && rawPresetId !== 'custom-api') {
      return Response.json(
        {
          ok: false,
          error: 'Could not identify the provider from this API key format. Please select a provider manually.',
        },
        { status: 400 },
      )
    }

    const targetPresetId = isLocal ? 'local' : activePreset?.id || 'custom-api'
    const targetProvider = isLocal ? 'custom' : activePreset?.providerKey || 'custom'
    const targetBaseUrl = isLocal
      ? rawBaseUrl || 'http://localhost:11434/v1'
      : (keyDetected ? keyDetected.baseUrl : rawBaseUrl) || activePreset?.baseUrl || ''

    let backendRes: Response
    try {
      backendRes = await fetch(`${PYTHON_BACKEND_URL}/v1/models/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: targetProvider,
          presetId: targetPresetId,
          apiKey,
          baseUrl: targetBaseUrl,
          isLocal,
        }),
        signal: AbortSignal.timeout(15000),
      })
    } catch {
      return Response.json(
        {
          ok: false,
          error: `Python backend is offline at ${PYTHON_BACKEND_URL}. Start it with "make backend" or "make dev".`,
        },
        { status: 503 },
      )
    }

    const data = await backendRes.json().catch(() => ({
      ok: false,
      error: `Invalid response from Python backend (HTTP ${backendRes.status}).`,
    }))

    return Response.json(
      {
        ...data,
        presetId: data.presetId || targetPresetId,
        provider: data.provider || targetProvider,
        providerName:
          data.providerName || (isLocal ? 'Local Server' : activePreset?.name || 'Custom API'),
        baseUrl: data.baseUrl || targetBaseUrl,
        protocol: data.protocol || (isLocal ? 'openai-compat' : activePreset?.protocol || 'openai-compat'),
      },
      { status: backendRes.ok ? 200 : backendRes.status },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to verify endpoint.'
    return Response.json({ ok: false, error: message }, { status: 500 })
  }
}
