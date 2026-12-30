import { create } from 'zustand'
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware'
import { idbStorage } from '@/lib/idb-storage'
import {
  deleteSecretBundleFromKeychain,
  isTauriDesktop,
  loadSecretBundleFromKeychain,
  saveSecretBundleToKeychain,
  type StoredSecretBundle,
} from '@/lib/keychain'
import {
  getProviderForModel,
  isRetiredGeminiModel,
  upgradeDeprecatedModelId,
  type ModelInfo,
  type Provider,
} from './models'
import {
  CLOUD_PROVIDER_PRESETS,
  detectPresetFromApiKey,
  detectPresetFromUrl,
  getCloudPresetById,
  type EndpointProtocol,
} from './providers-catalog'

export interface ProviderVerification {
  verified: boolean
  latencyMs?: number
  modelCount?: number
  error?: string
  checkedAt?: string
}

export interface ModelUsageStat {
  count: number
  lastUsed: number
}

export interface ConfiguredEndpoint {
  id: string
  name: string
  presetId: string
  kind: 'api' | 'local'
  protocol: EndpointProtocol
  baseUrl: string
  apiKey: string
  enabled: boolean
  online?: boolean
  latencyMs?: number
  error?: string
  lastCheckedAt?: string
  models: ModelInfo[]
  hiddenModels: string[]
  verifiedModels?: string[]
}

function scoreStoredState(rawJson: string | null): number {
  if (!rawJson) return -1
  try {
    const parsed = JSON.parse(rawJson)
    const st = parsed?.state
    if (!st || typeof st !== 'object') return 0
    let score = 0
    if (Array.isArray(st.endpoints)) {
      for (const ep of st.endpoints) {
        if (ep?.apiKey || ep?.kind === 'local') score += 10
        if (Array.isArray(ep?.models) && ep.models.length > 0) score += 5
      }
    }
    for (const k of ['googleKey', 'openaiKey', 'anthropicKey', 'openrouterKey', 'groqKey', 'xaiKey', 'customKey']) {
      if (typeof st[k] === 'string' && st[k].trim().length > 0) score += 8
    }
    return score
  } catch {
    return -1
  }
}

const LEGACY_SECRET_FIELDS = [
  'googleKey',
  'openrouterKey',
  'openaiKey',
  'anthropicKey',
  'xaiKey',
  'groqKey',
  'customKey',
] as const

function extractAndScrubSecrets(rawJson: string): {
  scrubbedJson: string
  bundle: StoredSecretBundle
  hadPlaintextSecrets: boolean
} {
  const bundle: StoredSecretBundle = { endpoints: {}, legacy: {} }
  let hadPlaintextSecrets = false

  try {
    const parsed = JSON.parse(rawJson)
    const state = parsed?.state
    if (state && typeof state === 'object') {
      if (Array.isArray(state.endpoints)) {
        state.endpoints = state.endpoints.map((ep: Record<string, unknown>) => {
          const id = typeof ep?.id === 'string' ? ep.id : ''
          const key = typeof ep?.apiKey === 'string' ? ep.apiKey.trim() : ''
          if (id && key) {
            bundle.endpoints[id] = key
            hadPlaintextSecrets = true
          }
          return { ...ep, apiKey: '' }
        })
      }
      for (const field of LEGACY_SECRET_FIELDS) {
        const val = typeof state[field] === 'string' ? state[field].trim() : ''
        if (val) {
          bundle.legacy[field] = val
          hadPlaintextSecrets = true
        }
        if (field in state) {
          state[field] = ''
        }
      }
      return {
        scrubbedJson: JSON.stringify(parsed),
        bundle,
        hadPlaintextSecrets,
      }
    }
  } catch {
    // Fall through cleanly if JSON is malformed
  }

  return { scrubbedJson: rawJson, bundle, hadPlaintextSecrets }
}

