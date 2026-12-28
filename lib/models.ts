export type Provider =
  | 'google'
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'xai'
  | 'groq'
  | 'custom'

export interface ModelPricingAndContext {
  /** USD per 1M input tokens */
  inputPrice: number
  /** USD per 1M output tokens */
  outputPrice: number
  /** Maximum context window in tokens */
  contextWindow: number
}

export interface ModelInfo {
  id: string
  label: string
  provider: Provider
  providerLabel?: string
  endpointId?: string
  contextWindow?: number
  inputPrice?: number
  outputPrice?: number
}

/**
 * Per-1M-token USD pricing and context window reference table for telemetry calculation.
 */
export const MODEL_SPECS: Record<string, ModelPricingAndContext> = {
  // --- Anthropic ---
  'claude-sonnet-4-5': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'claude-sonnet-4': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'claude-opus-4': { inputPrice: 15.00, outputPrice: 75.00, contextWindow: 200000 },
  'claude-haiku-4': { inputPrice: 0.80, outputPrice: 4.00, contextWindow: 200000 },
  'claude-3-7-sonnet': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'claude-3.7-sonnet': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'claude-3-5-sonnet': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'claude-3.5-sonnet': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'claude-3-5-haiku': { inputPrice: 0.80, outputPrice: 4.00, contextWindow: 200000 },
  'claude-3.5-haiku': { inputPrice: 0.80, outputPrice: 4.00, contextWindow: 200000 },
  'claude-3-opus': { inputPrice: 15.00, outputPrice: 75.00, contextWindow: 200000 },
  'claude-3-sonnet': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'claude-3-haiku': { inputPrice: 0.25, outputPrice: 1.25, contextWindow: 200000 },
  // --- OpenAI ---
  'gpt-5': { inputPrice: 2.00, outputPrice: 8.00, contextWindow: 400000 },
  'gpt-4.1-mini': { inputPrice: 0.40, outputPrice: 1.60, contextWindow: 1047576 },
  'gpt-4.1-nano': { inputPrice: 0.10, outputPrice: 0.40, contextWindow: 1047576 },
  'gpt-4.1': { inputPrice: 2.00, outputPrice: 8.00, contextWindow: 1047576 },
  'gpt-4o-mini': { inputPrice: 0.15, outputPrice: 0.60, contextWindow: 128000 },
  'gpt-4o': { inputPrice: 2.50, outputPrice: 10.00, contextWindow: 128000 },
  'gpt-4-turbo': { inputPrice: 10.00, outputPrice: 30.00, contextWindow: 128000 },
  'o1-mini': { inputPrice: 3.00, outputPrice: 12.00, contextWindow: 128000 },
  'o1-pro': { inputPrice: 150.0, outputPrice: 600.0, contextWindow: 200000 },
  'o1': { inputPrice: 15.00, outputPrice: 60.00, contextWindow: 200000 },
  'o3-mini': { inputPrice: 1.10, outputPrice: 4.40, contextWindow: 200000 },
  'o3': { inputPrice: 2.00, outputPrice: 8.00, contextWindow: 200000 },
  'o4-mini': { inputPrice: 1.10, outputPrice: 4.40, contextWindow: 200000 },
  // --- DeepSeek ---
  'deepseek-chat': { inputPrice: 0.27, outputPrice: 1.10, contextWindow: 64000 },
  'deepseek-coder': { inputPrice: 0.27, outputPrice: 1.10, contextWindow: 64000 },
  'deepseek-reasoner': { inputPrice: 0.55, outputPrice: 2.19, contextWindow: 64000 },
  'deepseek-r1': { inputPrice: 0.55, outputPrice: 2.19, contextWindow: 64000 },
  'deepseek-v3': { inputPrice: 0.27, outputPrice: 1.10, contextWindow: 64000 },
  // --- Google Gemini ---
  'gemini-3.8-flash': { inputPrice: 0.15, outputPrice: 0.60, contextWindow: 1048576 },
  'gemini-3.1-pro': { inputPrice: 1.25, outputPrice: 10.00, contextWindow: 1048576 },
  'gemini-3.1-flash': { inputPrice: 0.15, outputPrice: 0.60, contextWindow: 1048576 },
  'gemini-3-pro': { inputPrice: 1.25, outputPrice: 10.00, contextWindow: 1048576 },
  'gemini-3-flash': { inputPrice: 0.15, outputPrice: 0.60, contextWindow: 1048576 },
  'gemini-pro-latest': { inputPrice: 1.25, outputPrice: 10.00, contextWindow: 1048576 },
  'gemini-flash-latest': { inputPrice: 0.15, outputPrice: 0.60, contextWindow: 1048576 },
  'gemini-2.5-pro': { inputPrice: 1.25, outputPrice: 10.00, contextWindow: 1048576 },
  'gemini-2.5-flash': { inputPrice: 0.15, outputPrice: 0.60, contextWindow: 1048576 },
  'gemma-3': { inputPrice: 0.10, outputPrice: 0.10, contextWindow: 128000 },
  'gemma-2': { inputPrice: 0.10, outputPrice: 0.10, contextWindow: 32768 },
  // --- Mistral / Mixtral ---
  'mistral-large': { inputPrice: 2.00, outputPrice: 6.00, contextWindow: 128000 },
  'mistral-small': { inputPrice: 0.20, outputPrice: 0.60, contextWindow: 32000 },
  'mixtral-8x7b': { inputPrice: 0.24, outputPrice: 0.24, contextWindow: 32768 },
  'mixtral': { inputPrice: 0.24, outputPrice: 0.24, contextWindow: 32768 },
  'codestral': { inputPrice: 0.30, outputPrice: 0.90, contextWindow: 32000 },
  // --- xAI ---
  'grok-4': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 131072 },
  'grok-3': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 131072 },
  'grok-2': { inputPrice: 2.00, outputPrice: 10.00, contextWindow: 131072 },
  // --- Meta / Groq ---
  'llama-4': { inputPrice: 0.20, outputPrice: 0.20, contextWindow: 1048576 },
  'llama-3.3': { inputPrice: 0.20, outputPrice: 0.20, contextWindow: 131072 },
  'llama-3.1': { inputPrice: 0.20, outputPrice: 0.20, contextWindow: 131072 },
  'llama3-70b': { inputPrice: 0.59, outputPrice: 0.79, contextWindow: 8192 },
  'llama3-8b': { inputPrice: 0.05, outputPrice: 0.08, contextWindow: 8192 },
  'llama-3': { inputPrice: 0.20, outputPrice: 0.20, contextWindow: 131072 },
  // --- Qwen ---
  'qwen3': { inputPrice: 0.30, outputPrice: 1.20, contextWindow: 131072 },
  'qwen2.5': { inputPrice: 0.30, outputPrice: 1.20, contextWindow: 131072 },
  'qwq': { inputPrice: 0.30, outputPrice: 1.20, contextWindow: 32768 },
  // --- Perplexity ---
  'sonar-pro': { inputPrice: 3.00, outputPrice: 15.00, contextWindow: 200000 },
  'sonar': { inputPrice: 1.00, outputPrice: 1.00, contextWindow: 128000 },
  // --- Z.AI / GLM ---
  'glm-4': { inputPrice: 0.50, outputPrice: 0.50, contextWindow: 128000 },
  // --- NVIDIA ---
  'nemotron': { inputPrice: 0.30, outputPrice: 1.20, contextWindow: 131072 },
}

