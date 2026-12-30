'use client'

import { useEffect, useState, useMemo, useRef } from 'react'
import { useTheme } from 'next-themes'
import {
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Contrast,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  Info,
  Key,
  Keyboard,
  Moon,
  Palette,
  Pencil,
  Search,
  Server,
  Sun,
  Upload,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { HolocronLogo } from '@/components/ui/holocron-logo'
import { Input } from '@/components/ui/input'
import { getTemperatureColor, TemperatureBar } from '@/components/ui/temperature-bar'
import { EndpointRowCard } from '@/components/chat/settings/EndpointRowCard'
import { useAPIKeyStore, type ConfiguredEndpoint } from '@/lib/api-key-store'
import type { ModelInfo } from '@/lib/models'
import {
  CLOUD_PROVIDER_PRESETS,
  detectPresetFromApiKey,
  detectPresetFromUrl,
  getCloudPresetById,
} from '@/lib/providers-catalog'
import { useMemoryStore, type MemoryCategory } from '@/lib/memory-store'
import { exportSessionsAsJson, parseImportedSessionsJson } from '@/lib/chat-export'
import { useThemePreset } from '@/components/providers'
import { THEME_PRESETS } from '@/lib/theme-presets'
import { cn } from '@/lib/utils'
import { useChatStore } from '@/lib/store'
import { apiUrl } from '@/lib/api-url'
import {
  DEFAULT_SHORTCUTS,
  eventToShortcutBinding,
  formatShortcut,
  SHORTCUT_DEFINITIONS,
  shortcutSignature,
  useShortcutsStore,
  type ShortcutActionId,
} from '@/lib/shortcuts-store'

type SettingsSection = 'keys' | 'local' | 'memory' | 'appearance' | 'shortcuts' | 'data' | 'about'

function ToggleRow({
  title,
  description,
  checked,
  onToggle,
}: {
  title: string
  description: string
  checked: boolean
  onToggle: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <div className="text-sm font-medium text-foreground">{title}</div>
        <div className="text-xs text-muted-foreground">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
          checked
            ? 'border-foreground bg-foreground'
            : 'border-border bg-muted',
        )}
      >
        <span
          className={cn(
            'inline-block h-3.5 w-3.5 rounded-full bg-background transition-transform',
            checked ? 'translate-x-4' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  )
}

export function SettingsView() {
  const store = useAPIKeyStore()
  const {
    endpoints: rawEndpoints,
    favoriteModels: rawFavoriteModels,
    upsertEndpoint,
    removeEndpoint,
    toggleEndpointEnabled,
    updateEndpointStatus,
    toggleEndpointModelHidden,
    hideEndpointModel,
    setEndpointVerifiedModels,
    setAllEndpointModelsHidden,
    setDiscoveredModels,
    setVerifyStatus,
    toggleFavoriteModel,
  } = store

  const endpoints = useMemo(
    () => (Array.isArray(rawEndpoints) ? rawEndpoints : []),
    [rawEndpoints],
  )
  const favoriteModels = useMemo(
    () => (Array.isArray(rawFavoriteModels) ? rawFavoriteModels : []),
    [rawFavoriteModels],
  )

  const showSettings = useChatStore((s) => s.showSettings)
  const settingsSection = useChatStore((s) => s.settingsSection)
  const setShowSettings = useChatStore((s) => s.setShowSettings)
  const sessions = useChatStore((s) => s.sessions)
  const replaceSessions = useChatStore((s) => s.replaceSessions)
  const backendSynced = useChatStore((s) => s.backendSynced)
  const defaultSettings = useChatStore((s) => s.defaultSettings)
  const setDefaultSettings = useChatStore((s) => s.setDefaultSettings)
  const importFileRef = useRef<HTMLInputElement>(null)
  const [dataFeedback, setDataFeedback] = useState<string | null>(null)
  const [copiedAboutInfo, setCopiedAboutInfo] = useState(false)
  const shortcutBindings = useShortcutsStore((s) => s.bindings)
  const setShortcutBinding = useShortcutsStore((s) => s.setBinding)
  const resetShortcutBinding = useShortcutsStore((s) => s.resetBinding)
  const resetAllShortcuts = useShortcutsStore((s) => s.resetAll)
  const [recordingShortcutId, setRecordingShortcutId] = useState<ShortcutActionId | null>(null)
  const [shortcutHint, setShortcutHint] = useState<string | null>(null)

  useEffect(() => {
    if (!recordingShortcutId) return
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRecordingShortcutId(null)
        setShortcutHint(null)
        return
      }
      const next = eventToShortcutBinding(e)
      if (!next) {
        setShortcutHint('Include a modifier (⌘ / ⌥ / ⇧), Esc, or an F-key.')
        return
      }
      setShortcutBinding(recordingShortcutId, next)
      setRecordingShortcutId(null)
      setShortcutHint(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recordingShortcutId, setShortcutBinding])

  const {
    memories: rawMemories,
    ragDocuments: rawRagDocuments,
    memoryEnabled,
    ragEnabled,
    contextCompactionEnabled,
    contextThresholdPercent,
    backendOnline,
    addMemory,
    updateMemory,
    removeMemory,
    clearMemories,
    tidyMemories,
    addRagDocument,
    removeRagDocument,
    clearRagDocuments,
    setMemoryEnabled,
    setRagEnabled,
    setContextCompactionEnabled,
    setContextThresholdPercent,
    syncWithBackend,
  } = useMemoryStore()

  const memories = useMemo(
    () => (Array.isArray(rawMemories) ? rawMemories : []),
    [rawMemories],
  )
  const ragDocuments = useMemo(
    () => (Array.isArray(rawRagDocuments) ? rawRagDocuments : []),
    [rawRagDocuments],
  )

  const [activeSection, setActiveSection] = useState<SettingsSection>('appearance')
  const [settingsSearch, setSettingsSearch] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const { theme, resolvedTheme, setTheme } = useTheme()
  const { preset: themePreset, setPreset: setThemePreset } = useThemePreset()

  // API Key form state
  const [selectedPresetId, setSelectedPresetId] = useState<string>('auto')
  const [apiBaseUrl, setApiBaseUrl] = useState<string>('')
  const [apiCustomLabel, setApiCustomLabel] = useState<string>('')
  const [apiKeyInput, setApiKeyInput] = useState<string>('')
  const [showKey, setShowKey] = useState(false)
  const [isAddingApi, setIsAddingApi] = useState(false)
  const [apiFeedback, setApiFeedback] = useState<{
    type: 'success' | 'error' | 'info'
    text: string
  } | null>(null)

  // Local server form state
  const [localUrl, setLocalUrl] = useState<string>('http://localhost:11434/v1')
  const [localName, setLocalName] = useState<string>('Ollama')
  const [localApiKey, setLocalApiKey] = useState<string>('')
  const [showLocalAdvanced, setShowLocalAdvanced] = useState(false)
  const [isTestingLocal, setIsTestingLocal] = useState(false)
  const [localFeedback, setLocalFeedback] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  // Endpoint drawer & probe state
  const [expandedEndpointIds, setExpandedEndpointIds] = useState<Record<string, boolean>>({})
  const [endpointModelSearch, setEndpointModelSearch] = useState<Record<string, string>>({})
  const [refreshingEndpointId, setRefreshingEndpointId] = useState<string | null>(null)
  const [probingEndpointId, setProbingEndpointId] = useState<string | null>(null)
  const [probeSummary, setProbeSummary] = useState<Record<string, string>>({})

  // Memory & RAG form state
  const [newMemoryText, setNewMemoryText] = useState('')
  const [newMemoryCategory, setNewMemoryCategory] = useState<MemoryCategory>('fact')
  const [memorySearch, setMemorySearch] = useState('')
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null)
  const [editingMemoryText, setEditingMemoryText] = useState('')
  const [tidyFeedback, setTidyFeedback] = useState<string | null>(null)
  const [ragDocTitle, setRagDocTitle] = useState('')
  const [ragDocContent, setRagDocContent] = useState('')
  const [ragFeedback, setRagFeedback] = useState<string | null>(null)
  const [confirmClearMemories, setConfirmClearMemories] = useState(false)
  const [confirmClearRag, setConfirmClearRag] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const selectedPreset = useMemo(
    () => getCloudPresetById(selectedPresetId),
    [selectedPresetId],
  )

  useEffect(() => {
    if (!showSettings) {
      setSettingsSearch('')
      return
    }
    if (settingsSection) {
      setActiveSection(settingsSection)
    }
    syncWithBackend().catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettings])

  // Keyboard navigation inside Settings: ⌘F focuses search, ↑/↓ cycle visible tabs, Esc clears search or closes
  useEffect(() => {
    if (!showSettings) return

    const SECTION_ORDER: Array<{ id: SettingsSection; label: string; group: string; keywords: string }> = [
      { id: 'appearance', label: 'Appearance', group: 'General', keywords: 'theme dark light system mode color palette appearance ui' },
      { id: 'shortcuts', label: 'Shortcuts', group: 'General', keywords: 'keyboard shortcuts hotkeys keybindings rebind cmd' },
      { id: 'keys', label: 'API Keys', group: 'Models & AI', keywords: 'api keys cloud providers openai anthropic gemini groq openrouter mistral models' },
      { id: 'local', label: 'Local Models', group: 'Models & AI', keywords: 'local models ollama lm studio vllm llama server endpoint offline' },
      { id: 'memory', label: 'Memory & Context', group: 'Models & AI', keywords: 'memory knowledge base rag documents context compaction threshold' },
      { id: 'data', label: 'Data', group: 'System', keywords: 'data backup export import json sqlite history defaults temperature system prompt' },
      { id: 'about', label: 'About', group: 'System', keywords: 'about version holocron info' },
    ]

    const onKeyDown = (e: KeyboardEvent) => {
      if (recordingShortcutId) return

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
        return
      }

      if (e.key === 'Escape' && !confirmClearMemories && !confirmClearRag) {
        if (settingsSearch.trim()) {
          e.preventDefault()
          setSettingsSearch('')
          return
        }
        setShowSettings(false)
        return
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const active = document.activeElement
        const inSearch = active === searchInputRef.current
        const inEditable =
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          active instanceof HTMLSelectElement ||
          (active instanceof HTMLElement && active.isContentEditable)
        if (inEditable && !inSearch) return

        const q = settingsSearch.trim().toLowerCase()
        const visible = q
          ? SECTION_ORDER.filter(
              (item) =>
                item.label.toLowerCase().includes(q) ||
                item.group.toLowerCase().includes(q) ||
                item.keywords.includes(q),
            )
          : SECTION_ORDER
        if (visible.length === 0) return

        e.preventDefault()
        const idx = visible.findIndex((item) => item.id === activeSection)
        const delta = e.key === 'ArrowDown' ? 1 : -1
        const nextIdx = idx === -1 ? 0 : (idx + delta + visible.length) % visible.length
        setActiveSection(visible[nextIdx].id)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    showSettings,
    settingsSearch,
    activeSection,
    confirmClearMemories,
    confirmClearRag,
    recordingShortcutId,
    setShowSettings,
  ])

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId)
    setApiFeedback(null)
    if (presetId === 'auto') {
      setApiBaseUrl('')
      setApiCustomLabel('')
      return
    }
    const preset = getCloudPresetById(presetId)
    if (!preset) return
    setApiBaseUrl(preset.baseUrl)
    setApiCustomLabel(preset.id === 'custom-api' ? '' : preset.name)
  }

  const handleApiKeyInputChange = (rawVal: string) => {
    setApiKeyInput(rawVal)
    setApiFeedback(null)
    const detected = detectPresetFromApiKey(rawVal)
    if (detected) {
      setSelectedPresetId(detected.id)
      setApiBaseUrl(detected.baseUrl)
      setApiCustomLabel(detected.name)
    } else if (!rawVal.trim() && selectedPresetId !== 'custom-api') {
      setSelectedPresetId('auto')
    }
  }

  const alignActiveTabModel = (preferredModelId: string) => {
    if (!preferredModelId) return
    const chatState = useChatStore.getState()
    const activeSession = chatState.sessions.find((s) => s.id === chatState.activeSessionId)
    const activeTab = activeSession?.tabs.find((t) => t.id === activeSession.activeTabId)
    if (activeSession && activeTab) {
      chatState.updateTab(activeSession.id, activeTab.id, {
        model: preferredModelId.replace(/^custom:/, ''),
      })
    }
  }

  const probeEndpoint = async (params: {
    presetId: string
    baseUrl: string
    apiKey: string
    isLocal?: boolean
  }): Promise<{
    ok: boolean
    models: ModelInfo[]
    latencyMs?: number
    error?: string
    presetId?: string
    provider?: string
    providerName?: string
    baseUrl?: string
  }> => {
    const preset = getCloudPresetById(params.presetId) ?? detectPresetFromUrl(params.baseUrl)
    const res = await fetch(apiUrl('/api/models/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: preset?.providerKey ?? 'auto',
        presetId: params.presetId,
        apiKey: params.apiKey,
        baseUrl: params.baseUrl,
        isLocal: params.isLocal,
      }),
    })
    return res.json()
  }

  const handleProbeEndpointModels = async (ep: ConfiguredEndpoint, alignOnFinish = false) => {
    const hiddenSet = new Set(Array.isArray(ep.hiddenModels) ? ep.hiddenModels : [])
    const candidates = (Array.isArray(ep.models) ? ep.models : [])
      .filter((m) => m && !hiddenSet.has(m.id))
      .slice(0, 15)
      .map((m) => m.id)

    if (candidates.length === 0) {
      setProbeSummary((prev) => ({ ...prev, [ep.id]: 'No visible models to test.' }))
      return
    }

    setProbingEndpointId(ep.id)
    setProbeSummary((prev) => ({ ...prev, [ep.id]: `Testing ${candidates.length} models...` }))
    try {
      const preset = getCloudPresetById(ep.presetId) ?? detectPresetFromUrl(ep.baseUrl)
      const res = await fetch(apiUrl('/api/models/probe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: preset?.providerKey ?? 'custom',
          protocol: ep.protocol,
          apiKey: ep.apiKey,
          baseUrl: ep.baseUrl,
          modelIds: candidates,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        setProbeSummary((prev) => ({ ...prev, [ep.id]: data?.error || 'Probe failed.' }))
        return
      }
      const hideIds: string[] = Array.isArray(data.hideIds) ? data.hideIds : []
      for (const hid of hideIds) {
        hideEndpointModel(ep.id, hid)
      }
      const accessibleIds: string[] = Array.isArray(data.accessibleIds) ? data.accessibleIds : []
      setEndpointVerifiedModels(ep.id, accessibleIds)
      if (alignOnFinish && accessibleIds.length > 0) {
        alignActiveTabModel(accessibleIds[0])
      }
      const okCount = accessibleIds.length
      const inconclusive = Math.max(0, (data.testedCount ?? candidates.length) - okCount - hideIds.length)
      const parts = [`${okCount} working`]
      if (hideIds.length > 0) parts.push(`${hideIds.length} hidden`)
      if (inconclusive > 0) parts.push(`${inconclusive} skipped`)
      setProbeSummary((prev) => ({ ...prev, [ep.id]: parts.join(' · ') }))
    } catch (err) {
      setProbeSummary((prev) => ({
        ...prev,
        [ep.id]: err instanceof Error ? err.message : 'Probe failed.',
      }))
    } finally {
      setProbingEndpointId(null)
    }
  }

  const handleAddCloudApiEndpoint = async () => {
    const trimmedKey = apiKeyInput.trim()
    if (!trimmedKey) {
      setApiFeedback({ type: 'error', text: 'Enter an API key.' })
      return
    }

    const keyDetected = detectPresetFromApiKey(trimmedKey)
    const activePreset = keyDetected ?? selectedPreset
    const isCustomMode = selectedPresetId === 'custom-api'
    const trimmedUrl = isCustomMode ? apiBaseUrl.trim() : activePreset?.baseUrl || ''

    if (isCustomMode && !trimmedUrl) {
      setApiFeedback({ type: 'error', text: 'Enter a Base URL for your custom endpoint.' })
      return
    }

    setIsAddingApi(true)
    setApiFeedback({ type: 'info', text: 'Connecting...' })

    try {
      const result = await probeEndpoint({
        presetId: activePreset?.id ?? (isCustomMode ? 'custom-api' : 'auto'),
        baseUrl: trimmedUrl,
        apiKey: trimmedKey,
      })

      if (!result.ok || !Array.isArray(result.models) || result.models.length === 0) {
        setApiFeedback({
          type: 'error',
          text: result.error || 'Could not verify key. Select a provider manually and try again.',
        })
        return
      }

      const resolvedPreset =
        getCloudPresetById(result.presetId || activePreset?.id) ?? CLOUD_PROVIDER_PRESETS[0]
      const resolvedUrl = result.baseUrl || trimmedUrl || resolvedPreset.baseUrl
      let epName = result.providerName || resolvedPreset.name

      if (resolvedPreset.id === 'custom-api' || isCustomMode) {
        try {
          epName =
            apiCustomLabel.trim() ||
            detectPresetFromUrl(resolvedUrl)?.name ||
            new URL(resolvedUrl).hostname
        } catch {
          epName = apiCustomLabel.trim() || 'Custom API'
        }
      }

      const savedEp = upsertEndpoint({
        name: epName,
        presetId: resolvedPreset.id,
        kind: 'api',
        protocol: resolvedPreset.protocol,
        baseUrl: resolvedUrl,
        apiKey: trimmedKey,
        enabled: true,
        online: true,
        latencyMs: result.latencyMs,
        error: undefined,
        lastCheckedAt: new Date().toISOString(),
        models: result.models,
        hiddenModels: [],
      })

      store.setProvider(resolvedPreset.providerKey)
      setDiscoveredModels(resolvedPreset.providerKey, result.models)
      setVerifyStatus(resolvedPreset.providerKey, {
        verified: true,
        latencyMs: result.latencyMs,
        modelCount: result.models.length,
        checkedAt: new Date().toISOString(),
      })

      if (result.models[0]?.id) {
        alignActiveTabModel(result.models[0].id)
      }

      setExpandedEndpointIds((prev) => ({ ...prev, [savedEp.id]: true }))
      setApiKeyInput('')
      setSelectedPresetId('auto')
      setApiBaseUrl('')
      setApiFeedback({
        type: 'success',
        text: `Connected ${savedEp.name} — verifying accessible models...`,
      })

      handleProbeEndpointModels(savedEp, true).catch(() => {})
    } catch (err) {
      setApiFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to connect key.',
      })
    } finally {
      setIsAddingApi(false)
    }
  }

  const handleAddLocalEndpoint = async () => {
    const trimmedUrl = localUrl.trim()
    if (!trimmedUrl) {
      setLocalFeedback({ type: 'error', text: 'Enter a server URL.' })
      return
    }

    setIsTestingLocal(true)
    setLocalFeedback(null)

    try {
      const result = await probeEndpoint({
        presetId: 'local',
        baseUrl: trimmedUrl,
        apiKey: localApiKey.trim(),
        isLocal: true,
      })

      const fetchedModels = Array.isArray(result.models) ? result.models : []
      if (!result.ok || fetchedModels.length === 0) {
        setLocalFeedback({
          type: 'error',
          text: result.error || 'Could not reach server or no models installed.',
        })
        return
      }

      const saved = upsertEndpoint({
        name: localName.trim() || 'Local Server',
        presetId: 'local',
        kind: 'local',
        protocol: 'openai-compat',
        baseUrl: trimmedUrl,
        apiKey: localApiKey.trim(),
        enabled: true,
        online: true,
        latencyMs: result.latencyMs,
        error: undefined,
        lastCheckedAt: new Date().toISOString(),
        models: fetchedModels,
        hiddenModels: [],
      })

      if (fetchedModels[0]?.id) {
        alignActiveTabModel(fetchedModels[0].id)
      }

      setExpandedEndpointIds((prev) => ({ ...prev, [saved.id]: true }))
      setLocalFeedback({
        type: 'success',
        text: `Connected ${saved.name} — ${fetchedModels.length} model${fetchedModels.length === 1 ? '' : 's'} loaded.`,
      })
    } finally {
      setIsTestingLocal(false)
    }
  }

  const handleRefreshEndpoint = async (ep: ConfiguredEndpoint) => {
    setRefreshingEndpointId(ep.id)
    try {
      const result = await probeEndpoint({
        presetId: ep.presetId,
        baseUrl: ep.baseUrl,
        apiKey: ep.apiKey,
        isLocal: ep.kind === 'local',
      })
      updateEndpointStatus(ep.id, {
        online: result.ok,
        latencyMs: result.latencyMs,
        error: result.ok ? undefined : result.error,
        lastCheckedAt: new Date().toISOString(),
        ...(result.ok && Array.isArray(result.models) && result.models.length > 0
          ? { models: result.models }
          : {}),
      })
      if (result.ok && Array.isArray(result.models) && result.models[0]?.id) {
        alignActiveTabModel(result.models[0].id)
      }
    } finally {
      setRefreshingEndpointId(null)
    }
  }

  const handleFileUploadForRag = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const MAX_RAG_FILE_BYTES = 2 * 1024 * 1024
    try {
      if (file.size > MAX_RAG_FILE_BYTES) {
        setRagFeedback(`File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max is 2 MB.`)
        return
      }
      const text = await file.text()
      if (!text.trim()) {
        setRagFeedback('File is empty.')
        return
      }
      if (text.slice(0, 4096).includes('\u0000')) {
        setRagFeedback('Binary files are not supported. Upload text or markdown.')
        return
      }
      const doc = addRagDocument(file.name, text, file.name.split('.').pop() || 'text')
      if (doc) {
        setRagFeedback(`Indexed "${doc.title}" (${doc.chunkCount} chunks).`)
      }
    } catch {
      setRagFeedback('Could not read file.')
    } finally {
      e.target.value = ''
    }
  }

  const handleAddRagDocManual = () => {
    if (!ragDocContent.trim()) return
    const title = ragDocTitle.trim() || `Note (${new Date().toLocaleDateString()})`
    const doc = addRagDocument(title, ragDocContent, 'note')
    if (doc) {
      setRagDocTitle('')
      setRagDocContent('')
      setRagFeedback(`Indexed "${doc.title}" (${doc.chunkCount} chunk${doc.chunkCount === 1 ? '' : 's'}).`)
    }
  }

  const handleTidyMemories = async () => {
    const res = await tidyMemories()
    setTidyFeedback(
      res.removed > 0
        ? `Removed ${res.removed} duplicate${res.removed === 1 ? '' : 's'}.`
        : 'Already clean.',
    )
    setTimeout(() => setTidyFeedback(null), 3000)
  }

  const cloudEndpoints = useMemo(
    () => endpoints.filter((ep) => ep && ep.kind === 'api'),
    [endpoints],
  )
  const localEndpoints = useMemo(
    () => endpoints.filter((ep) => ep && ep.kind === 'local'),
    [endpoints],
  )
  const filteredMemories = useMemo(() => {
    const q = memorySearch.trim().toLowerCase()
    if (!q) return memories
    return memories.filter(
      (m) => m.text.toLowerCase().includes(q) || m.category.toLowerCase().includes(q),
    )
  }, [memories, memorySearch])

  if (!showSettings) return null

  const navGroups: Array<{
    heading: string
    items: Array<{
      id: SettingsSection
      label: string
      Icon: typeof Key
      count: number
      keywords: string
    }>
  }> = [
    {
      heading: 'General',
      items: [
        {
          id: 'appearance',
          label: 'Appearance',
          Icon: Palette,
          count: 0,
          keywords: 'theme dark light system mode color palette appearance ui',
        },
        {
          id: 'shortcuts',
          label: 'Shortcuts',
          Icon: Keyboard,
          count: 0,
          keywords: 'keyboard shortcuts hotkeys keybindings rebind cmd',
        },
      ],
    },
    {
      heading: 'Models & AI',
      items: [
        {
          id: 'keys',
          label: 'API Keys',
          Icon: Key,
          count: cloudEndpoints.length,
          keywords: 'api keys cloud providers openai anthropic gemini groq openrouter mistral models',
        },
        {
          id: 'local',
          label: 'Local Models',
          Icon: Server,
          count: localEndpoints.length,
          keywords: 'local models ollama lm studio vllm llama server endpoint offline',
        },
        {
          id: 'memory',
          label: 'Memory & Context',
          Icon: Brain,
          count: memories.length + ragDocuments.length,
          keywords: 'memory knowledge base rag documents context compaction threshold',
        },
      ],
    },
    {
      heading: 'System',
      items: [
        {
          id: 'data',
          label: 'Data',
          Icon: Database,
          count: 0,
          keywords: 'data backup export import json sqlite history defaults temperature system prompt',
        },
        {
          id: 'about',
          label: 'About',
          Icon: Info,
          count: 0,
          keywords: 'about version holocron info',
        },
      ],
    },
  ]

  const normalizedSettingsSearch = settingsSearch.trim().toLowerCase()
  const filteredNavGroups = navGroups
    .map((group) => ({
      ...group,
      items: normalizedSettingsSearch
        ? group.items.filter(
            (item) =>
              item.label.toLowerCase().includes(normalizedSettingsSearch) ||
              group.heading.toLowerCase().includes(normalizedSettingsSearch) ||
              item.keywords.includes(normalizedSettingsSearch),
          )
        : group.items,
    }))
    .filter((group) => group.items.length > 0)

  const allNavItems = navGroups.flatMap((g) => g.items)
  const activeNavItem = allNavItems.find((item) => item.id === activeSection) ?? allNavItems[0]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={() => setShowSettings(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className="flex w-full max-w-4xl h-[620px] max-h-[85vh] flex-col md:flex-row overflow-hidden rounded-2xl border border-border/70 bg-background shadow-2xl animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Full-height Left Sidebar (matches main app chrome) */}
        <aside className="flex flex-col border-b md:border-b-0 md:border-r border-border/65 bg-card md:w-[224px] shrink-0">
          {/* Search bar strip aligned pixel-for-pixel with right pane header */}
          <div className="holocron-settings-header flex items-center border-b border-border/55 px-2.5 shrink-0">
            <div className="relative flex w-full items-center">
              <Search
                className="pointer-events-none absolute left-1 h-3.5 w-3.5 text-muted-foreground/70"
                strokeWidth={1.75}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={settingsSearch}
                onChange={(e) => setSettingsSearch(e.target.value)}
                placeholder="Search settings…"
                aria-label="Search settings"
                className="h-6 w-full rounded-md bg-transparent pl-6 pr-6 text-xs text-foreground placeholder:text-muted-foreground/65 outline-none transition-colors focus:bg-background/55"
              />
              {settingsSearch && (
                <button
                  type="button"
                  onClick={() => setSettingsSearch('')}
                  className="absolute right-0.5 flex h-4 w-4 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" strokeWidth={1.8} />
                </button>
              )}
            </div>
          </div>

          {/* Grouped Navigation */}
          <nav
            className="flex md:flex-col gap-3 md:gap-3.5 overflow-x-auto md:overflow-y-auto px-2 pt-2.5 pb-2.5 scrollbar-thin"
            aria-label="Settings sections"
          >
            {filteredNavGroups.length === 0 ? (
              <div className="px-2 py-3 text-center text-[11px] text-muted-foreground/75">
                No matching settings
              </div>
            ) : (
              filteredNavGroups.map((group) => (
                <div key={group.heading} className="flex md:flex-col gap-0.5 shrink-0">
                  <div className="hidden md:block px-2 pb-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/60 select-none">
                    {group.heading}
                  </div>
                  {group.items.map(({ id, label, Icon, count }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveSection(id)}
                      className={cn(
                        'flex h-8 items-center justify-between gap-2 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap',
                        activeSection === id
                          ? 'bg-secondary text-foreground shadow-sm'
                          : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                        <span className="truncate">{label}</span>
                      </span>
                      {count > 0 && (
                        <span className="text-[10px] font-mono tabular-nums text-muted-foreground/80">
                          {count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ))
            )}
          </nav>
        </aside>

        {/* Right Pane: Pane-scoped Top Bar + Content */}
        <div className="flex flex-1 min-w-0 min-h-0 flex-col bg-background">
          <header className="holocron-settings-header flex items-center justify-between border-b border-border/55 bg-background/90 pl-4 pr-1.5 shrink-0">
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <span className="text-muted-foreground/75">Settings</span>
              <span className="text-muted-foreground/45 select-none">/</span>
              <span className="truncate font-medium text-foreground">
                {activeNavItem?.label ?? 'General'}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShowSettings(false)}
              className="h-6 w-6 rounded-md text-muted-foreground hover:text-foreground"
              aria-label="Close settings"
              title="Close (Esc)"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
          </header>

          {/* Content Area */}
          <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin p-5 space-y-5">
            {activeSection === 'keys' && (
              <>
                <div className="space-y-3">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">API Keys</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Connect cloud providers. Only working models appear in the picker.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={selectedPresetId}
                      onChange={(e) => handleSelectPreset(e.target.value)}
                      aria-label="Provider"
                      className="h-9 sm:w-44 rounded-lg border border-border/60 bg-card/50 px-2.5 text-xs font-medium text-foreground outline-none focus:ring-1 focus:ring-ring/40 shrink-0"
                    >
                      <option value="auto">Auto-Detect Provider</option>
                      {CLOUD_PROVIDER_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.name}
                        </option>
                      ))}
                    </select>

                    <div className="relative flex-1">
                      <Input
                        type={showKey ? 'text' : 'password'}
                        placeholder="Paste API key..."
                        value={apiKeyInput}
                        onChange={(e) => handleApiKeyInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && apiKeyInput.trim()) {
                            e.preventDefault()
                            handleAddCloudApiEndpoint()
                          }
                        }}
                        className="h-9 font-mono text-xs bg-card/50 pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                        title={showKey ? 'Hide key' : 'Show key'}
                      >
                        {showKey ? (
                          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.7} />
                        ) : (
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.7} />
                        )}
                      </button>
                    </div>

                    <Button
                      onClick={handleAddCloudApiEndpoint}
                      disabled={isAddingApi || !apiKeyInput.trim()}
                      className="h-9 px-4 text-xs font-medium shrink-0"
                    >
                      {isAddingApi ? 'Connecting...' : 'Connect'}
                    </Button>
                  </div>

                  {selectedPreset?.docsUrl && (
                    <a
                      href={selectedPreset.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-[11px] text-muted-foreground hover:text-foreground hover:underline underline-offset-2"
                    >
                      Get {selectedPreset.name} API key ↗
                    </a>
                  )}

                  {selectedPresetId === 'custom-api' && (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1">
                      <Input
                        type="text"
                        value={apiCustomLabel}
                        onChange={(e) => setApiCustomLabel(e.target.value)}
                        placeholder="Label (e.g. Gateway)"
                        className="sm:col-span-4 h-8 text-xs bg-card/50"
                      />
                      <Input
                        type="text"
                        value={apiBaseUrl}
                        onChange={(e) => setApiBaseUrl(e.target.value)}
                        placeholder="https://api.example.com/v1"
                        className="sm:col-span-8 h-8 font-mono text-xs bg-card/50"
                      />
                    </div>
                  )}

                  {apiFeedback && (
                    <p
                      className={cn(
                        'text-xs',
                        apiFeedback.type === 'success' && 'text-emerald-500',
                        apiFeedback.type === 'error' && 'text-destructive',
                        apiFeedback.type === 'info' && 'text-muted-foreground',
                      )}
                    >
                      {apiFeedback.text}
                    </p>
                  )}
                </div>

                <div className="border-t border-border/40 pt-4 space-y-2.5">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Connected ({cloudEndpoints.length})
                  </h3>

                  {cloudEndpoints.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border/50 p-6 text-center text-xs text-muted-foreground">
                      No API keys connected yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {cloudEndpoints.map((ep) => (
                        <EndpointRowCard
                          key={ep.id}
                          endpoint={ep}
                          expanded={Boolean(expandedEndpointIds[ep.id])}
                          onToggleExpand={() =>
                            setExpandedEndpointIds((prev) => ({ ...prev, [ep.id]: !prev[ep.id] }))
                          }
                          searchQuery={endpointModelSearch[ep.id] || ''}
                          onSearchChange={(q) =>
                            setEndpointModelSearch((prev) => ({ ...prev, [ep.id]: q }))
                          }
                          isRefreshing={refreshingEndpointId === ep.id}
                          isProbing={probingEndpointId === ep.id}
                          probeSummary={probeSummary[ep.id]}
                          onRefresh={() => handleRefreshEndpoint(ep)}
                          onProbeAccess={() => handleProbeEndpointModels(ep)}
                          onToggleEnabled={() => toggleEndpointEnabled(ep.id)}
                          onDelete={() => removeEndpoint(ep.id)}
                          onToggleModelHidden={(modelId) => toggleEndpointModelHidden(ep.id, modelId)}
                          onSetAllModelsHidden={(hideAll) => setAllEndpointModelsHidden(ep.id, hideAll)}
                          favoriteModels={favoriteModels}
                          onToggleFavorite={toggleFavoriteModel}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {activeSection === 'local' && (
              <>
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">Local Models</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Connect Ollama, LM Studio, or any local OpenAI-compatible server.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[
                        { label: 'Ollama', url: 'http://localhost:11434/v1' },
                        { label: 'LM Studio', url: 'http://localhost:1234/v1' },
                        { label: 'vLLM', url: 'http://localhost:8000/v1' },
                      ].map((preset) => (
                        <Button
                          key={preset.label}
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setLocalName(preset.label)
                            setLocalUrl(preset.url)
                          }}
                          className="h-6 px-2 text-[11px]"
                        >
                          {preset.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      type="text"
                      value={localName}
                      onChange={(e) => setLocalName(e.target.value)}
                      placeholder="Label"
                      className="sm:w-36 h-9 text-xs bg-card/50"
                    />
                    <Input
                      type="text"
                      value={localUrl}
                      onChange={(e) => setLocalUrl(e.target.value)}
                      placeholder="http://localhost:11434/v1"
                      className="flex-1 h-9 font-mono text-xs bg-card/50"
                    />
                    <Button
                      onClick={handleAddLocalEndpoint}
                      disabled={isTestingLocal}
                      className="h-9 px-4 text-xs font-medium shrink-0"
                    >
                      {isTestingLocal ? 'Connecting...' : 'Connect'}
                    </Button>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowLocalAdvanced((v) => !v)}
                      className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                    >
                      {showLocalAdvanced ? (
                        <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.7} />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.7} />
                      )}
                      Advanced
                    </button>
                    {showLocalAdvanced && (
                      <div className="mt-2">
                        <Input
                          type="password"
                          value={localApiKey}
                          onChange={(e) => setLocalApiKey(e.target.value)}
                          placeholder="Optional Bearer token..."
                          className="h-8 font-mono text-xs bg-card/50 max-w-sm"
                        />
                      </div>
                    )}
                  </div>

                  {localFeedback && (
                    <p
                      className={cn(
                        'text-xs',
                        localFeedback.type === 'success' ? 'text-emerald-500' : 'text-destructive',
                      )}
                    >
                      {localFeedback.text}
                    </p>
                  )}
                </div>

                <div className="border-t border-border/40 pt-4 space-y-2.5">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Connected ({localEndpoints.length})
                  </h3>

                  {localEndpoints.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border/50 p-6 text-center text-xs text-muted-foreground">
                      No local servers connected yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {localEndpoints.map((ep) => (
                        <EndpointRowCard
                          key={ep.id}
                          endpoint={ep}
                          expanded={Boolean(expandedEndpointIds[ep.id])}
                          onToggleExpand={() =>
                            setExpandedEndpointIds((prev) => ({ ...prev, [ep.id]: !prev[ep.id] }))
                          }
                          searchQuery={endpointModelSearch[ep.id] || ''}
                          onSearchChange={(q) =>
                            setEndpointModelSearch((prev) => ({ ...prev, [ep.id]: q }))
                          }
                          isRefreshing={refreshingEndpointId === ep.id}
                          onRefresh={() => handleRefreshEndpoint(ep)}
                          onToggleEnabled={() => toggleEndpointEnabled(ep.id)}
                          onDelete={() => removeEndpoint(ep.id)}
                          onToggleModelHidden={(modelId) => toggleEndpointModelHidden(ep.id, modelId)}
                          onSetAllModelsHidden={(hideAll) => setAllEndpointModelsHidden(ep.id, hideAll)}
                          favoriteModels={favoriteModels}
                          onToggleFavorite={toggleFavoriteModel}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {activeSection === 'memory' && (
              <>
                <div className="divide-y divide-border/40 rounded-xl border border-border/50 bg-card/40 px-4">
                  <ToggleRow
                    title="Memory"
                    description="Remember durable facts across chats."
                    checked={memoryEnabled}
                    onToggle={() => setMemoryEnabled(!memoryEnabled)}
                  />
                  <ToggleRow
                    title="Knowledge Base"
                    description="Ground answers in indexed documents."
                    checked={ragEnabled}
                    onToggle={() => setRagEnabled(!ragEnabled)}
                  />
                  <div>
                    <ToggleRow
                      title="Auto-Compact"
                      description={`Compact older turns at ${contextThresholdPercent}% context.`}
                      checked={contextCompactionEnabled}
                      onToggle={() => setContextCompactionEnabled(!contextCompactionEnabled)}
                    />
                    {contextCompactionEnabled && (
                      <div className="flex items-center gap-3 pb-3">
                        <input
                          type="range"
                          min={50}
                          max={95}
                          step={5}
                          value={contextThresholdPercent}
                          onChange={(e) => setContextThresholdPercent(Number(e.target.value))}
                          className="flex-1 accent-foreground"
                        />
                        <span className="text-[11px] font-mono text-muted-foreground w-9 text-right">
                          {contextThresholdPercent}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Default Generation Settings */}
                <div className="border-t border-border/40 pt-4 space-y-3">
                  <div>
                    <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Defaults for New Chats
                    </h3>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Applied automatically when opening new tabs. Per-tab controls can still override these.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">
                      Default System Prompt
                    </label>
                    <textarea
                      value={defaultSettings?.systemPrompt ?? ''}
                      onChange={(e) => setDefaultSettings({ systemPrompt: e.target.value })}
                      placeholder="Optional custom instructions for new chats..."
                      rows={3}
                      className="w-full rounded-lg border border-border/60 bg-card/50 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-y"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">Default Temperature</span>
                      <div className="flex items-center gap-2">
                        <span
                          className="font-mono text-[11px] font-medium text-muted-foreground"
                          style={
                            typeof defaultSettings?.temperature === 'number'
                              ? { color: getTemperatureColor(defaultSettings.temperature / 2) }
                              : undefined
                          }
                        >
                          {typeof defaultSettings?.temperature === 'number'
                            ? defaultSettings.temperature.toFixed(1)
                            : 'Provider default'}
                        </span>
                        {typeof defaultSettings?.temperature === 'number' && (
                          <button
                            type="button"
                            onClick={() => setDefaultSettings({ temperature: undefined })}
                            className="text-[11px] text-muted-foreground hover:text-foreground underline"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                    <TemperatureBar
                      value={defaultSettings?.temperature}
                      onChange={(next) => setDefaultSettings({ temperature: next })}
                    />
                  </div>
                </div>

                {/* Memories */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Memories ({memories.length})
                    </h3>
                    {memories.length > 0 && (
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={handleTidyMemories}
                          className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          Deduplicate
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmClearMemories(true)}
                          className="h-6 px-2 text-[11px] text-destructive hover:text-destructive"
                        >
                          Clear
                        </Button>
                      </div>
                    )}
                  </div>

                  {tidyFeedback && <p className="text-[11px] text-emerald-500">{tidyFeedback}</p>}

                  <div className="flex gap-2">
                    <select
                      value={newMemoryCategory}
                      onChange={(e) => setNewMemoryCategory(e.target.value as MemoryCategory)}
                      className="h-8 rounded-lg border border-border/60 bg-card/50 px-2 text-xs text-foreground"
                    >
                      <option value="fact">Fact</option>
                      <option value="preference">Preference</option>
                      <option value="identity">Identity</option>
                      <option value="task">Task</option>
                    </select>
                    <Input
                      value={newMemoryText}
                      onChange={(e) => setNewMemoryText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newMemoryText.trim()) {
                          e.preventDefault()
                          addMemory(newMemoryText.trim(), newMemoryCategory, 'manual')
                          setNewMemoryText('')
                        }
                      }}
                      placeholder="Add memory..."
                      className="h-8 flex-1 text-xs bg-card/50"
                    />
                    <Button
                      size="sm"
                      disabled={!newMemoryText.trim()}
                      onClick={() => {
                        addMemory(newMemoryText.trim(), newMemoryCategory, 'manual')
                        setNewMemoryText('')
                      }}
                      className="h-8 px-3 text-xs"
                    >
                      Add
                    </Button>
                  </div>

                  {memories.length > 4 && (
                    <Input
                      value={memorySearch}
                      onChange={(e) => setMemorySearch(e.target.value)}
                      placeholder="Filter memories..."
                      className="h-7 text-xs bg-card/30"
                    />
                  )}

                  {filteredMemories.length > 0 && (
                    <div className="max-h-40 overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
                      {filteredMemories.map((item) => {
                        const isEditing = editingMemoryId === item.id
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border/40 bg-card/40 px-3 py-1.5 text-xs"
                          >
                            <div className="min-w-0 flex-1 flex items-center gap-2">
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground shrink-0">
                                {item.category}
                              </span>
                              {isEditing ? (
                                <Input
                                  autoFocus
                                  value={editingMemoryText}
                                  onChange={(e) => setEditingMemoryText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && editingMemoryText.trim()) {
                                      e.preventDefault()
                                      updateMemory(item.id, editingMemoryText.trim())
                                      setEditingMemoryId(null)
                                      setEditingMemoryText('')
                                    } else if (e.key === 'Escape') {
                                      setEditingMemoryId(null)
                                      setEditingMemoryText('')
                                    }
                                  }}
                                  className="h-6 flex-1 text-xs bg-background/80 px-2"
                                />
                              ) : (
                                <span
                                  onDoubleClick={() => {
                                    setEditingMemoryId(item.id)
                                    setEditingMemoryText(item.text)
                                  }}
                                  className="text-foreground truncate cursor-text"
                                  title="Double-click or click edit to update"
                                >
                                  {item.text}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={!editingMemoryText.trim()}
                                    onClick={() => {
                                      if (!editingMemoryText.trim()) return
                                      updateMemory(item.id, editingMemoryText.trim())
                                      setEditingMemoryId(null)
                                      setEditingMemoryText('')
                                    }}
                                    className="text-muted-foreground hover:text-foreground p-0.5 disabled:opacity-40"
                                    title="Save memory"
                                  >
                                    <Check className="h-3.5 w-3.5" strokeWidth={1.8} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMemoryId(null)
                                      setEditingMemoryText('')
                                    }}
                                    className="text-muted-foreground hover:text-foreground p-0.5"
                                    title="Cancel"
                                  >
                                    <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMemoryId(item.id)
                                      setEditingMemoryText(item.text)
                                    }}
                                    className="text-muted-foreground hover:text-foreground p-0.5"
                                    title="Edit memory"
                                  >
                                    <Pencil className="h-3 w-3" strokeWidth={1.7} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeMemory(item.id)}
                                    className="text-muted-foreground hover:text-destructive p-0.5"
                                    title="Delete memory"
                                  >
                                    <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Knowledge Base */}
                <div className="border-t border-border/40 pt-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Knowledge Base ({ragDocuments.length})
                    </h3>
                    <div className="flex items-center gap-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".txt,.md,.json,.csv,.py,.ts,.tsx,.js,.html,.yaml,.yml,.log"
                        onChange={handleFileUploadForRag}
                        className="hidden"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => fileInputRef.current?.click()}
                        className="h-6 text-[11px] gap-1 px-2"
                      >
                        <Upload className="h-3 w-3" strokeWidth={1.7} />
                        Upload
                      </Button>
                      {ragDocuments.length > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmClearRag(true)}
                          className="h-6 px-2 text-[11px] text-destructive hover:text-destructive"
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Input
                      value={ragDocTitle}
                      onChange={(e) => setRagDocTitle(e.target.value)}
                      placeholder="Document title..."
                      className="h-8 text-xs bg-card/50"
                    />
                    <div className="flex gap-2">
                      <textarea
                        value={ragDocContent}
                        onChange={(e) => setRagDocContent(e.target.value)}
                        placeholder="Paste notes to index..."
                        rows={2}
                        className="flex-1 rounded-lg border border-border/60 bg-card/50 p-2 text-xs text-foreground outline-none focus:ring-1 focus:ring-ring/40 resize-none"
                      />
                      <Button
                        size="sm"
                        disabled={!ragDocContent.trim()}
                        onClick={handleAddRagDocManual}
                        className="h-auto px-3 text-xs"
                      >
                        Index
                      </Button>
                    </div>
                  </div>

                  {ragFeedback && <p className="text-[11px] text-muted-foreground">{ragFeedback}</p>}

                  {ragDocuments.length > 0 && (
                    <div className="max-h-36 overflow-y-auto scrollbar-thin space-y-1.5 pr-1">
                      {ragDocuments.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/40 bg-card/40 px-3 py-1.5 text-xs"
                        >
                          <div className="min-w-0 flex-1 flex items-center gap-2">
                            <span className="font-medium text-foreground truncate">{doc.title}</span>
                            <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                              {doc.chunkCount} chunks
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeRagDocument(doc.id)}
                            className="text-muted-foreground hover:text-destructive p-0.5 shrink-0"
                            title="Remove document"
                          >
                            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {activeSection === 'appearance' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Appearance</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Choose your mode and color theme. Every theme includes tuned light and dark palettes.
                  </p>
                </div>

                <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3">
                  <div className="text-xs font-medium text-muted-foreground">Mode</div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'system', label: 'System', Icon: Contrast },
                      { id: 'light', label: 'Light', Icon: Sun },
                      { id: 'dark', label: 'Dark', Icon: Moon },
                    ].map(({ id, label, Icon }) => {
                      const active = (theme ?? 'system') === id
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setTheme(id)}
                          className={cn(
                            'flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                            active
                              ? 'border-foreground bg-foreground text-background'
                              : 'border-border/60 bg-background/60 text-muted-foreground hover:border-border hover:text-foreground',
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" strokeWidth={1.7} />
                          <span>{label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-medium text-muted-foreground">Theme</div>
                    <span className="text-[10px] font-mono text-muted-foreground/75">
                      {resolvedTheme === 'light' ? 'Light preview' : 'Dark preview'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {THEME_PRESETS.map((item) => {
                      const swatch = resolvedTheme === 'light' ? item.light : item.dark
                      const isActive = themePreset === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setThemePreset(item.id)}
                          className={cn(
                            'group relative flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-all',
                            isActive
                              ? 'border-primary/70 bg-background shadow-sm ring-1 ring-primary/25'
                              : 'border-border/60 bg-background/50 hover:border-border hover:bg-background/85',
                          )}
                        >
                          {/* Mini workspace preview */}
                          <div
                            className="flex h-16 w-full flex-col justify-between overflow-hidden rounded-lg border p-2"
                            style={{
                              backgroundColor: swatch.bg,
                              borderColor: swatch.border,
                            }}
                          >
                            {/* Top bar + accent dot */}
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1">
                                <span
                                  className="h-1.5 w-1.5 rounded-full opacity-40"
                                  style={{ backgroundColor: swatch.muted }}
                                />
                                <span
                                  className="h-1.5 w-7 rounded-full opacity-85"
                                  style={{ backgroundColor: swatch.fg }}
                                />
                              </div>
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: swatch.accent }}
                              />
                            </div>

                            {/* Simulated prompt + assistant prose */}
                            <div className="space-y-1">
                              <div className="flex justify-end">
                                <span
                                  className="h-2 w-10 rounded-full opacity-85"
                                  style={{ backgroundColor: swatch.accent }}
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <span
                                  className="h-1 w-12 rounded-full opacity-60"
                                  style={{ backgroundColor: swatch.fg }}
                                />
                                <span
                                  className="h-1 w-5 rounded-full opacity-35"
                                  style={{ backgroundColor: swatch.muted }}
                                />
                              </div>
                            </div>

                            {/* Elevated composer bar */}
                            <div
                              className="flex h-3.5 w-full items-center justify-between rounded border px-1.5"
                              style={{
                                backgroundColor: swatch.popover,
                                borderColor: swatch.border,
                              }}
                            >
                              <span
                                className="h-1 w-8 rounded-full opacity-45"
                                style={{ backgroundColor: swatch.muted }}
                              />
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: swatch.accent }}
                              />
                            </div>
                          </div>

                          <div className="flex items-start justify-between gap-1 px-0.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-medium text-foreground truncate">
                                  {item.name}
                                </span>
                                {item.signature && (
                                  <span className="rounded bg-primary/15 px-1 py-[1px] text-[9px] font-medium text-primary shrink-0">
                                    Signature
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-muted-foreground truncate">
                                {item.description}
                              </div>
                            </div>
                            {isActive && (
                              <span
                                className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                                style={{
                                  backgroundColor: swatch.accent,
                                  color: swatch.bg,
                                }}
                              >
                                <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                              </span>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeSection === 'data' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Data</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Your chat history is synced locally to SQLite. Export or restore a JSON backup anytime.
                  </p>
                </div>

                <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-foreground">Chat History</div>
                      <div className="text-xs text-muted-foreground font-mono tabular-nums mt-0.5">
                        {sessions.length} session{sessions.length === 1 ? '' : 's'} ·{' '}
                        {sessions.reduce((acc, s) => acc + s.tabs.length, 0)} chats ·{' '}
                        {sessions.reduce(
                          (acc, s) => acc + s.tabs.reduce((tAcc, t) => tAcc + t.messages.length, 0),
                          0,
                        )}{' '}
                        messages
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-background/60 px-2.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                      <span
                        className={cn(
                          'h-1.5 w-1.5 rounded-full',
                          backendSynced ? 'bg-emerald-500' : 'bg-muted-foreground/40',
                        )}
                      />
                      {backendSynced ? 'SQLite synced' : 'Local cache'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        exportSessionsAsJson(sessions)
                        setDataFeedback('Exported chat backup as JSON.')
                      }}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                      Export JSON
                    </Button>

                    <input
                      ref={importFileRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (!file) return
                        try {
                          const text = await file.text()
                          const imported = parseImportedSessionsJson(text)
                          const res = await fetch(apiUrl('/api/chats'), {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ sessions: imported, mode: 'merge' }),
                          })
                          const data = (await res.json().catch(() => null)) as {
                            ok?: boolean
                            sessions?: typeof sessions
                          } | null
                          if (res.ok && data?.ok && Array.isArray(data.sessions)) {
                            replaceSessions(data.sessions)
                          } else {
                            // Offline fallback: merge into local store
                            const existingIds = new Set(sessions.map((s) => s.id))
                            replaceSessions([
                              ...sessions.map((s) => {
                                const match = imported.find((i) => i.id === s.id)
                                return match ?? s
                              }),
                              ...imported.filter((i) => !existingIds.has(i.id)),
                            ])
                          }
                          setDataFeedback(`Imported ${imported.length} session${imported.length === 1 ? '' : 's'}.`)
                        } catch (err) {
                          setDataFeedback(
                            err instanceof Error ? err.message : 'Failed to import JSON backup.',
                          )
                        }
                      }}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => importFileRef.current?.click()}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Upload className="h-3.5 w-3.5" strokeWidth={1.7} />
                      Import JSON
                    </Button>
                  </div>

                  {dataFeedback && (
                    <p className="text-[11px] text-muted-foreground">{dataFeedback}</p>
                  )}
                </div>
              </div>
            )}

            {activeSection === 'shortcuts' && (() => {
              const sigCounts: Record<string, number> = {}
              for (const def of SHORTCUT_DEFINITIONS) {
                const sig = shortcutSignature(shortcutBindings[def.id] ?? def.defaultBinding)
                sigCounts[sig] = (sigCounts[sig] || 0) + 1
              }
              const hasAnyCustom = SHORTCUT_DEFINITIONS.some(
                (def) =>
                  shortcutSignature(shortcutBindings[def.id] ?? def.defaultBinding) !==
                  shortcutSignature(DEFAULT_SHORTCUTS[def.id]),
              )

              return (
                <div
                  className="space-y-4"
                  data-recording-shortcut={recordingShortcutId ? 'true' : undefined}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">Keyboard Shortcuts</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Click any binding to record a new key combination. Press Esc to cancel.
                      </p>
                    </div>
                    {hasAnyCustom && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          resetAllShortcuts()
                          setRecordingShortcutId(null)
                          setShortcutHint(null)
                        }}
                        className="h-7 px-2.5 text-[11px] shrink-0"
                      >
                        Reset all
                      </Button>
                    )}
                  </div>

                  {shortcutHint && (
                    <p className="text-[11px] text-amber-500">{shortcutHint}</p>
                  )}

                  <div className="divide-y divide-border/45 rounded-xl border border-border/60 bg-card/40">
                    {SHORTCUT_DEFINITIONS.map((def) => {
                      const current = shortcutBindings[def.id] ?? def.defaultBinding
                      const sig = shortcutSignature(current)
                      const isCustom = sig !== shortcutSignature(DEFAULT_SHORTCUTS[def.id])
                      const isConflict = (sigCounts[sig] || 0) > 1
                      const isRecording = recordingShortcutId === def.id

                      return (
                        <div
                          key={def.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-foreground">
                                {def.label}
                              </span>
                              {isConflict && (
                                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
                                  Conflict
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {def.description}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isCustom && !isRecording && (
                              <button
                                type="button"
                                onClick={() => resetShortcutBinding(def.id)}
                                className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
                                title="Reset to default"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setShortcutHint(null)
                                setRecordingShortcutId((prev) => (prev === def.id ? null : def.id))
                              }}
                              className={cn(
                                'min-w-[68px] rounded-md border px-2.5 py-1 font-mono text-[11px] text-center transition-colors',
                                isRecording
                                  ? 'border-primary bg-primary/10 text-primary'
                                  : isConflict
                                    ? 'border-amber-500/60 bg-background text-foreground'
                                    : 'border-border/70 bg-background/80 text-foreground hover:border-foreground/40',
                              )}
                            >
                              {isRecording ? 'Press keys...' : formatShortcut(current)}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })()}

            {activeSection === 'about' && (() => {
              const totalTabs = sessions.reduce((sum, s) => sum + (s.tabs?.length ?? 0), 0)
              const totalMessages = sessions.reduce(
                (sum, s) => sum + s.tabs.reduce((tSum, t) => tSum + (t.messages?.length ?? 0), 0),
                0,
              )

              const metaRows = [
                { label: 'Version', value: '0.1.0' },
              ]

              const handleCopySystemInfo = async () => {
                const lines = [
                  'Holocron v0.1.0',
                  `Theme: ${themePreset} (${resolvedTheme || theme || 'system'})`,
                  `Sessions: ${sessions.length} | Tabs: ${totalTabs} | Messages: ${totalMessages}`,
                  `Memories: ${memories.length} | Knowledge docs: ${ragDocuments.length}`,
                ].join('\n')
                try {
                  await navigator.clipboard.writeText(lines)
                  setCopiedAboutInfo(true)
                  setTimeout(() => setCopiedAboutInfo(false), 1800)
                } catch {
                  // Ignore clipboard failures
                }
              }

              return (
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-4 border-b border-border/40 pb-5">
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-card/60">
                        <HolocronLogo className="h-6 w-6 text-foreground" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-semibold tracking-tight text-foreground">
                            Holocron
                          </h3>
                          <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            v0.1.0
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Local-first, multi-provider AI workspace.
                        </p>
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleCopySystemInfo}
                      className="h-7 shrink-0 gap-1.5 px-2.5 text-[11px]"
                    >
                      {copiedAboutInfo ? (
                        <>
                          <Check className="h-3 w-3" strokeWidth={1.8} />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" strokeWidth={1.7} />
                          Copy info
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="divide-y divide-border/35 rounded-xl border border-border/50 bg-card/30">
                    {metaRows.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs"
                      >
                        <span className="text-muted-foreground">{row.label}</span>
                        <span className="font-mono text-[11px] text-foreground">{row.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}
          </div>
        </div>
      </div>

      {confirmClearMemories && (
        <ConfirmDialog
          title="Clear memories?"
          message="This removes all saved memories."
          confirmLabel="Clear"
          cancelLabel="Cancel"
          variant="danger"
          onConfirm={() => {
            clearMemories()
            setConfirmClearMemories(false)
          }}
          onCancel={() => setConfirmClearMemories(false)}
        />
      )}

      {confirmClearRag && (
        <ConfirmDialog
          title="Clear knowledge base?"
          message="This removes all indexed documents."
          confirmLabel="Clear"
          cancelLabel="Cancel"
          variant="danger"
          onConfirm={() => {
            clearRagDocuments()
            setConfirmClearRag(false)
          }}
          onCancel={() => setConfirmClearRag(false)}
        />
      )}
    </div>
  )
}