function mergeSecretsIntoJson(rawJson: string, bundle: StoredSecretBundle): string {
  try {
    const parsed = JSON.parse(rawJson)
    const state = parsed?.state
    if (state && typeof state === 'object') {
      if (Array.isArray(state.endpoints)) {
        state.endpoints = state.endpoints.map((ep: Record<string, unknown>) => {
          const id = typeof ep?.id === 'string' ? ep.id : ''
          const keychainKey = id ? bundle.endpoints[id] : undefined
          return keychainKey ? { ...ep, apiKey: keychainKey } : ep
        })
      }
      for (const field of LEGACY_SECRET_FIELDS) {
        const keychainVal = bundle.legacy[field]
        if (keychainVal) {
          state[field] = keychainVal
        }
      }
      return JSON.stringify(parsed)
    }
  } catch {
    // Fall through cleanly
  }
  return rawJson
}

/**
 * Hybrid storage that reads from both localStorage and IndexedDB and picks whichever
 * has the richest saved keys/endpoints, keeping both in sync on writes.
 * On macOS Tauri desktop, all API keys are transparently stored in macOS Keychain
 * and scrubbed out of localStorage/IndexedDB.
 */
const fastKeyStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (typeof window === 'undefined') return null
    let localVal: string | null = null
    try {
      localVal = window.localStorage.getItem(name)
    } catch {
      // ignore localStorage errors
    }
    let idbVal: string | null = null
    try {
      idbVal = await idbStorage.getItem(name)
    } catch {
      // ignore idb errors
    }

    const localScore = scoreStoredState(localVal)
    const idbScore = scoreStoredState(idbVal)

    let best = idbScore > localScore ? idbVal : (localVal ?? idbVal)
    if (!best) return null

    if (isTauriDesktop()) {
      const keychainBundle = await loadSecretBundleFromKeychain()
      const { scrubbedJson, bundle: plaintextBundle, hadPlaintextSecrets } =
        extractAndScrubSecrets(best)

      const mergedBundle: StoredSecretBundle = {
        endpoints: { ...(keychainBundle?.endpoints ?? {}), ...plaintextBundle.endpoints },
        legacy: { ...(keychainBundle?.legacy ?? {}), ...plaintextBundle.legacy },
      }

      if (hadPlaintextSecrets) {
        // One-time migration: move plaintext keys into macOS Keychain and scrub disk copies
        const saved = await saveSecretBundleToKeychain(mergedBundle)
        if (saved) {
          try {
            window.localStorage.setItem(name, scrubbedJson)
          } catch {
            // ignore quota errors
          }
          await idbStorage.setItem(name, scrubbedJson)
        }
      }

      best = mergeSecretsIntoJson(scrubbedJson, mergedBundle)
      return best
    }

    try {
      window.localStorage.setItem(name, best)
    } catch {
      // ignore quota errors
    }
    return best
  },
  setItem: async (name: string, value: string): Promise<void> => {
    if (typeof window === 'undefined') return
    if (isTauriDesktop()) {
      const { scrubbedJson, bundle } = extractAndScrubSecrets(value)
      const saved = await saveSecretBundleToKeychain(bundle)
      const toPersist = saved ? scrubbedJson : value
      try {
        window.localStorage.setItem(name, toPersist)
      } catch {
        // ignore quota errors
      }
      await idbStorage.setItem(name, toPersist)
      return
    }
    try {
      window.localStorage.setItem(name, value)
    } catch {
      // ignore quota errors
    }
    await idbStorage.setItem(name, value)
  },
  removeItem: async (name: string): Promise<void> => {
    if (typeof window === 'undefined') return
    await deleteSecretBundleFromKeychain()
    try {
      window.localStorage.removeItem(name)
    } catch {
      // ignore
    }
    await idbStorage.removeItem(name)
  },
}

interface APIKeyStore {
  hydrated: boolean
  provider: Provider
  googleKey: string
  openrouterKey: string
  openaiKey: string
  anthropicKey: string
  xaiKey: string
  groqKey: string
  customKey: string
  customBaseUrl: string
  customName: string

  endpoints: ConfiguredEndpoint[]
  discoveredModels: Partial<Record<Provider, ModelInfo[]>>
  verifyStatus: Partial<Record<Provider, ProviderVerification>>
  favoriteModels: string[]
  modelUsage: Record<string, ModelUsageStat>

