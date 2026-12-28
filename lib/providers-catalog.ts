import type { ModelInfo, Provider } from '@/lib/models'

export type EndpointProtocol = 'google' | 'anthropic' | 'openai' | 'openai-compat'

export interface CloudProviderPreset {
  id: string
  name: string
  baseUrl: string
  protocol: EndpointProtocol
  providerKey: Provider
  placeholder: string
  docsUrl: string
  description: string
  defaultModels: ModelInfo[]
}

/**
 * Cloud API provider presets for multi-vendor BYOK model discovery.
 * Models are discovered live from each provider's `/models` endpoint using the user's API key.
 */
export const CLOUD_PROVIDER_PRESETS: CloudProviderPreset[] = [
  {
    id: 'google',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    protocol: 'google',
    providerKey: 'google',
    placeholder: 'AIzaSy...',
    docsUrl: 'https://aistudio.google.com/app/apikey',
    description: 'Auto-discovers exact Gemini models enabled on your Google AI Studio key',
    defaultModels: [],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'openai',
    providerKey: 'openai',
    placeholder: 'sk-proj-...',
    docsUrl: 'https://platform.openai.com/api-keys',
    description: 'Auto-discovers GPT & o-series models enabled on your OpenAI key',
    defaultModels: [],
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    protocol: 'anthropic',
    providerKey: 'anthropic',
    placeholder: 'sk-ant-...',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    description: 'Auto-discovers Claude models enabled on your Anthropic key',
    defaultModels: [],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'openai-compat',
    providerKey: 'openrouter',
    placeholder: 'sk-or-v1-...',
    docsUrl: 'https://openrouter.ai/keys',
    description: 'Unified gateway for 300+ cloud & open-weight models',
    defaultModels: [],
  },
  {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    protocol: 'openai-compat',
    providerKey: 'groq',
    placeholder: 'gsk_...',
    docsUrl: 'https://console.groq.com/keys',
    description: 'Ultra-fast LPU inference — discovers live models on your Groq key',
    defaultModels: [],
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    protocol: 'openai-compat',
    providerKey: 'xai',
    placeholder: 'xai-...',
    docsUrl: 'https://console.x.ai/',
    description: 'Auto-discovers Grok models enabled on your xAI key',
    defaultModels: [],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'sk-...',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    description: 'DeepSeek V3 & DeepSeek R1 live models',
    defaultModels: [],
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'Mistral API key...',
    docsUrl: 'https://console.mistral.ai/api-keys/',
    description: 'Mistral Large, Small, Codestral & Pixtral live models',
    defaultModels: [],
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'Together API key...',
    docsUrl: 'https://api.together.xyz/settings/api-keys',
    description: 'Open-weight cloud GPU models via Together AI',
    defaultModels: [],
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'fw_...',
    docsUrl: 'https://fireworks.ai/account/api-keys',
    description: 'Fast serverless inference for Llama, DeepSeek & Qwen',
    defaultModels: [],
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'nvapi-...',
    docsUrl: 'https://build.nvidia.com/',
    description: 'Nemotron, Llama & DeepSeek via NVIDIA Cloud API',
    defaultModels: [],
  },
  {
    id: 'perplexity',
    name: 'Perplexity Sonar',
    baseUrl: 'https://api.perplexity.ai',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'pplx-...',
    docsUrl: 'https://www.perplexity.ai/settings/api',
    description: 'Sonar & Sonar Pro search-grounded models',
    defaultModels: [],
  },
  {
    id: 'featherless',
    name: 'Featherless.ai',
    baseUrl: 'https://api.featherless.ai/v1',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'rc_...',
    docsUrl: 'https://featherless.ai/account',
    description: 'Serverless open-weight HuggingFace model catalog',
    defaultModels: [],
  },
  {
    id: 'zai',
    name: 'Z.AI (Zhipu GLM)',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'Z.AI API key...',
    docsUrl: 'https://open.bigmodel.cn/',
    description: 'GLM-4 models via Z.AI',
    defaultModels: [],
  },
  {
    id: 'custom-api',
    name: 'Custom OpenAI-Compatible URL',
    baseUrl: '',
    protocol: 'openai-compat',
    providerKey: 'custom',
    placeholder: 'Bearer API key...',
    docsUrl: '',
    description: 'Any OpenAI-compatible remote API endpoint (/v1/models & /v1/chat/completions)',
    defaultModels: [],
  },
]

export function getCloudPresetById(presetId?: string): CloudProviderPreset | undefined {
  if (!presetId || presetId === 'auto') return undefined
  return CLOUD_PROVIDER_PRESETS.find((p) => p.id === presetId)
}

export function detectPresetFromUrl(url: string): CloudProviderPreset | undefined {
  const lower = (url || '').toLowerCase()
  if (!lower) return undefined
  if (lower.includes('api.openai.com')) return getCloudPresetById('openai')
  if (lower.includes('anthropic.com')) return getCloudPresetById('anthropic')
  if (lower.includes('generativelanguage.googleapis.com')) return getCloudPresetById('google')
  if (lower.includes('deepseek.com')) return getCloudPresetById('deepseek')
  if (lower.includes('openrouter.ai')) return getCloudPresetById('openrouter')
  if (lower.includes('groq.com')) return getCloudPresetById('groq')
  if (lower.includes('x.ai')) return getCloudPresetById('xai')
  if (lower.includes('mistral.ai')) return getCloudPresetById('mistral')
  if (lower.includes('together.xyz') || lower.includes('together.ai')) return getCloudPresetById('together')
  if (lower.includes('fireworks.ai')) return getCloudPresetById('fireworks')
  if (lower.includes('nvidia.com')) return getCloudPresetById('nvidia')
  if (lower.includes('perplexity.ai')) return getCloudPresetById('perplexity')
  if (lower.includes('featherless.ai')) return getCloudPresetById('featherless')
  if (lower.includes('z.ai') || lower.includes('bigmodel.cn')) return getCloudPresetById('zai')
  return undefined
}

/**
 * Automatically detects the provider preset from an API key's prefix when unambiguous.
 */
export function detectPresetFromApiKey(rawKey: string): CloudProviderPreset | undefined {
  const key = (rawKey || '').trim()
  if (!key || key.length < 8) return undefined

  if (key.startsWith('AIza') || key.startsWith('AQ.')) return getCloudPresetById('google')
  if (key.startsWith('sk-ant-')) return getCloudPresetById('anthropic')
  if (key.startsWith('sk-or-')) return getCloudPresetById('openrouter')
  if (key.startsWith('gsk_')) return getCloudPresetById('groq')
  if (key.startsWith('xai-')) return getCloudPresetById('xai')
  if (key.startsWith('fw_')) return getCloudPresetById('fireworks')
  if (key.startsWith('nvapi-')) return getCloudPresetById('nvidia')
  if (key.startsWith('pplx-')) return getCloudPresetById('perplexity')
  if (key.startsWith('rc_')) return getCloudPresetById('featherless')
  if (key.startsWith('sk-proj-') || key.startsWith('sk-svcacct-')) return getCloudPresetById('openai')

  return undefined
}
