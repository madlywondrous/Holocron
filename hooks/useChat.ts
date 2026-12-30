import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useChat as useVercelChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { getMessageText, type ChatAttachment, type ChatMessage, type MessageBranchVersion } from '@/lib/chat'
import {
  DEFAULT_MODEL,
  getDefaultModelForProvider,
  getProviderForModel,
  isRetiredGeminiModel,
  upgradeDeprecatedModelId,
  type ModelInfo,
  type Provider,
} from '@/lib/models'
import {
  resolveEndpointForModel,
  useAPIKeyStore,
} from '@/lib/api-key-store'
import { getCloudPresetById } from '@/lib/providers-catalog'
import {
  compactMessagesForContext,
  extractCandidateFactsFromText,
  getRelevantMemories,
  getRelevantRagChunks,
  parseInlineMemoryCommand,
  useMemoryStore,
} from '@/lib/memory-store'
import { useChatStore, type ChatTabSettings } from '@/lib/store'
import { apiFetch, IS_DESKTOP_EXPORT } from '@/lib/api-url'
import { createDesktopChatTransport } from '@/lib/desktop-chat-transport'

// Track which endpoints have already been auto-verified during this browser session
const autoVerifiedEndpointsSession = new Set<string>()

function getDirectKeyForProvider(provider: Provider, storeState = useAPIKeyStore.getState()): string {
  switch (provider) {
    case 'google': return storeState.googleKey || ''
    case 'openrouter': return storeState.openrouterKey || ''
    case 'openai': return storeState.openaiKey || ''
    case 'anthropic': return storeState.anthropicKey || ''
    case 'xai': return storeState.xaiKey || ''
    case 'groq': return storeState.groqKey || ''
    case 'custom': return storeState.customKey || ''
  }
}

function getKeyForProvider(provider: Provider, storeState = useAPIKeyStore.getState()): string {
  const safeEndpoints = Array.isArray(storeState.endpoints) ? storeState.endpoints : []
  const matchingEndpoint = safeEndpoints.find(
    (ep) =>
      ep.enabled &&
      (ep.presetId === provider ||
        getCloudPresetById(ep.presetId)?.providerKey === provider ||
        (provider === 'custom' &&
          (ep.kind === 'local' ||
            !['google', 'openai', 'anthropic', 'openrouter', 'groq', 'xai'].includes(ep.presetId)))),
  )
  if (matchingEndpoint && (matchingEndpoint.apiKey?.trim() || matchingEndpoint.kind === 'local')) {
    return matchingEndpoint.apiKey?.trim() || (matchingEndpoint.kind === 'local' ? 'local-endpoint' : '')
  }

  return getDirectKeyForProvider(provider, storeState)
}

function requireProviderKey(model: string, setShowSettings: (show: boolean) => void): boolean {
  const storeState = useAPIKeyStore.getState()
  const matchedEp = resolveEndpointForModel(model, storeState)
  if (matchedEp && (matchedEp.apiKey?.trim().length > 0 || matchedEp.kind === 'local')) {
    return true
  }

  const tabModelProvider = getProviderForModel(model)
  const key = getKeyForProvider(tabModelProvider, storeState)

  if (!key) {
    storeState.setProvider(tabModelProvider)
    setShowSettings(true)
    return false
  }

  return true
}