  setHydrated: (hydrated: boolean) => void
  setProvider: (provider: Provider) => void
  setGoogleKey: (key: string) => void
  setOpenRouterKey: (key: string) => void
  setOpenAIKey: (key: string) => void
  setAnthropicKey: (key: string) => void
  setXaiKey: (key: string) => void
  setGroqKey: (key: string) => void
  setCustomKey: (key: string) => void
  setCustomBaseUrl: (url: string) => void
  setCustomName: (name: string) => void

  clearGoogleKey: () => void
  clearOpenRouterKey: () => void
  clearOpenAIKey: () => void
  clearAnthropicKey: () => void
  clearXaiKey: () => void
  clearGroqKey: () => void
  clearCustomKey: () => void

  upsertEndpoint: (endpoint: Omit<ConfiguredEndpoint, 'id'> & { id?: string }) => ConfiguredEndpoint
  removeEndpoint: (endpointId: string) => void
  toggleEndpointEnabled: (endpointId: string) => void
  updateEndpointStatus: (
    endpointId: string,
    updates: Partial<Pick<ConfiguredEndpoint, 'online' | 'latencyMs' | 'error' | 'lastCheckedAt' | 'models'>>,
  ) => void
  toggleEndpointModelHidden: (endpointId: string, modelId: string) => void
  hideEndpointModel: (endpointId: string, modelId: string) => void
  setEndpointVerifiedModels: (endpointId: string, modelIds: string[]) => void
  setAllEndpointModelsHidden: (endpointId: string, hideAll: boolean) => void

  setDiscoveredModels: (provider: Provider, models: ModelInfo[]) => void
  setVerifyStatus: (provider: Provider, status: ProviderVerification) => void
  toggleFavoriteModel: (modelId: string) => void
  recordModelUsage: (modelId: string) => void

  apiKey: string
  setApiKey: (key: string) => void
  clearApiKey: () => void
}