export const GOOGLE_MODELS: ModelInfo[] = [
  { id: 'gemini-flash-latest', label: 'Gemini Flash (Latest)', provider: 'google', contextWindow: 1048576, inputPrice: 0.15, outputPrice: 0.60 },
  { id: 'gemini-pro-latest', label: 'Gemini Pro (Latest)', provider: 'google', contextWindow: 1048576, inputPrice: 1.25, outputPrice: 10.00 },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', provider: 'google', contextWindow: 1048576, inputPrice: 1.25, outputPrice: 10.00 },
]

export const OPENAI_MODELS: ModelInfo[] = [
  { id: 'gpt-4o', label: 'GPT-4o', provider: 'openai', contextWindow: 128000, inputPrice: 2.50, outputPrice: 10.00 },
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini', provider: 'openai', contextWindow: 128000, inputPrice: 0.15, outputPrice: 0.60 },
]

export const ANTHROPIC_MODELS: ModelInfo[] = [
  { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', provider: 'anthropic', contextWindow: 200000, inputPrice: 3.00, outputPrice: 15.00 },
  { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', provider: 'anthropic', contextWindow: 200000, inputPrice: 0.80, outputPrice: 4.00 },
]

export const XAI_MODELS: ModelInfo[] = [
  { id: 'grok-3', label: 'Grok 3', provider: 'xai', contextWindow: 131072, inputPrice: 3.00, outputPrice: 15.00 },
]

export const GROQ_MODELS: ModelInfo[] = [
  { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile', provider: 'groq', contextWindow: 131072, inputPrice: 0.59, outputPrice: 0.79 },
]

export const OPENROUTER_SUGGESTIONS: ModelInfo[] = [
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini (OR)', provider: 'openrouter', contextWindow: 128000, inputPrice: 0.15, outputPrice: 0.60 },
]

export const CUSTOM_DEFAULT_MODELS: ModelInfo[] = []

export const MODEL_CATALOG: ModelInfo[] = [
  ...GOOGLE_MODELS,
  ...OPENAI_MODELS,
  ...ANTHROPIC_MODELS,
  ...GROQ_MODELS,
  ...XAI_MODELS,
  ...OPENROUTER_SUGGESTIONS,
]

export const DEFAULT_MODEL = GOOGLE_MODELS[0].id

export const PROVIDER_LABELS: Record<Provider, string> = {
  google: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  xai: 'xAI Grok',
  custom: 'Custom / Local',
}

const DEPRECATED_GEMINI_MAP: Record<string, string> = {
  'gemini-2.5-flash': 'gemini-flash-latest',
  'models/gemini-2.5-flash': 'gemini-flash-latest',
  'gemini-2.0-flash': 'gemini-flash-latest',
  'gemini-2.0-flash-lite': 'gemini-flash-latest',
  'gemini-1.5-flash': 'gemini-flash-latest',
  'gemini-1.5-pro': 'gemini-pro-latest',
  'gemini-3.5-pro': 'gemini-pro-latest',
  'gemini-3.5-flash': 'gemini-flash-latest',
  'gemini-3.8-pro': 'gemini-pro-latest',
}

export function isRetiredGeminiModel(modelId?: string): boolean {
  if (!modelId) return false
  const clean = modelId.trim().toLowerCase().replace(/^models\//, '')
  return Boolean(DEPRECATED_GEMINI_MAP[clean])
}

export function upgradeDeprecatedModelId(modelId?: string): string {
  if (!modelId) return DEFAULT_MODEL
  const trimmed = modelId.trim()
  const clean = trimmed.toLowerCase().replace(/^models\//, '')
  return DEPRECATED_GEMINI_MAP[clean] ?? trimmed
}

const OPENROUTER_SLUG_REGEX = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:-]+$/
const GENERIC_MODEL_ID_REGEX = /^[a-zA-Z0-9._:/-]+$/

export function isValidOpenRouterSlug(modelId: string): boolean {
  const trimmed = (modelId || '').trim()
  return trimmed.length > 2 && trimmed.length <= 120 && OPENROUTER_SLUG_REGEX.test(trimmed)
}

export function isValidModelId(modelId: string): boolean {
  const trimmed = (modelId || '').trim()
  return trimmed.length >= 2 && trimmed.length <= 120 && GENERIC_MODEL_ID_REGEX.test(trimmed)
}

export function getModelSpecs(modelId: string): ModelPricingAndContext | null {
  if (!modelId) return null
  const lower = modelId.toLowerCase()
  let bestKey: string | null = null
  for (const key of Object.keys(MODEL_SPECS)) {
    if (lower.includes(key) && (!bestKey || key.length > bestKey.length)) {
      bestKey = key
    }
  }
  return bestKey ? MODEL_SPECS[bestKey] : null
}

export function estimateTextTokens(text: string): number {
  if (!text) return 0
  let dense = 0
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 127) dense++
  }
  return Math.max(1, dense + Math.ceil((text.length - dense) / 3.8))
}

export function estimateCostUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
  provider?: Provider,
  customBaseUrl?: string,
): number | null {
  if (provider === 'custom') {
    if (!customBaseUrl) return 0
    try {
      const host = new URL(customBaseUrl).hostname.toLowerCase()
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host.endsWith('.local') ||
        host.startsWith('192.168.') ||
        host.startsWith('10.')
      ) {
        return 0
      }
    } catch {
      return 0
    }
  }

  const specs = getModelSpecs(modelId)
  if (!specs) return null

  const inTok = Math.max(0, Number(inputTokens) || 0)
  const outTok = Math.max(0, Number(outputTokens) || 0)
  return (inTok * specs.inputPrice + outTok * specs.outputPrice) / 1_000_000
}

