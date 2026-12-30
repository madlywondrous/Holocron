import {
  createUIMessageStream,
  createUIMessageStreamResponse,
} from 'ai'
import {
  normalizeStoredMessage,
  type ChatMessage,
  type ChatMessageUsage,
} from '@/lib/chat'
import {
  getProviderForModel,
  isSupportedModel,
  upgradeDeprecatedModelId,
  type Provider,
} from '@/lib/models'
import { getCloudPresetById } from '@/lib/providers-catalog'

export const runtime = 'nodejs'
export const maxDuration = 120

const MAX_MESSAGES = 200
const PYTHON_BACKEND_URL = (process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')

const PROVIDER_HEADER_MAP: Record<Provider, string> = {
  google: 'X-Google-API-Key',
  openrouter: 'X-OpenRouter-API-Key',
  openai: 'X-OpenAI-API-Key',
  anthropic: 'X-Anthropic-API-Key',
  xai: 'X-xAI-API-Key',
  groq: 'X-Groq-API-Key',
  custom: 'X-Custom-API-Key',
}

/**
 * Thin streaming proxy to the Holocron Python backend (`POST /v1/chat/stream`).
 * Adapts Python SSE events into Vercel AI SDK UIMessageStream frames for `@ai-sdk/react`.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json()
    const rawMessages: unknown[] = Array.isArray(body?.messages) ? body.messages : []
    const requestedModel = typeof body?.model === 'string' ? body.model.trim() : ''
    const model = upgradeDeprecatedModelId(requestedModel.replace(/^custom:/, '').replace(/^models\//, ''))

    if (!isSupportedModel(model)) {
      return Response.json({ error: 'Unsupported model.' }, { status: 400 })
    }

    const messages = rawMessages
      .slice(-MAX_MESSAGES)
      .map((msg) => normalizeStoredMessage(msg))
      .filter((msg): msg is ChatMessage => Boolean(msg))

    if (messages.length === 0) {
      return Response.json({ error: 'At least one valid message is required.' }, { status: 400 })
    }

    const endpointPreset = (typeof body?.presetId === 'string' ? body.presetId.trim() : '') ||
      req.headers.get('X-Endpoint-Preset')?.trim() || ''
    const endpointProtocol = (typeof body?.protocol === 'string' ? body.protocol.trim() : '') ||
      req.headers.get('X-Endpoint-Protocol')?.trim() || ''
    const presetConfig = getCloudPresetById(endpointPreset)

    const baseUrl =
      (typeof body?.baseUrl === 'string' ? body.baseUrl.trim() : '') ||
      req.headers.get('X-Custom-Base-URL')?.trim() ||
      presetConfig?.baseUrl ||
      ''

    let provider: Provider =
      (typeof body?.provider === 'string' && body.provider.trim() ? (body.provider.trim() as Provider) : undefined) ||
      presetConfig?.providerKey ||
      getProviderForModel(model)

    if (endpointPreset === 'google' || endpointProtocol === 'google') provider = 'google'
    else if (endpointPreset === 'anthropic' || endpointProtocol === 'anthropic') provider = 'anthropic'
    else if (['openai', 'openrouter', 'groq', 'xai'].includes(endpointPreset)) provider = endpointPreset as Provider

    const headerName = PROVIDER_HEADER_MAP[provider]
    const apiKey = (
      (typeof body?.apiKey === 'string' ? body.apiKey.trim() : '') ||
      (headerName ? req.headers.get(headerName)?.trim() : '') ||
      req.headers.get('X-Custom-API-Key')?.trim() ||
      ''
    )

    if (provider !== 'custom' && !apiKey) {
      return Response.json({ error: `API key for ${provider} is required.` }, { status: 401 })
    }

    let backendRes: Response
    try {
      backendRes = await fetch(`${PYTHON_BACKEND_URL}/v1/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          model,
          provider,
          apiKey,
          baseUrl,
          sessionId: body?.sessionId,
          messages,
          memories: Array.isArray(body?.memories) ? body.memories.slice(0, 10) : [],
          ragChunks: Array.isArray(body?.ragChunks) ? body.ragChunks.slice(0, 5) : [],
          memoryEnabled: body?.memoryEnabled !== false,
          ragEnabled: body?.ragEnabled !== false,
          contextCompactionEnabled: body?.contextCompactionEnabled !== false,
          contextThresholdPercent: Number(body?.contextThresholdPercent) || 85,
          systemPrompt: typeof body?.systemPrompt === 'string' ? body.systemPrompt : undefined,
          temperature: typeof body?.temperature === 'number' ? body.temperature : undefined,
          maxTokens: typeof body?.maxTokens === 'number' ? body.maxTokens : undefined,
          thinkingEnabled: typeof body?.thinkingEnabled === 'boolean' ? body.thinkingEnabled : undefined,
          responseMode:
            body?.responseMode === 'brief' || body?.responseMode === 'guided' || body?.responseMode === 'deep'
              ? body.responseMode
              : undefined,
        }),
        signal: req.signal,
      })
    } catch {
      return Response.json(
        { error: `Python backend is offline at ${PYTHON_BACKEND_URL}. Start it with "make backend" or "make dev".` },
        { status: 503 },
      )
    }

    if (!backendRes.ok || !backendRes.body) {
      const errBody = await backendRes.json().catch(() => ({ error: `Python backend error (HTTP ${backendRes.status})` }))
      return Response.json(errBody, { status: backendRes.status >= 400 ? backendRes.status : 502 })
    }

    const upstreamBody = backendRes.body
    const createdAt = new Date().toISOString()

    const stream = createUIMessageStream<ChatMessage>({
      originalMessages: messages,
      execute: async ({ writer }) => {
        const msgId = crypto.randomUUID()
        const textPartId = `text-${msgId}`
        const reasoningPartId = `reasoning-${msgId}`
        let textStarted = false
        let reasoningStarted = false
        let resolvedModel = model
        let finalUsage: ChatMessageUsage | undefined

        writer.write({
          type: 'start',
          messageId: msgId,
          messageMetadata: { createdAt, model: resolvedModel },
        })

        const reader = upstreamBody.getReader()
        const decoder = new TextDecoder()
        let buffer = ''

        try {
          while (true) {
            if (req.signal.aborted) {
              await reader.cancel().catch(() => {})
              return
            }
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''

            for (const rawLine of lines) {
              const line = rawLine.trim()
              if (!line.startsWith('data:')) continue
              const dataStr = line.slice(5).trim()
              if (!dataStr || dataStr === '[DONE]') continue

              let event: Record<string, unknown>
              try {
                event = JSON.parse(dataStr)
              } catch {
                continue
              }

              if (event.type === 'reasoning-delta' && typeof event.text === 'string' && event.text) {
                if (!reasoningStarted) {
                  reasoningStarted = true
                  writer.write({ type: 'reasoning-start', id: reasoningPartId })
                }
                writer.write({ type: 'reasoning-delta', id: reasoningPartId, delta: event.text })
              } else if (event.type === 'text-delta' && typeof event.text === 'string' && event.text) {
                if (reasoningStarted) {
                  reasoningStarted = false
                  writer.write({ type: 'reasoning-end', id: reasoningPartId })
                }
                if (!textStarted) {
                  textStarted = true
                  writer.write({ type: 'text-start', id: textPartId })
                }
                writer.write({ type: 'text-delta', id: textPartId, delta: event.text })
              } else if (event.type === 'usage' && event.usage && typeof event.usage === 'object') {
                const u = event.usage as Record<string, unknown>
                if (typeof u.model === 'string' && u.model.trim()) {
                  resolvedModel = u.model.trim()
                }
                finalUsage = u as unknown as ChatMessageUsage
              } else if (event.type === 'error') {
                throw new Error(typeof event.error === 'string' ? event.error : 'Python backend stream error.')
              }
            }
          }
        } catch (err) {
          if (req.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
            await reader.cancel().catch(() => {})
            return
          }
          throw err
        }

        if (reasoningStarted) writer.write({ type: 'reasoning-end', id: reasoningPartId })
        if (textStarted) writer.write({ type: 'text-end', id: textPartId })

        writer.write({
          type: 'finish',
          finishReason: 'stop',
          messageMetadata: {
            createdAt,
            model: resolvedModel,
            usage: finalUsage,
          },
        })
      },
      onError: (error) => {
        console.error('Chat proxy stream error:', error)
        return error instanceof Error ? error.message : String(error)
      },
    })

    return createUIMessageStreamResponse({ stream })
  } catch (error) {
    console.error('Chat route failed:', error)
    const errorMessage = error instanceof Error ? error.message : 'Invalid chat request.'
    return Response.json({ error: errorMessage }, { status: 500 })
  }
}
