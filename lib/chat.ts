import type { UIMessage } from 'ai'
import { DEFAULT_MODEL, isSupportedModel } from '@/lib/models'

export interface ChatMessageUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  reasoningTokens?: number
  responseTimeMs?: number
  ttftMs?: number
  tokensPerSecond?: number
  contextWindow?: number
  contextPercent?: number
  costUsd?: number | null
  isEstimated?: boolean
  memoriesUsed?: number
  ragChunksUsed?: number
  wasCompacted?: boolean
}

export interface ChatAttachment {
  id: string
  filename: string
  mediaType: string
  url: string
  size?: number
}

export interface ChatMessageMetadata {
  createdAt?: string
  model?: string
  usage?: ChatMessageUsage
}

export type ChatMessage = UIMessage<ChatMessageMetadata>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function normalizeTimestamp(value: unknown): string {
  if (typeof value === 'string' && value.length > 0) {
    return value
  }

  if (value instanceof Date) {
    return value.toISOString()
  }

  return new Date().toISOString()
}

function normalizeUsage(value: unknown): ChatMessageUsage | undefined {
  if (!isRecord(value)) return undefined
  const inputTokens = Number(value.inputTokens) || 0
  const outputTokens = Number(value.outputTokens) || 0
  const totalTokens = Number(value.totalTokens) || inputTokens + outputTokens

  return {
    inputTokens,
    outputTokens,
    totalTokens,
    reasoningTokens: typeof value.reasoningTokens === 'number' ? value.reasoningTokens : undefined,
    responseTimeMs: typeof value.responseTimeMs === 'number' ? value.responseTimeMs : undefined,
    ttftMs: typeof value.ttftMs === 'number' ? value.ttftMs : undefined,
    tokensPerSecond: typeof value.tokensPerSecond === 'number' ? value.tokensPerSecond : undefined,
    contextWindow: typeof value.contextWindow === 'number' ? value.contextWindow : undefined,
    contextPercent: typeof value.contextPercent === 'number' ? value.contextPercent : undefined,
    costUsd: typeof value.costUsd === 'number' || value.costUsd === null ? value.costUsd : undefined,
    isEstimated: typeof value.isEstimated === 'boolean' ? value.isEstimated : undefined,
    memoriesUsed: typeof value.memoriesUsed === 'number' ? value.memoriesUsed : undefined,
    ragChunksUsed: typeof value.ragChunksUsed === 'number' ? value.ragChunksUsed : undefined,
    wasCompacted: typeof value.wasCompacted === 'boolean' ? value.wasCompacted : undefined,
  }
}

export function normalizeStoredMessage(value: unknown): ChatMessage | null {
  if (!isRecord(value)) {
    return null
  }

  const role = value.role
  if (role !== 'user' && role !== 'assistant' && role !== 'system') {
    return null
  }

  const metadata = isRecord(value.metadata) ? value.metadata : {}
  const createdAt = normalizeTimestamp(metadata.createdAt ?? value.timestamp)
  const legacyModel = typeof value.model === 'string' ? value.model : undefined
  const metadataModel = typeof metadata.model === 'string' ? metadata.model : undefined
  const model = metadataModel ?? legacyModel
  const usage = normalizeUsage(metadata.usage)

  const parts = Array.isArray(value.parts)
    ? value.parts
    : typeof value.content === 'string'
      ? [{ type: 'text', text: value.content }]
      : []

  return {
    id: typeof value.id === 'string' && value.id.length > 0 ? value.id : crypto.randomUUID(),
    role,
    metadata: {
      createdAt,
      model: model ? (isSupportedModel(model) ? model : DEFAULT_MODEL) : undefined,
      usage,
    },
    parts: parts as ChatMessage['parts'],
  }
}

export function getMessageText(message: Pick<ChatMessage, 'parts'>): string {
  return message.parts
    .filter((part): part is Extract<ChatMessage['parts'][number], { type: 'text' }> => part.type === 'text')
    .map((part) => part.text)
    .join('')
}

export function getMessageTimestamp(message: ChatMessage): string | null {
  return message.metadata?.createdAt ?? null
}