export function useChat(sessionId: string, tabId: string) {
  const { sessions, updateTab, renameTab, setShowSettings } = useChatStore()
  const provider = useAPIKeyStore((state) => state.provider)
  const rawEndpoints = useAPIKeyStore((state) => state.endpoints)
  const googleKey = useAPIKeyStore((state) => state.googleKey)
  const openrouterKey = useAPIKeyStore((state) => state.openrouterKey)
  const openaiKey = useAPIKeyStore((state) => state.openaiKey)
  const anthropicKey = useAPIKeyStore((state) => state.anthropicKey)
  const xaiKey = useAPIKeyStore((state) => state.xaiKey)
  const groqKey = useAPIKeyStore((state) => state.groqKey)
  const customKey = useAPIKeyStore((state) => state.customKey)
  const discoveredModels = useAPIKeyStore((state) => state.discoveredModels)
  const rawFavoriteModels = useAPIKeyStore((state) => state.favoriteModels)
  const modelUsage = useAPIKeyStore((state) => state.modelUsage)

  const endpoints = useMemo(
    () => (Array.isArray(rawEndpoints) ? rawEndpoints : []),
    [rawEndpoints],
  )
  const favoriteModels = useMemo(
    () => (Array.isArray(rawFavoriteModels) ? rawFavoriteModels : []),
    [rawFavoriteModels],
  )

  const prevFingerprintRef = useRef<string>('')
  const autoTitlePlaceholderRef = useRef<string | null>(null)
  const autoTitleTriggeredRef = useRef<boolean>(false)
  const latestMessagesRef = useRef<ChatMessage[]>([])
  const pendingBranchRef = useRef<{
    userMessageId: string | null
    previousVersions: MessageBranchVersion[]
  } | null>(null)
  const lastSentDraftRef = useRef<{ text: string; attachments: ChatAttachment[] } | null>(null)
  const [restoredDraft, setRestoredDraft] = useState<{
    id: number
    text: string
    attachments: ChatAttachment[]
  } | null>(null)

  const clearRestoredDraft = useCallback(() => {
    setRestoredDraft(null)
  }, [])

  const session = useMemo(
    () => sessions.find((currentSession) => currentSession.id === sessionId),
    [sessions, sessionId],
  )

  const tab = useMemo(
    () => session?.tabs.find((currentTab) => currentTab.id === tabId),
    [session, tabId],
  )

  const transport = useMemo(() => {
    const prepareRequest = ({
      messages: outgoingMessages,
      body: extraBody,
      headers: extraHeaders,
    }: {
      messages: ChatMessage[]
      body?: object
      headers?: HeadersInit
    }) => {
          const store = useAPIKeyStore.getState()
          const currentSession = useChatStore.getState().sessions.find(
            (candidateSession) => candidateSession.id === sessionId,
          )
          const currentTab = currentSession?.tabs.find((candidateTab) => candidateTab.id === tabId)
          let model = upgradeDeprecatedModelId(currentTab?.model ?? DEFAULT_MODEL)

          const matchedEndpoint = resolveEndpointForModel(model, store)

          // If the tab's model is not in the matched endpoint's live model list (e.g. tab had a default
          // model from another provider), align it to the endpoint's top model automatically
          if (
            matchedEndpoint &&
            Array.isArray(matchedEndpoint.models) &&
            matchedEndpoint.models.length > 0 &&
            !matchedEndpoint.models.some(
              (m) =>
                m.id === model ||
                m.id.replace(/^custom:/, '') === model.replace(/^custom:/, ''),
            )
          ) {
            model = matchedEndpoint.models[0].id
          }

          const preset = matchedEndpoint ? getCloudPresetById(matchedEndpoint.presetId) : undefined
          const resolvedProvider: Provider =
            preset?.providerKey ??
            (matchedEndpoint?.presetId === 'google'
              ? 'google'
              : matchedEndpoint?.presetId === 'openai'
                ? 'openai'
                : matchedEndpoint?.presetId === 'anthropic'
                  ? 'anthropic'
                  : matchedEndpoint?.presetId === 'openrouter'
                    ? 'openrouter'
                    : matchedEndpoint?.presetId === 'groq'
                      ? 'groq'
                      : matchedEndpoint?.presetId === 'xai'
                        ? 'xai'
                        : matchedEndpoint
                          ? 'custom'
                          : getProviderForModel(model))

          const resolvedProtocol =
            matchedEndpoint?.protocol ??
            preset?.protocol ??
            (resolvedProvider === 'google'
              ? 'google'
              : resolvedProvider === 'anthropic'
                ? 'anthropic'
                : resolvedProvider === 'openai'
                  ? 'openai'
                  : 'openai-compat')

          const resolvedApiKey =
            matchedEndpoint?.apiKey?.trim() || getKeyForProvider(resolvedProvider, store)
          const resolvedBaseUrl =
            matchedEndpoint?.baseUrl?.trim() ||
            preset?.baseUrl ||
            (resolvedProvider === 'custom' ? store.customBaseUrl : '')

          const headers = new Headers(extraHeaders)
          if (resolvedProtocol) headers.set('X-Endpoint-Protocol', resolvedProtocol)
          if (matchedEndpoint?.presetId) headers.set('X-Endpoint-Preset', matchedEndpoint.presetId)
          if (resolvedBaseUrl) headers.set('X-Custom-Base-URL', resolvedBaseUrl)
          if (resolvedApiKey) headers.set('X-Custom-API-Key', resolvedApiKey)

          switch (resolvedProvider) {
            case 'google':
              if (resolvedApiKey) headers.set('X-Google-API-Key', resolvedApiKey)
              break
            case 'openrouter':
              if (resolvedApiKey) headers.set('X-OpenRouter-API-Key', resolvedApiKey)
              break
            case 'openai':
              if (resolvedApiKey) headers.set('X-OpenAI-API-Key', resolvedApiKey)
              break
            case 'anthropic':
              if (resolvedApiKey) headers.set('X-Anthropic-API-Key', resolvedApiKey)
              break
            case 'xai':
              if (resolvedApiKey) headers.set('X-xAI-API-Key', resolvedApiKey)
              break
            case 'groq':
              if (resolvedApiKey) headers.set('X-Groq-API-Key', resolvedApiKey)
              break
          }

          const memState = useMemoryStore.getState()
          const lastUserMsg = [...outgoingMessages].reverse().find((m) => m.role === 'user')
          const queryText = lastUserMsg ? getMessageText(lastUserMsg) : ''

          let matchedMemories: string[] = []
          if (memState.memoryEnabled && queryText) {
            const relevant = getRelevantMemories(queryText, memState.memories)
            matchedMemories = relevant.map((m) => m.text)
            if (relevant.length > 0) {
              memState.incrementMemoryUses(relevant.map((m) => m.id))
            }
          }

          const matchedRagChunks =
            memState.ragEnabled && queryText
              ? getRelevantRagChunks(queryText, memState.ragDocuments, 4)
              : []

          const globalDefaults = useChatStore.getState().defaultSettings
          const effectiveSystemPrompt =
            currentTab?.settings?.systemPrompt ??
            (globalDefaults?.systemPrompt?.trim() ? globalDefaults.systemPrompt.trim() : undefined)
          const effectiveTemperature =
            typeof currentTab?.settings?.temperature === 'number'
              ? currentTab.settings.temperature
              : globalDefaults?.temperature

          return {
            headers,
            body: {
              ...extraBody,
              messages: outgoingMessages,
              model: model.replace(/^custom:/, ''),
              provider: resolvedProvider,
              protocol: resolvedProtocol,
              presetId: matchedEndpoint?.presetId || resolvedProvider,
              apiKey: resolvedApiKey,
              baseUrl: resolvedBaseUrl,
              sessionId,
              memories: matchedMemories,
              ragChunks: matchedRagChunks,
              memoryEnabled: memState.memoryEnabled,
              ragEnabled: memState.ragEnabled,
              contextCompactionEnabled: memState.contextCompactionEnabled,
              contextThresholdPercent: memState.contextThresholdPercent,
              systemPrompt: effectiveSystemPrompt,
              temperature: effectiveTemperature,
              maxTokens: currentTab?.settings?.maxTokens,
              thinkingEnabled: currentTab?.settings?.thinkingEnabled,
            },
          }
    }

    if (IS_DESKTOP_EXPORT) {
      return createDesktopChatTransport(prepareRequest)
    }

    return new DefaultChatTransport<ChatMessage>({
      api: '/api/chat',
      prepareSendMessagesRequest: prepareRequest,
    })
  }, [sessionId, tabId])

  const {
    messages,
    sendMessage: sendChatMessage,
    regenerate,
    setMessages,
    status,
    stop,
    error,
    clearError,
  } = useVercelChat<ChatMessage>({
    id: tabId,
    messages: tab?.messages ?? [],
    transport,
    experimental_throttle: 50,
  })

  const prevStatusRef = useRef<string>(status)

  // Trigger one tiny background LLM call to generate a concise title after the first reply completes
  useEffect(() => {
    const prevStatus = prevStatusRef.current
    prevStatusRef.current = status

    if (
      (prevStatus === 'streaming' || prevStatus === 'submitted') &&
      status === 'ready' &&
      pendingBranchRef.current
    ) {
      const pending = pendingBranchRef.current
      pendingBranchRef.current = null
      setMessages((currentMessages) => {
        let targetIdx = -1
        if (pending.userMessageId) {
          const userIdx = currentMessages.findIndex((m) => m.id === pending.userMessageId)
          if (userIdx !== -1 && userIdx + 1 < currentMessages.length && currentMessages[userIdx + 1].role === 'assistant') {
            targetIdx = userIdx + 1
          }
        }
        if (targetIdx === -1) {
          for (let i = currentMessages.length - 1; i >= 0; i--) {
            if (currentMessages[i].role === 'assistant') {
              targetIdx = i
              break
            }
          }
        }
        if (targetIdx === -1) return currentMessages
        const target = currentMessages[targetIdx]
        const newVersion: MessageBranchVersion = {
          parts: target.parts,
          createdAt: target.metadata?.createdAt,
          model: target.metadata?.model,
          usage: target.metadata?.usage,
        }
        const mergedVersions = [...pending.previousVersions, newVersion]
        const updated = [...currentMessages]
        updated[targetIdx] = {
          ...target,
          metadata: {
            ...target.metadata,
            versions: mergedVersions,
            activeVersionIndex: mergedVersions.length - 1,
          },
        }
        return updated
      })
    }

    if (
      (prevStatus !== 'streaming' && prevStatus !== 'submitted') ||
      status !== 'ready' ||
      autoTitleTriggeredRef.current ||
      !autoTitlePlaceholderRef.current
    ) {
      return
    }

    const firstUser = messages.find((m) => m.role === 'user')
    const firstAssistant = messages.find((m) => m.role === 'assistant')
    const userText = firstUser ? getMessageText(firstUser).trim() : ''
    const assistantText = firstAssistant ? getMessageText(firstAssistant).trim() : ''
    if (!userText) return

    const placeholder = autoTitlePlaceholderRef.current
    const currentTab = useChatStore
      .getState()
      .sessions.find((s) => s.id === sessionId)
      ?.tabs.find((t) => t.id === tabId)
    if (!currentTab || currentTab.name !== placeholder) {
      autoTitleTriggeredRef.current = true
      return
    }

    autoTitleTriggeredRef.current = true
    const keyStore = useAPIKeyStore.getState()
    const ep = resolveEndpointForModel(currentTab.model, keyStore)
    const preset = ep ? getCloudPresetById(ep.presetId) : undefined
    const titleProvider = preset?.providerKey ?? getProviderForModel(currentTab.model)
    const titleApiKey = ep?.apiKey?.trim() || getKeyForProvider(titleProvider, keyStore)
    const titleBaseUrl = ep?.baseUrl?.trim() || preset?.baseUrl || ''

    apiFetch('/api/title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: titleProvider,
        model: currentTab.model,
        apiKey: titleApiKey,
        baseUrl: titleBaseUrl,
        userMessage: userText,
        assistantMessage: assistantText,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const nextTitle = typeof data?.title === 'string' ? data.title.trim() : ''
        if (!data?.ok || !nextTitle) return
        const latestTab = useChatStore
          .getState()
          .sessions.find((s) => s.id === sessionId)
          ?.tabs.find((t) => t.id === tabId)
        if (latestTab && latestTab.name === placeholder) {
          useChatStore.getState().renameTab(sessionId, tabId, nextTitle)
        }
      })
      .catch(() => {})
  }, [status, messages, sessionId, tabId, setMessages])

  const hasApiKey = Boolean(
    endpoints.some((ep) => ep.enabled && ((ep.apiKey || '').trim().length > 0 || ep.kind === 'local')) ||
      googleKey ||
      openrouterKey ||
      openaiKey ||
      anthropicKey ||
      xaiKey ||
      groqKey ||
      customKey,
  )

  const isLoading = status === 'submitted' || status === 'streaming'

  // Passive self-healing: auto-hide a model if chat fails with a permanent access/quota error
  useEffect(() => {
    const errMsg = (error?.message || '').toLowerCase()
    if (!errMsg || !tab?.model) return
    const isPermanent =
      errMsg.includes('no longer available') ||
      errMsg.includes('not found') ||
      errMsg.includes('not supported') ||
      errMsg.includes('does not have access') ||
      errMsg.includes('permission denied') ||
      errMsg.includes('limit: 0') ||
      errMsg.includes('http 403') ||
      errMsg.includes('http 404')
    if (!isPermanent) return
    const storeState = useAPIKeyStore.getState()
    const ep = resolveEndpointForModel(tab.model, storeState)
    if (ep) {
      storeState.hideEndpointModel(ep.id, tab.model)
    }
  }, [error, tab?.model])

  // Roll back failed prompts that produced no assistant text and restore them to the composer
  useEffect(() => {
    if (!error || status === 'submitted' || status === 'streaming') return
    const draft = lastSentDraftRef.current
    if (!draft) return

    const last = messages[messages.length - 1]
    const prev = messages[messages.length - 2]

    let rollbackCount = 0
    if (last?.role === 'assistant' && getMessageText(last).trim() === '' && prev?.role === 'user') {
      rollbackCount = 2
    } else if (last?.role === 'user') {
      rollbackCount = 1
    }

    lastSentDraftRef.current = null
    if (rollbackCount === 0) return

    const remaining = messages.slice(0, messages.length - rollbackCount)
    setMessages(remaining)
    setRestoredDraft({
      id: Date.now(),
      text: draft.text,
      attachments: draft.attachments,
    })

    if (remaining.length === 0 && autoTitlePlaceholderRef.current) {
      renameTab(sessionId, tabId, 'New Tab')
      autoTitlePlaceholderRef.current = null
      autoTitleTriggeredRef.current = false
    }
  }, [error, status, messages, setMessages, renameTab, sessionId, tabId])

  // Sync with Python backend on mount
  useEffect(() => {
    useMemoryStore.getState().syncWithBackend().catch(() => {})
  }, [])

  // Auto-discover exact live models for any saved API keys / endpoints that haven't been verified yet
  useEffect(() => {
    const keyStore = useAPIKeyStore.getState()
    const currentEndpoints = Array.isArray(keyStore.endpoints) ? keyStore.endpoints : []

    const legacyKeys: Array<{ presetId: string; key: string }> = [
      { presetId: 'google', key: googleKey },
      { presetId: 'openai', key: openaiKey },
      { presetId: 'anthropic', key: anthropicKey },
      { presetId: 'openrouter', key: openrouterKey },
      { presetId: 'groq', key: groqKey },
      { presetId: 'xai', key: xaiKey },
    ]

    for (const item of legacyKeys) {
      if (item.key && !currentEndpoints.some((ep) => ep.presetId === item.presetId && ep.apiKey === item.key)) {
        const preset = getCloudPresetById(item.presetId)
        if (preset) {
          keyStore.upsertEndpoint({
            name: preset.name,
            presetId: preset.id,
            kind: 'api',
            protocol: preset.protocol,
            baseUrl: preset.baseUrl,
            apiKey: item.key,
            enabled: true,
            models: [],
            hiddenModels: [],
          })
        }
      }
    }

    const updatedEndpoints = Array.isArray(useAPIKeyStore.getState().endpoints)
      ? useAPIKeyStore.getState().endpoints
      : []

    for (const ep of updatedEndpoints) {
      if (!ep.enabled) continue
      if (ep.kind !== 'local' && !ep.apiKey?.trim()) continue

      const hasRetired = Array.isArray(ep.models) && ep.models.some((m) => isRetiredGeminiModel(m.id))
      const needsProbe =
        !autoVerifiedEndpointsSession.has(ep.id) &&
        (!Array.isArray(ep.models) || ep.models.length === 0 || !ep.lastCheckedAt || hasRetired)

      if (!needsProbe) continue
      autoVerifiedEndpointsSession.add(ep.id)

      apiFetch('/api/models/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: getCloudPresetById(ep.presetId)?.providerKey ?? 'custom',
          presetId: ep.presetId,
          apiKey: ep.apiKey,
          baseUrl: ep.baseUrl,
          isLocal: ep.kind === 'local',
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data?.ok && Array.isArray(data.models) && data.models.length > 0) {
            useAPIKeyStore.getState().updateEndpointStatus(ep.id, {
              online: true,
              latencyMs: data.latencyMs,
              error: undefined,
              lastCheckedAt: new Date().toISOString(),
              models: data.models,
            })
            const preset = getCloudPresetById(data.presetId || ep.presetId)
            if (preset) {
              useAPIKeyStore.getState().setDiscoveredModels(preset.providerKey, data.models)
            }
          } else if (data && !data.ok) {
            useAPIKeyStore.getState().updateEndpointStatus(ep.id, {
              online: false,
              latencyMs: data.latencyMs,
              error: data.error,
              lastCheckedAt: new Date().toISOString(),
            })
          }
        })
        .catch(() => {})
    }
  }, [
    endpoints,
    googleKey,
    openaiKey,
    anthropicKey,
    openrouterKey,
    groqKey,
    xaiKey,
  ])

  const activeTabProvider = tab ? getProviderForModel(tab.model) : provider

  // Build available models from live discovered models of connected keys & local servers
  const models = useMemo(() => {
    const seen = new Set<string>()
    const collected: ModelInfo[] = []

    for (const ep of endpoints) {
      if (!ep.enabled) continue
      if (ep.kind !== 'local' && !ep.apiKey?.trim()) continue
      const hiddenSet = new Set(Array.isArray(ep.hiddenModels) ? ep.hiddenModels : [])
      const verifiedSet =
        ep.kind === 'api' && Array.isArray(ep.verifiedModels)
          ? new Set(ep.verifiedModels)
          : null
      const epModels = Array.isArray(ep.models) ? ep.models : []
      for (const m of epModels) {
        const cleanId = m?.id ? m.id.replace(/^custom:/, '') : ''
        if (!m || !cleanId || hiddenSet.has(m.id) || hiddenSet.has(cleanId)) continue
        if (verifiedSet && !verifiedSet.has(m.id) && !verifiedSet.has(cleanId)) continue
        if (!seen.has(cleanId)) {
          seen.add(cleanId)
          collected.push({
            ...m,
            id: cleanId,
            endpointId: ep.id,
            providerLabel: m.providerLabel || ep.name,
          })
        }
      }
    }

    // Include any discoveredModels for legacy provider keys if not already in endpoints
    const allProviders: Provider[] = ['google', 'openai', 'anthropic', 'openrouter', 'groq', 'xai', 'custom']
    const storeState = useAPIKeyStore.getState()
    for (const p of allProviders) {
      if (!getDirectKeyForProvider(p, storeState)) continue
      if (endpoints.some((ep) => ep.presetId === p && ep.models.length > 0)) continue
      const discovered = discoveredModels?.[p]
      if (Array.isArray(discovered) && discovered.length > 0) {
        for (const m of discovered) {
          if (m && m.id && !seen.has(m.id)) {
            seen.add(m.id)
            collected.push(m)
          }
        }
      }
    }

    const favSet = new Set(favoriteModels)
    const usageMap = modelUsage ?? {}
    return [...collected].sort((a, b) => {
      const aFav = favSet.has(a.id) ? 1 : 0
      const bFav = favSet.has(b.id) ? 1 : 0
      if (aFav !== bFav) return bFav - aFav

      const aUsage = usageMap[a.id]?.count ?? 0
      const bUsage = usageMap[b.id]?.count ?? 0
      if (aUsage !== bUsage) return bUsage - aUsage

      const aActive = a.provider === activeTabProvider ? 1 : 0
      const bActive = b.provider === activeTabProvider ? 1 : 0
      return bActive - aActive
    })
  }, [
    endpoints,
    activeTabProvider,
    discoveredModels,
    favoriteModels,
    modelUsage,
  ])

  // Ensure the active tab always uses a valid live model from the user's connected keys
  useEffect(() => {
    if (!tab || models.length === 0) return

    const cleanTabModel = tab.model.replace(/^custom:/, '')
    const currentModelExistsInLive = models.some(
      (m) => m.id === tab.model || m.id === cleanTabModel,
    )
    if (!currentModelExistsInLive || isRetiredGeminiModel(tab.model)) {
      const nextModel = models[0].id
      if (nextModel && nextModel !== tab.model) {
        updateTab(sessionId, tabId, { model: nextModel })
      }
    }
  }, [tab, models, sessionId, tabId, updateTab])

  // Sync messages (including streamed assistant content & finish usage telemetry) back to IndexedDB store
  useEffect(() => {
    if (!tab) {
      return
    }

    latestMessagesRef.current = messages
    const fingerprint = JSON.stringify(
      messages.map((m) => [m.id, m.role, m.parts, m.metadata]),
    )

    if (fingerprint === prevFingerprintRef.current) {
      return
    }

    if (status === 'streaming') {
      const timer = setTimeout(() => {
        prevFingerprintRef.current = fingerprint
        updateTab(sessionId, tabId, { messages: latestMessagesRef.current })
      }, 350)

      return () => clearTimeout(timer)
    }

    prevFingerprintRef.current = fingerprint
    updateTab(sessionId, tabId, { messages })
  }, [messages, status, sessionId, tab, tabId, updateTab])

  // Flush any unsaved streamed messages on unmount
  useEffect(() => {
    return () => {
      const currentMessages = latestMessagesRef.current
      const fingerprint = JSON.stringify(
        currentMessages.map((m) => [m.id, m.role, m.parts, m.metadata]),
      )
      if (fingerprint && fingerprint !== prevFingerprintRef.current) {
        prevFingerprintRef.current = fingerprint
        useChatStore.getState().updateTab(sessionId, tabId, { messages: currentMessages })
      }
    }
  }, [sessionId, tabId])

  const sendMessage = useCallback(
    async (content: string, attachments?: ChatAttachment[]) => {
      if (!tab) return
      const hasAttachments = Array.isArray(attachments) && attachments.length > 0
      const trimmedContent = content.trim()
      if (!trimmedContent && !hasAttachments) return

      let effectiveModel = tab.model
      if (models.length > 0 && !models.some((m) => m.id === effectiveModel)) {
        effectiveModel = models[0].id
        updateTab(sessionId, tabId, { model: effectiveModel })
      } else if (models.length === 0) {
        const ep = resolveEndpointForModel(effectiveModel)
        if (ep) {
          const preset = getCloudPresetById(ep.presetId)
          effectiveModel = getDefaultModelForProvider(preset?.providerKey ?? 'google')
        }
      }

      if (!requireProviderKey(effectiveModel, setShowSettings)) return

      clearError?.()

      const memState = useMemoryStore.getState()
      if (trimmedContent) {
        const inlineCmd = parseInlineMemoryCommand(trimmedContent)
        if (inlineCmd.isCommand && inlineCmd.extractedText) {
          memState.addMemory(inlineCmd.extractedText)
        } else if (memState.memoryEnabled) {
          const autoFacts = extractCandidateFactsFromText(trimmedContent)
          for (const fact of autoFacts) {
            memState.addMemory(fact.text, fact.category, 'auto')
          }
        }
      }

      if (tab.name === 'New Tab' && messages.length === 0) {
        const labelSource = trimmedContent || attachments?.[0]?.filename || 'New Chat'
        const placeholder = labelSource.slice(0, 30) + (labelSource.length > 30 ? '...' : '')
        autoTitlePlaceholderRef.current = placeholder
        autoTitleTriggeredRef.current = false
        renameTab(sessionId, tabId, placeholder)
      }

      useAPIKeyStore.getState().recordModelUsage(effectiveModel)

      if (memState.contextCompactionEnabled && messages.length > 6) {
        const compacted = compactMessagesForContext(
          messages,
          effectiveModel,
          memState.contextThresholdPercent,
        )
        if (compacted.wasCompacted) {
          setMessages(compacted.messages)
        }
      }

      const files = hasAttachments
        ? attachments!.map((att) => ({
            type: 'file' as const,
            mediaType: att.mediaType,
            filename: att.filename,
            url: att.url,
          }))
        : undefined

      lastSentDraftRef.current = {
        text: trimmedContent,
        attachments: hasAttachments ? [...attachments!] : [],
      }

      await sendChatMessage({
        text: trimmedContent || (hasAttachments ? 'Analyze the attached file(s).' : ''),
        ...(files ? { files } : {}),
        metadata: {
          createdAt: new Date().toISOString(),
        },
      })

      useMemoryStore.getState().syncWithBackend().catch(() => {})
    },
    [
      clearError,
      messages,
      models,
      renameTab,
      sendChatMessage,
      sessionId,
      setMessages,
      setShowSettings,
      tab,
      tabId,
      updateTab,
    ],
  )

  const regenerateResponse = useCallback(
    async (messageId?: string) => {
      if (!requireProviderKey(tab?.model ?? DEFAULT_MODEL, setShowSettings)) return
      clearError?.()

      const targetIdx = messageId
        ? messages.findIndex((m) => m.id === messageId)
        : (() => {
            for (let i = messages.length - 1; i >= 0; i--) {
              if (messages[i].role === 'assistant') return i
            }
            return -1
          })()

      if (targetIdx !== -1 && messages[targetIdx].role === 'assistant') {
        const target = messages[targetIdx]
        const existingVersions = Array.isArray(target.metadata?.versions)
          ? target.metadata.versions
          : []
        const snapshot: MessageBranchVersion = {
          parts: target.parts,
          createdAt: target.metadata?.createdAt,
          model: target.metadata?.model,
          usage: target.metadata?.usage,
        }
        const prevUserId =
          targetIdx > 0 && messages[targetIdx - 1].role === 'user'
            ? messages[targetIdx - 1].id
            : null
        pendingBranchRef.current = {
          userMessageId: prevUserId,
          previousVersions: existingVersions.length > 0 ? existingVersions : [snapshot],
        }
      } else {
        pendingBranchRef.current = null
      }

      await regenerate(messageId ? { messageId } : undefined)
    },
    [clearError, messages, regenerate, setShowSettings, tab?.model],
  )

  const switchMessageVersion = useCallback(
    (messageId: string, delta: number) => {
      setMessages((currentMessages) => {
        const idx = currentMessages.findIndex((m) => m.id === messageId)
        if (idx === -1) return currentMessages
        const msg = currentMessages[idx]
        const versions = msg.metadata?.versions
        if (!Array.isArray(versions) || versions.length < 2) return currentMessages

        const currentIdx =
          typeof msg.metadata?.activeVersionIndex === 'number'
            ? msg.metadata.activeVersionIndex
            : versions.length - 1
        const nextIdx = Math.max(0, Math.min(versions.length - 1, currentIdx + delta))
        if (nextIdx === currentIdx) return currentMessages

        const chosen = versions[nextIdx]
        const updated = [...currentMessages]
        updated[idx] = {
          ...msg,
          parts: chosen.parts,
          metadata: {
            ...msg.metadata,
            createdAt: chosen.createdAt ?? msg.metadata?.createdAt,
            model: chosen.model ?? msg.metadata?.model,
            usage: chosen.usage,
            versions,
            activeVersionIndex: nextIdx,
          },
        }
        return updated
      })
    },
    [setMessages],
  )

  const deleteTurn = useCallback(
    (messageIds: string[]) => {
      const idsToRemove = new Set(messageIds)
      setMessages((currentMessages) => currentMessages.filter((message) => !idsToRemove.has(message.id)))
    },
    [setMessages],
  )

  const editMessage = useCallback(
    async (messageId: string, newContent: string) => {
      if (!requireProviderKey(tab?.model ?? DEFAULT_MODEL, setShowSettings)) return

      const index = messages.findIndex((m) => m.id === messageId)
      if (index === -1) return

      clearError?.()

      await sendChatMessage({
        text: newContent,
        messageId,
        metadata: {
          createdAt: new Date().toISOString(),
        },
      })
    },
    [clearError, messages, sendChatMessage, setShowSettings, tab?.model],
  )

  const changeModel = useCallback(
    (model: string) => {
      if (!tab) {
        return
      }

      const cleanModel = model.replace(/^custom:/, '')
      const ep = resolveEndpointForModel(cleanModel)
      const preset = ep ? getCloudPresetById(ep.presetId) : undefined
      const modelProvider = preset?.providerKey ?? getProviderForModel(cleanModel)
      const currentProvider = useAPIKeyStore.getState().provider
      if (modelProvider !== currentProvider) {
        useAPIKeyStore.getState().setProvider(modelProvider)
      }

      updateTab(sessionId, tabId, { model: cleanModel })
    },
    [sessionId, tab, tabId, updateTab],
  )

  const updateTabSettings = useCallback(
    (updates: ChatTabSettings) => {
      if (!tab) return
      const next: ChatTabSettings = { ...tab.settings, ...updates }
      updateTab(sessionId, tabId, { settings: next })
    },
    [sessionId, tab, tabId, updateTab],
  )

  return {
    tab,
    messages,
    models,
    hasApiKey,
    isLoading,
    error: error?.message ?? null,
    restoredDraft,
    clearRestoredDraft,
    sendMessage,
    editMessage,
    regenerateResponse,
    switchMessageVersion,
    deleteTurn,
    changeModel,
    updateTabSettings,
    stop,
  }
}