function cleanModelId(rawId: string): string {
  return upgradeDeprecatedModelId(rawId.trim().replace(/^custom:/, '').replace(/^models\//, ''))
}

function sanitizeModelsList(
  models: ModelInfo[] | undefined,
  endpointId?: string,
  providerLabel?: string,
  defaultProvider: Provider = 'custom',
): ModelInfo[] {
  if (!Array.isArray(models) || models.length === 0) return []
  const seen = new Set<string>()
  const out: ModelInfo[] = []
  for (const m of models) {
    if (!m || typeof m.id !== 'string' || !m.id.trim()) continue
    const normalizedId = cleanModelId(m.id)
    if (seen.has(normalizedId)) continue
    seen.add(normalizedId)
    out.push({
      ...m,
      id: normalizedId,
      label: isRetiredGeminiModel(m.id)
        ? normalizedId
        : (m.label || normalizedId).replace(/^custom:/, ''),
      provider: m.provider || defaultProvider,
      endpointId: endpointId ?? m.endpointId,
      providerLabel: providerLabel || m.providerLabel,
    })
  }
  return out
}

function sanitizeEndpoint(raw: Partial<ConfiguredEndpoint>): ConfiguredEndpoint {
  const preset =
    getCloudPresetById(raw.presetId || '') ??
    detectPresetFromApiKey(raw.apiKey || '') ??
    detectPresetFromUrl(raw.baseUrl || '')
  const id = typeof raw.id === 'string' && raw.id ? raw.id : crypto.randomUUID()
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : preset?.name || (raw.kind === 'local' ? 'Local Server' : 'API Endpoint')
  const providerKey: Provider = preset?.providerKey ?? 'custom'

  return {
    id,
    name,
    presetId:
      typeof raw.presetId === 'string' && raw.presetId && raw.presetId !== 'auto'
        ? raw.presetId
        : preset?.id || (raw.kind === 'local' ? 'local' : 'custom-api'),
    kind: raw.kind === 'local' ? 'local' : 'api',
    protocol: raw.protocol ?? preset?.protocol ?? 'openai-compat',
    baseUrl: typeof raw.baseUrl === 'string' && raw.baseUrl ? raw.baseUrl : preset?.baseUrl || '',
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    online: raw.online,
    latencyMs: raw.latencyMs,
    error: raw.error,
    lastCheckedAt: raw.lastCheckedAt,
    models: sanitizeModelsList(raw.models, id, name, providerKey),
    hiddenModels: Array.isArray(raw.hiddenModels)
      ? raw.hiddenModels.map((h) => cleanModelId(h))
      : [],
    verifiedModels: Array.isArray(raw.verifiedModels)
      ? raw.verifiedModels.map((v) => cleanModelId(v))
      : undefined,
  }
}

function syncLegacyKeyFields(
  presetId: string,
  apiKey: string,
  baseUrl?: string,
  name?: string,
): Partial<APIKeyStore> {
  switch (presetId) {
    case 'google':
      return { googleKey: apiKey }
    case 'openrouter':
      return { openrouterKey: apiKey }
    case 'openai':
      return { openaiKey: apiKey }
    case 'anthropic':
      return { anthropicKey: apiKey }
    case 'xai':
      return { xaiKey: apiKey }
    case 'groq':
      return { groqKey: apiKey }
    default:
      return {
        customKey: apiKey,
        ...(baseUrl ? { customBaseUrl: baseUrl } : {}),
        ...(name ? { customName: name } : {}),
      }
  }
}

/**
 * Returns true when the user has at least one enabled API key or local server configured.
 */
export function hasConfiguredProvider(state: Pick<
  APIKeyStore,
  'endpoints' | 'googleKey' | 'openrouterKey' | 'openaiKey' | 'anthropicKey' | 'xaiKey' | 'groqKey' | 'customKey'
>): boolean {
  const endpoints = Array.isArray(state.endpoints) ? state.endpoints : []
  return Boolean(
    endpoints.some((ep) => ep?.enabled && ((ep.apiKey || '').trim().length > 0 || ep.kind === 'local')) ||
      state.googleKey ||
      state.openrouterKey ||
      state.openaiKey ||
      state.anthropicKey ||
      state.xaiKey ||
      state.groqKey ||
      state.customKey,
  )
}

/**
 * Deterministically resolves which connected endpoint should handle a given model ID.
 */
export function resolveEndpointForModel(
  modelId: string,
  storeState = useAPIKeyStore.getState(),
): ConfiguredEndpoint | undefined {
  const safeEndpoints = Array.isArray(storeState.endpoints) ? storeState.endpoints : []
  const enabledEndpoints = safeEndpoints.filter(
    (ep) => ep && ep.enabled && (ep.kind === 'local' || Boolean(ep.apiKey?.trim())),
  )
  if (enabledEndpoints.length === 0) return undefined

  const targetClean = cleanModelId(modelId)

  // 1. Exact model match inside an enabled endpoint's live model list
  const exactMatch = enabledEndpoints.find(
    (ep) =>
      Array.isArray(ep.models) &&
      ep.models.some((m) => m.id === modelId || cleanModelId(m.id) === targetClean),
  )
  if (exactMatch) return exactMatch

  // 2. Provider match if the model isn't in `ep.models` yet
  const inferredProvider = getProviderForModel(targetClean)
  const providerMatch = enabledEndpoints.find((ep) => {
    const preset = getCloudPresetById(ep.presetId)
    return ep.presetId === inferredProvider || preset?.providerKey === inferredProvider
  })
  if (providerMatch) return providerMatch

  // 3. Do not silently route a foreign model to an unrelated provider's endpoint.
  return undefined
}

export const useAPIKeyStore = create<APIKeyStore>()(
  persist(
    (set, get) => ({
      hydrated: false,
      provider: 'google',
      googleKey: '',
      openrouterKey: '',
      openaiKey: '',
      anthropicKey: '',
      xaiKey: '',
      groqKey: '',
      customKey: '',
      customBaseUrl: '',
      customName: 'Custom API',

      endpoints: [],
      discoveredModels: {},
      verifyStatus: {},
      favoriteModels: [],
      modelUsage: {},

      setHydrated: (hydrated) => set({ hydrated }),
      setProvider: (provider) => set({ provider }),
      setGoogleKey: (key) => set({ googleKey: key.trim() }),
      setOpenRouterKey: (key) => set({ openrouterKey: key.trim() }),
      setOpenAIKey: (key) => set({ openaiKey: key.trim() }),
      setAnthropicKey: (key) => set({ anthropicKey: key.trim() }),
      setXaiKey: (key) => set({ xaiKey: key.trim() }),
      setGroqKey: (key) => set({ groqKey: key.trim() }),
      setCustomKey: (key) => set({ customKey: key.trim() }),
      setCustomBaseUrl: (url) => set({ customBaseUrl: url.trim() }),
      setCustomName: (name) => set({ customName: name.trim() || 'Custom API' }),

      clearGoogleKey: () =>
        set((state) => ({
          googleKey: '',
          endpoints: (state.endpoints || []).filter((ep) => ep.presetId !== 'google'),
          discoveredModels: { ...state.discoveredModels, google: undefined },
          verifyStatus: { ...state.verifyStatus, google: undefined },
        })),
      clearOpenRouterKey: () =>
        set((state) => ({
          openrouterKey: '',
          endpoints: (state.endpoints || []).filter((ep) => ep.presetId !== 'openrouter'),
          discoveredModels: { ...state.discoveredModels, openrouter: undefined },
          verifyStatus: { ...state.verifyStatus, openrouter: undefined },
        })),
      clearOpenAIKey: () =>
        set((state) => ({
          openaiKey: '',
          endpoints: (state.endpoints || []).filter((ep) => ep.presetId !== 'openai'),
          discoveredModels: { ...state.discoveredModels, openai: undefined },
          verifyStatus: { ...state.verifyStatus, openai: undefined },
        })),
      clearAnthropicKey: () =>
        set((state) => ({
          anthropicKey: '',
          endpoints: (state.endpoints || []).filter((ep) => ep.presetId !== 'anthropic'),
          discoveredModels: { ...state.discoveredModels, anthropic: undefined },
          verifyStatus: { ...state.verifyStatus, anthropic: undefined },
        })),
      clearXaiKey: () =>
        set((state) => ({
          xaiKey: '',
          endpoints: (state.endpoints || []).filter((ep) => ep.presetId !== 'xai'),
          discoveredModels: { ...state.discoveredModels, xai: undefined },
          verifyStatus: { ...state.verifyStatus, xai: undefined },
        })),
      clearGroqKey: () =>
        set((state) => ({
          groqKey: '',
          endpoints: (state.endpoints || []).filter((ep) => ep.presetId !== 'groq'),
          discoveredModels: { ...state.discoveredModels, groq: undefined },
          verifyStatus: { ...state.verifyStatus, groq: undefined },
        })),
      clearCustomKey: () =>
        set((state) => ({
          customKey: '',
          customBaseUrl: '',
          discoveredModels: { ...state.discoveredModels, custom: undefined },
          verifyStatus: { ...state.verifyStatus, custom: undefined },
        })),

      upsertEndpoint: (input) => {
        const cleanUrl = (input.baseUrl || '').trim().replace(/\/+$/, '')
        const cleanKey = (input.apiKey || '').trim()
        const currentEndpoints = Array.isArray(get().endpoints) ? get().endpoints : []

        const existing = currentEndpoints.find(
          (ep) =>
            (input.id && ep.id === input.id) ||
            (cleanKey && ep.apiKey === cleanKey && ep.presetId === input.presetId) ||
            (input.kind === 'local' &&
              cleanUrl &&
              ep.kind === 'local' &&
              ep.baseUrl.toLowerCase() === cleanUrl.toLowerCase()),
        )

        const sameProviderCount = currentEndpoints.filter(
          (ep) => ep.presetId === input.presetId && ep.id !== existing?.id,
        ).length
        let baseName = (input.name || '').trim() || existing?.name || 'API Endpoint'
        if (
          sameProviderCount > 0 &&
          !existing &&
          cleanKey.length >= 8 &&
          !baseName.includes('••')
        ) {
          baseName = `${baseName} (••${cleanKey.slice(-4)})`
        }

        const record = sanitizeEndpoint({
          ...existing,
          ...input,
          id: existing?.id ?? input.id ?? crypto.randomUUID(),
          name: baseName,
          baseUrl: cleanUrl,
          apiKey: cleanKey,
          enabled: input.enabled ?? true,
          models:
            Array.isArray(input.models) && input.models.length > 0
              ? input.models
              : existing?.models ?? [],
          hiddenModels: Array.isArray(input.hiddenModels)
            ? input.hiddenModels
            : existing?.hiddenModels ?? [],
        })

        const legacySync = syncLegacyKeyFields(
          record.presetId,
          record.apiKey,
          record.baseUrl,
          record.name,
        )

        set((state) => {
          const list = Array.isArray(state.endpoints) ? state.endpoints : []
          const exists = list.some((ep) => ep.id === record.id)
          const nextEndpoints = exists
            ? list.map((ep) => (ep.id === record.id ? record : ep))
            : [record, ...list]
          return {
            ...legacySync,
            endpoints: nextEndpoints,
          }
        })

        return record
      },

      removeEndpoint: (endpointId) => {
        const list = Array.isArray(get().endpoints) ? get().endpoints : []
        const target = list.find((ep) => ep.id === endpointId)
        set((state) => {
          const nextEndpoints = (state.endpoints || []).filter((ep) => ep.id !== endpointId)
          const remainingForPreset = target
            ? nextEndpoints.find((ep) => ep.presetId === target.presetId && ep.enabled)
            : undefined
          const clearFields = target
            ? syncLegacyKeyFields(
                target.presetId,
                remainingForPreset?.apiKey || '',
                remainingForPreset?.baseUrl || '',
                remainingForPreset?.name || '',
              )
            : {}
          return {
            ...clearFields,
            endpoints: nextEndpoints,
          }
        })
      },

      toggleEndpointEnabled: (endpointId) => {
        set((state) => ({
          endpoints: (state.endpoints || []).map((ep) =>
            ep.id === endpointId ? { ...ep, enabled: !ep.enabled } : ep,
          ),
        }))
      },

      updateEndpointStatus: (endpointId, updates) => {
        set((state) => ({
          endpoints: (state.endpoints || []).map((ep) =>
            ep.id === endpointId
              ? sanitizeEndpoint({
                  ...ep,
                  ...updates,
                })
              : ep,
          ),
        }))
      },

      toggleEndpointModelHidden: (endpointId, modelId) => {
        const cleanId = cleanModelId(modelId)
        set((state) => ({
          endpoints: (state.endpoints || []).map((ep) => {
            if (ep.id !== endpointId) return ep
            const hidden = Array.isArray(ep.hiddenModels) ? ep.hiddenModels : []
            const isHidden = hidden.includes(cleanId)
            return {
              ...ep,
              hiddenModels: isHidden
                ? hidden.filter((id) => id !== cleanId)
                : [...hidden, cleanId],
            }
          }),
        }))
      },

      hideEndpointModel: (endpointId, modelId) => {
        const cleanId = cleanModelId(modelId)
        set((state) => ({
          endpoints: (state.endpoints || []).map((ep) => {
            if (ep.id !== endpointId) return ep
            const hidden = Array.isArray(ep.hiddenModels) ? ep.hiddenModels : []
            const nextVerified = Array.isArray(ep.verifiedModels)
              ? ep.verifiedModels.filter((id) => id !== cleanId)
              : undefined
            if (hidden.includes(cleanId) && nextVerified === ep.verifiedModels) return ep
            return {
              ...ep,
              hiddenModels: hidden.includes(cleanId) ? hidden : [...hidden, cleanId],
              verifiedModels: nextVerified,
            }
          }),
        }))
      },

      setEndpointVerifiedModels: (endpointId, modelIds) => {
        const cleaned = Array.from(new Set(modelIds.map((id) => cleanModelId(id)).filter(Boolean)))
        set((state) => ({
          endpoints: (state.endpoints || []).map((ep) =>
            ep.id === endpointId ? { ...ep, verifiedModels: cleaned } : ep,
          ),
        }))
      },

      setAllEndpointModelsHidden: (endpointId, hideAll) => {
        set((state) => ({
          endpoints: (state.endpoints || []).map((ep) => {
            if (ep.id !== endpointId) return ep
            const models = Array.isArray(ep.models) ? ep.models : []
            return {
              ...ep,
              hiddenModels: hideAll ? models.map((m) => m.id) : [],
            }
          }),
        }))
      },

      setDiscoveredModels: (provider, models) =>
        set((state) => ({
          discoveredModels: {
            ...state.discoveredModels,
            [provider]: sanitizeModelsList(models, undefined, undefined, provider),
          },
        })),

      setVerifyStatus: (provider, status) =>
        set((state) => ({
          verifyStatus: { ...state.verifyStatus, [provider]: status },
        })),

      toggleFavoriteModel: (modelId) => {
        const cleanId = cleanModelId(modelId)
        set((state) => {
          const favs = Array.isArray(state.favoriteModels) ? state.favoriteModels : []
          const exists = favs.includes(cleanId)
          return {
            favoriteModels: exists
              ? favs.filter((id) => id !== cleanId)
              : [...favs, cleanId],
          }
        })
      },

      recordModelUsage: (modelId) => {
        const cleanId = cleanModelId(modelId)
        set((state) => {
          const usage = state.modelUsage ?? {}
          const prev = usage[cleanId] ?? { count: 0, lastUsed: 0 }
          return {
            modelUsage: {
              ...usage,
              [cleanId]: {
                count: prev.count + 1,
                lastUsed: Date.now(),
              },
            },
          }
        })
      },

      get apiKey() {
        const state = get()
        switch (state.provider) {
          case 'google': return state.googleKey
          case 'openrouter': return state.openrouterKey
          case 'openai': return state.openaiKey
          case 'anthropic': return state.anthropicKey
          case 'xai': return state.xaiKey
          case 'groq': return state.groqKey
          case 'custom': return state.customKey
          default: return ''
        }
      },

      setApiKey: (key) => {
        const { provider } = get()
        switch (provider) {
          case 'google': return set({ googleKey: key.trim() })
          case 'openrouter': return set({ openrouterKey: key.trim() })
          case 'openai': return set({ openaiKey: key.trim() })
          case 'anthropic': return set({ anthropicKey: key.trim() })
          case 'xai': return set({ xaiKey: key.trim() })
          case 'groq': return set({ groqKey: key.trim() })
          case 'custom': return set({ customKey: key.trim() })
        }
      },

      clearApiKey: () => {
        const { provider } = get()
        switch (provider) {
          case 'google': return set({ googleKey: '' })
          case 'openrouter': return set({ openrouterKey: '' })
          case 'openai': return set({ openaiKey: '' })
          case 'anthropic': return set({ anthropicKey: '' })
          case 'xai': return set({ xaiKey: '' })
          case 'groq': return set({ groqKey: '' })
          case 'custom': return set({ customKey: '' })
        }
      },
    }),
    {
      name: 'holocron-api-keys',
      storage: createJSONStorage(() => fastKeyStorage),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState as Partial<APIKeyStore>) || {}
        const rawEndpoints = Array.isArray(persisted.endpoints)
          ? persisted.endpoints.map(sanitizeEndpoint)
          : []

        const legacyPairs: Array<{ presetId: string; key?: string }> = [
          { presetId: 'google', key: persisted.googleKey },
          { presetId: 'openai', key: persisted.openaiKey },
          { presetId: 'anthropic', key: persisted.anthropicKey },
          { presetId: 'openrouter', key: persisted.openrouterKey },
          { presetId: 'groq', key: persisted.groqKey },
          { presetId: 'xai', key: persisted.xaiKey },
        ]

        for (const item of legacyPairs) {
          if (item.key && !rawEndpoints.some((ep) => ep.presetId === item.presetId)) {
            const preset = getCloudPresetById(item.presetId) ?? CLOUD_PROVIDER_PRESETS[0]
            rawEndpoints.push(
              sanitizeEndpoint({
                id: `ep-${preset.id}`,
                name: preset.name,
                presetId: preset.id,
                kind: 'api',
                protocol: preset.protocol,
                baseUrl: preset.baseUrl,
                apiKey: item.key,
                enabled: true,
                models: persisted.discoveredModels?.[preset.providerKey] ?? [],
                hiddenModels: [],
              }),
            )
          }
        }

        return {
          ...currentState,
          ...persisted,
          hydrated: true,
          endpoints: rawEndpoints,
          discoveredModels: persisted.discoveredModels ?? {},
          verifyStatus: persisted.verifyStatus ?? {},
          favoriteModels: Array.isArray(persisted.favoriteModels) ? persisted.favoriteModels : [],
          modelUsage: persisted.modelUsage ?? {},
        }
      },
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true)
      },
    },
  ),
)