export function formatContextWindow(tokens?: number): string {
  if (!tokens || tokens <= 0) return '128K'
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`
  }
  return `${Math.round(tokens / 1000)}K`
}

export function getProviderForModel(modelId?: string): Provider {
  if (!modelId) return 'google'
  const raw = modelId.trim()
  if (!raw) return 'google'

  const found = MODEL_CATALOG.find((m) => m.id === raw)
  if (found) return found.provider

  if (raw.startsWith('custom:') || raw.startsWith('custom/')) {
    return 'custom'
  }

  const lower = raw.toLowerCase().replace(/^models\//, '')
  if (lower.startsWith('gemini-') || lower.startsWith('gemma-') || lower.startsWith('learnlm')) {
    return 'google'
  }
  if (
    lower.startsWith('gpt-') ||
    lower.startsWith('o1') ||
    lower.startsWith('o3') ||
    lower.startsWith('o4') ||
    lower.startsWith('chatgpt-')
  ) {
    return 'openai'
  }
  if (lower.startsWith('claude-')) {
    return 'anthropic'
  }
  if (lower.startsWith('grok-')) {
    return 'xai'
  }
  if (
    lower.startsWith('llama-3.3-') ||
    lower.startsWith('llama-3.1-') ||
    lower.startsWith('llama3-') ||
    lower.startsWith('mixtral-8x7b') ||
    lower.startsWith('gemma2-9b') ||
    lower.startsWith('deepseek-r1-distill-llama')
  ) {
    return 'groq'
  }
  if (isValidOpenRouterSlug(raw)) {
    return 'openrouter'
  }

  return 'custom'
}

export function getModelInfo(modelId: string, availableModels?: ModelInfo[]): ModelInfo {
  if (!modelId) {
    return GOOGLE_MODELS[0]
  }
  if (Array.isArray(availableModels)) {
    const liveMatch = availableModels.find((m) => m.id === modelId)
    if (liveMatch) return liveMatch
  }

  const found = MODEL_CATALOG.find((model) => model.id === modelId)
  if (found) return found

  const specs = getModelSpecs(modelId)

  if (modelId.startsWith('custom:') || modelId.startsWith('custom/')) {
    const rawId = modelId.replace(/^custom[:/]/, '')
    return {
      id: modelId,
      label: rawId,
      provider: 'custom',
      contextWindow: specs?.contextWindow ?? 128000,
      inputPrice: specs?.inputPrice ?? 0,
      outputPrice: specs?.outputPrice ?? 0,
    }
  }

  const provider = getProviderForModel(modelId)
  const cleanLabel = modelId.replace(/^models\//, '')
  return {
    id: modelId,
    label: cleanLabel,
    provider,
    contextWindow: specs?.contextWindow ?? 128000,
    inputPrice: specs?.inputPrice,
    outputPrice: specs?.outputPrice,
  }
}

export function isSupportedModel(modelId: string): boolean {
  if (!modelId || typeof modelId !== 'string') return false
  return (
    MODEL_CATALOG.some((model) => model.id === modelId) ||
    modelId.startsWith('custom:') ||
    modelId.startsWith('custom/') ||
    isValidOpenRouterSlug(modelId) ||
    isValidModelId(modelId)
  )
}

export function getModelsForProvider(provider?: Provider): ModelInfo[] {
  switch (provider) {
    case 'google':
      return GOOGLE_MODELS
    case 'openai':
      return OPENAI_MODELS
    case 'anthropic':
      return ANTHROPIC_MODELS
    case 'openrouter':
      return OPENROUTER_SUGGESTIONS
    case 'groq':
      return GROQ_MODELS
    case 'xai':
      return XAI_MODELS
    case 'custom':
      return CUSTOM_DEFAULT_MODELS
    default:
      return GOOGLE_MODELS
  }
}

export function getDefaultModelForProvider(provider?: Provider): string {
  const models = getModelsForProvider(provider)
  return models[0]?.id ?? DEFAULT_MODEL
}
