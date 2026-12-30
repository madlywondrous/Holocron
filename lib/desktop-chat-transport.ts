import type { ChatTransport, UIMessageChunk } from 'ai'
import type { ChatMessage, ChatMessageUsage } from '@/lib/chat'
import { apiUrl } from '@/lib/api-url'

interface PreparePayload {
  headers: Headers
  body: Record<string, unknown>
}

/**
 * Direct SSE ChatTransport used in the standalone static Tauri DMG build.
 * Talks directly to the bundled local Python backend (`POST /v1/chat/stream`)
 * without needing a Next.js Node.js API proxy server.
 */
export function createDesktopChatTransport(
  prepare: (args: {
    messages: ChatMessage[]
    body?: object
    headers?: HeadersInit
  }) => PreparePayload,
): ChatTransport<ChatMessage> {
  return {
    sendMessages: async ({ messages, abortSignal, body, headers }) => {
      const prepared = prepare({ messages, body, headers })
      const reqHeaders = new Headers(prepared.headers)
      reqHeaders.set('Content-Type', 'application/json')
      reqHeaders.set('Accept', 'text/event-stream')

      const res = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify(prepared.body),
        signal: abortSignal,
      })

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({
          error: `Local backend error (HTTP ${res.status}).`,
        }))
        throw new Error(
          typeof errBody?.error === 'string'
            ? errBody.error
            : `Local backend error (HTTP ${res.status}).`,
        )
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      const createdAt = new Date().toISOString()
      const msgId = crypto.randomUUID()
      const textPartId = `text-${msgId}`
      const reasoningPartId = `reasoning-${msgId}`

      return new ReadableStream<UIMessageChunk>({
        async start(controller) {
          let buffer = ''
          let textStarted = false
          let reasoningStarted = false
          let resolvedModel =
            typeof prepared.body.model === 'string' ? prepared.body.model : undefined
          let finalUsage: ChatMessageUsage | undefined

          controller.enqueue({
            type: 'start',
            messageId: msgId,
            messageMetadata: {
              createdAt,
              model: resolvedModel,
            },
          })

          try {
            while (true) {
              const { value, done } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })
              const frames = buffer.split('\n\n')
              buffer = frames.pop() ?? ''

              for (const frame of frames) {
                const lines = frame.split('\n')
                for (const rawLine of lines) {
                  const line = rawLine.trim()
                  if (!line.startsWith('data:')) continue
                  const payload = line.slice(5).trim()
                  if (!payload || payload === '[DONE]') continue

                  let event: Record<string, unknown>
                  try {
                    event = JSON.parse(payload)
                  } catch {
                    continue
                  }

                  if (
                    event.type === 'reasoning-delta' &&
                    typeof event.text === 'string' &&
                    event.text
                  ) {
                    if (!reasoningStarted) {
                      reasoningStarted = true
                      controller.enqueue({ type: 'reasoning-start', id: reasoningPartId })
                    }
                    controller.enqueue({
                      type: 'reasoning-delta',
                      id: reasoningPartId,
                      delta: event.text,
                    })
                  } else if (
                    event.type === 'text-delta' &&
                    typeof event.text === 'string' &&
                    event.text
                  ) {
                    if (reasoningStarted) {
                      reasoningStarted = false
                      controller.enqueue({ type: 'reasoning-end', id: reasoningPartId })
                    }
                    if (!textStarted) {
                      textStarted = true
                      controller.enqueue({ type: 'text-start', id: textPartId })
                    }
                    controller.enqueue({
                      type: 'text-delta',
                      id: textPartId,
                      delta: event.text,
                    })
                  } else if (
                    event.type === 'usage' &&
                    event.usage &&
                    typeof event.usage === 'object'
                  ) {
                    const u = event.usage as Record<string, unknown>
                    if (typeof u.model === 'string' && u.model.trim()) {
                      resolvedModel = u.model.trim()
                    }
                    finalUsage = u as unknown as ChatMessageUsage
                  } else if (event.type === 'error') {
                    throw new Error(
                      typeof event.error === 'string'
                        ? event.error
                        : 'Backend stream error.',
                    )
                  }
                }
              }
            }
          } catch (err) {
            if (abortSignal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
              await reader.cancel().catch(() => {})
              controller.close()
              return
            }
            controller.enqueue({
              type: 'error',
              errorText: err instanceof Error ? err.message : String(err),
            })
            controller.close()
            return
          }

          if (reasoningStarted) {
            controller.enqueue({ type: 'reasoning-end', id: reasoningPartId })
          }
          if (textStarted) {
            controller.enqueue({ type: 'text-end', id: textPartId })
          }

          controller.enqueue({
            type: 'finish',
            finishReason: 'stop',
            messageMetadata: {
              createdAt,
              model: resolvedModel,
              usage: finalUsage,
            },
          })
          controller.close()
        },
        async cancel() {
          await reader.cancel().catch(() => {})
        },
      })
    },
    reconnectToStream: async () => null,
  }
}
