import React, { useRef, useState, useEffect } from 'react'
import { ArrowRight, BarChart3, Clipboard, Code2, Eye, EyeOff, FileText, Lightbulb, Loader2, X } from 'lucide-react'
import { MessageInput } from './MessageInput'
import { MessageList } from './MessageList'
import { ChatTimeline } from './ChatTimeline'
import { AsciiDotField } from '@/components/ui/ascii-dot-field'
import { HolocronLogo } from '@/components/ui/holocron-logo'
import { ProviderLogoStrip } from '@/components/ui/provider-logos'
import { ProviderSelect } from '@/components/ui/provider-select'
import { useChat } from '@/hooks/useChat'
import { useChatStore } from '@/lib/store'
import { apiFetch } from '@/lib/api-url'
import { matchesShortcut, useShortcutsStore } from '@/lib/shortcuts-store'
import { useAPIKeyStore } from '@/lib/api-key-store'
import { getModelInfo } from '@/lib/models'
import { cn } from '@/lib/utils'
import {
  CLOUD_PROVIDER_PRESETS,
  detectPresetFromApiKey,
  getCloudPresetById,
} from '@/lib/providers-catalog'

interface ChatContainerProps {
  sessionId: string
  tabId: string
}

const STARTER_SUGGESTIONS = [
  {
    Icon: Code2,
    text: 'Write code',
    prompt: 'Help me design and write clean, well-tested code for a new feature.',
  },
  {
    Icon: FileText,
    text: 'Draft an essay',
    prompt: 'Help me outline and draft a clear, persuasive essay.',
  },
  {
    Icon: Lightbulb,
    text: 'Brainstorm ideas',
    prompt: 'Brainstorm five practical project ideas with pros, cons, and next steps.',
  },
  {
    Icon: BarChart3,
    text: 'Analyze data',
    prompt: 'Help me analyze a dataset, spot key patterns, and summarize findings.',
  },
]

export function ChatContainer({ sessionId, tabId }: ChatContainerProps) {
  const {
    tab,
    messages,
    models,
    hasApiKey,
    isLoading,
    error,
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
  } = useChat(sessionId, tabId)
  const setShowSettings = useChatStore((s) => s.setShowSettings)
  const updateTab = useChatStore((s) => s.updateTab)
  const upsertEndpoint = useAPIKeyStore((s) => s.upsertEndpoint)
  const setDiscoveredModels = useAPIKeyStore((s) => s.setDiscoveredModels)
  const setProvider = useAPIKeyStore((s) => s.setProvider)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const [dismissedError, setDismissedError] = useState<string | null>(null)

  // Quick Key Onboarding state on the welcome screen (defaults to Auto-Detect)
  const [quickKey, setQuickKey] = useState('')
  const [quickPresetId, setQuickPresetId] = useState('auto')
  const [quickConnecting, setQuickConnecting] = useState(false)
  const [quickError, setQuickError] = useState<string | null>(null)
  const [showQuickKey, setShowQuickKey] = useState(false)

  useEffect(() => {
    if (!error) {
      setDismissedError(null)
    }
  }, [error])

  // Stop streaming shortcut (respects custom binding; ignored while modal/dialog/recorder is open)
  const stopStreamingBinding = useShortcutsStore((s) => s.bindings.stopStreaming)
  useEffect(() => {
    if (!isLoading) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, stopStreamingBinding)) return
      if (
        document.querySelector('[role="dialog"]') ||
        document.querySelector('.spotlight-overlay') ||
        document.querySelector('[data-recording-shortcut="true"]')
      ) {
        return
      }
      e.preventDefault()
      stop()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isLoading, stop, stopStreamingBinding])

  if (!tab) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        <p className="text-sm">No active tab.</p>
      </div>
    )
  }

  const handleQuickKeyChange = (val: string) => {
    setQuickKey(val)
    setQuickError(null)
    const detected = detectPresetFromApiKey(val)
    if (detected) {
      setQuickPresetId(detected.id)
    }
  }

  const handleQuickConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedKey = quickKey.trim()
    if (!trimmedKey || quickConnecting) return

    const detected = detectPresetFromApiKey(trimmedKey)
    const explicitPreset = quickPresetId !== 'auto' ? getCloudPresetById(quickPresetId) : undefined
    const activePreset = detected ?? explicitPreset

    setQuickConnecting(true)
    setQuickError(null)

    try {
      const res = await apiFetch('/api/models/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: activePreset?.providerKey ?? 'auto',
          presetId: activePreset?.id ?? 'auto',
          apiKey: trimmedKey,
          baseUrl: activePreset?.baseUrl ?? '',
        }),
      })
      const data = await res.json()

      if (!data?.ok || !Array.isArray(data.models) || data.models.length === 0) {
        setQuickError(data?.error || 'Could not verify this API key. Check your key or provider selection.')
        return
      }

      const resolvedPreset =
        getCloudPresetById(data.presetId || activePreset?.id) ?? CLOUD_PROVIDER_PRESETS[0]

      const savedEp = upsertEndpoint({
        name: data.providerName || resolvedPreset.name,
        presetId: resolvedPreset.id,
        kind: 'api',
        protocol: resolvedPreset.protocol,
        baseUrl: data.baseUrl || resolvedPreset.baseUrl,
        apiKey: trimmedKey,
        enabled: true,
        online: true,
        latencyMs: data.latencyMs,
        lastCheckedAt: new Date().toISOString(),
        models: data.models,
        hiddenModels: [],
      })

      setProvider(resolvedPreset.providerKey)
      setDiscoveredModels(resolvedPreset.providerKey, data.models)

      if (data.models[0]?.id) {
        updateTab(sessionId, tabId, { model: data.models[0].id })
      }
      setQuickKey('')

      // Automatically probe up to 15 top models in the background and hide any without access/quota
      const probeModelIds = data.models.slice(0, 15).map((m: { id: string }) => m.id)
      if (probeModelIds.length > 0) {
        apiFetch('/api/models/probe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: resolvedPreset.providerKey,
            protocol: resolvedPreset.protocol,
            apiKey: trimmedKey,
            baseUrl: data.baseUrl || resolvedPreset.baseUrl,
            modelIds: probeModelIds,
          }),
        })
          .then((r) => r.json())
          .then((probeData) => {
            if (!probeData?.ok) return
            const hideIds: string[] = Array.isArray(probeData.hideIds) ? probeData.hideIds : []
            const hideFn = useAPIKeyStore.getState().hideEndpointModel
            for (const hid of hideIds) {
              hideFn(savedEp.id, hid)
            }
            const okIds: string[] = Array.isArray(probeData.accessibleIds) ? probeData.accessibleIds : []
            useAPIKeyStore.getState().setEndpointVerifiedModels(savedEp.id, okIds)
            if (okIds.length > 0) {
              updateTab(sessionId, tabId, { model: okIds[0] })
            }
          })
          .catch(() => {})
      }
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Failed to verify API key.')
    } finally {
      setQuickConnecting(false)
    }
  }

  if (!hasApiKey) {
    return (
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-6 text-muted-foreground animate-in fade-in duration-300">
        <AsciiDotField />

        {/* Soft radial scrim behind hero content so text always reads crisply */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-background/85 blur-3xl"
        />

        <div className="relative z-10 w-full max-w-xl flex flex-col items-center gap-7 text-center">
          <div className="flex flex-col items-center gap-3.5">
            <HolocronLogo className="h-10 w-10 text-foreground" />
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
              All your AI, one calm workspace.
            </h1>
          </div>

          <form onSubmit={handleQuickConnect} className="relative z-30 w-full space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex flex-1 min-w-0 items-center gap-1.5 rounded-2xl border border-border/80 bg-background/90 p-1.5 shadow-[0_12px_36px_-14px_rgba(0,0,0,0.5)] backdrop-blur-xl transition-colors focus-within:border-foreground/35">
                <ProviderSelect
                  value={quickPresetId}
                  onChange={setQuickPresetId}
                  options={[
                    { id: 'auto', name: 'Auto-Detect' },
                    ...CLOUD_PROVIDER_PRESETS.filter((p) => p.id !== 'custom-api').map((preset) => ({
                      id: preset.id,
                      name: preset.name,
                    })),
                  ]}
                />

                <span className="h-5 w-px bg-border/70 mx-0.5 shrink-0" />

                <input
                  type={showQuickKey ? 'text' : 'password'}
                  value={quickKey}
                  onChange={(e) => handleQuickKeyChange(e.target.value)}
                  placeholder="Drop a key to wake Holocron..."
                  className="h-10 flex-1 min-w-0 bg-transparent px-2 font-mono text-xs text-foreground placeholder:text-muted-foreground/70 outline-none"
                />

                <button
                  type="button"
                  onClick={() => setShowQuickKey((v) => !v)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/60 bg-card/60 text-muted-foreground hover:border-border hover:bg-muted/70 hover:text-foreground transition-colors shrink-0"
                  aria-label={showQuickKey ? 'Hide key' : 'Show key'}
                  title={showQuickKey ? 'Hide key' : 'Show key'}
                >
                  {showQuickKey ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.6} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.6} />
                  )}
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const text = await navigator.clipboard.readText()
                      if (text.trim()) handleQuickKeyChange(text.trim())
                    } catch {
                      setQuickError('Clipboard access blocked. Paste with ⌘V / Ctrl+V.')
                    }
                  }}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/60 bg-card/60 text-muted-foreground hover:border-border hover:bg-muted/70 hover:text-foreground transition-colors shrink-0"
                  aria-label="Paste API key from clipboard"
                  title="Paste"
                >
                  <Clipboard className="h-4 w-4" strokeWidth={1.6} />
                </button>
              </div>

              <div className="rounded-2xl border border-border/80 bg-background/90 p-1.5 shadow-[0_12px_36px_-14px_rgba(0,0,0,0.5)] backdrop-blur-xl shrink-0">
                <button
                  type="submit"
                  disabled={!quickKey.trim() || quickConnecting}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/60 bg-foreground text-background hover:bg-foreground/90 disabled:opacity-35 transition-colors"
                  aria-label="Connect API key"
                  title={quickConnecting ? 'Connecting...' : 'Connect'}
                >
                  {quickConnecting ? (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.8} />
                  ) : (
                    <ArrowRight className="h-4 w-4" strokeWidth={1.8} />
                  )}
                </button>
              </div>
            </div>

            {quickError && (
              <p className="text-xs text-destructive text-center">{quickError}</p>
            )}
          </form>

          <div className="relative z-10 flex flex-col items-center gap-3.5 pt-1">
            <ProviderLogoStrip className="gap-5 text-muted-foreground/75" />
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground/75 tracking-wide">
              <span>Any model</span>
              <span className="h-3 w-px bg-border/80" aria-hidden="true" />
              <span>Cross-chat memory</span>
              <span className="h-3 w-px bg-border/80" aria-hidden="true" />
              <span>Local &amp; private</span>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const hasMessages = messages.length > 0
  const modelLabel = getModelInfo(tab.model, models).label
  const showErrorBanner = Boolean(error && error !== dismissedError)

  return (
    <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden">
      {showErrorBanner && (
        <div className="z-20 flex items-start justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive sm:px-5">
          <div className="min-w-0 flex-1 max-h-24 overflow-y-auto scrollbar-thin whitespace-pre-wrap break-words leading-relaxed">
            {error}
          </div>
          <button
            type="button"
            onClick={() => setDismissedError(error)}
            className="mt-0.5 rounded p-1 text-destructive/80 hover:bg-destructive/15 hover:text-destructive shrink-0"
            title="Dismiss error"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {hasMessages ? (
        <>
          <ChatTimeline sessionId={sessionId} tabId={tabId} />
          <MessageList
            ref={scrollContainerRef}
            messages={messages}
            modelId={tab.model}
            availableModels={models}
            isLoading={isLoading}
            onDeleteTurn={deleteTurn}
            onRegenerateResponse={regenerateResponse}
            onSwitchMessageVersion={switchMessageVersion}
            onEditMessage={editMessage}
          />

          <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 pt-14 pb-5">
            {/* Single-layer progressive blur fade (fast & silky in macOS WKWebView) */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div className="absolute inset-0 bg-gradient-to-t from-background via-background/85 to-transparent" />
              <div
                className="absolute inset-x-0 bottom-0 h-[75%] backdrop-blur-[6px]"
                style={{
                  maskImage: 'linear-gradient(to top, black 0%, black 35%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to top, black 0%, black 35%, transparent 100%)',
                }}
              />
            </div>

            <div className="pointer-events-auto relative mx-auto max-w-3xl px-4 sm:px-5">
              <MessageInput
                onSendMessage={sendMessage}
                onModelChange={changeModel}
                onUpdateSettings={updateTabSettings}
                tabSettings={tab.settings}
                placeholder="Ask a follow-up..."
                modelId={tab.model}
                availableModels={models}
                isLoading={isLoading}
                onStop={isLoading ? stop : undefined}
                restoredDraft={restoredDraft}
                onRestoredDraftConsumed={clearRestoredDraft}
                floating
              />
            </div>
          </div>
        </>
      ) : (
        <div className="relative flex flex-1 min-h-0 items-center justify-center p-4 animate-in fade-in duration-500 overflow-hidden">
          <AsciiDotField />

          <div className="relative w-full max-w-3xl z-10 flex flex-col items-center">
            <div className="mb-8 flex flex-col items-center text-center space-y-3">
              <HolocronLogo className="h-9 w-9 text-foreground" />
              <p className="text-sm text-muted-foreground">
                What can I help you with?
              </p>
            </div>

            <div className="relative z-30 w-full max-w-2xl mb-6">
              <MessageInput
                onSendMessage={sendMessage}
                onModelChange={changeModel}
                onUpdateSettings={updateTabSettings}
                tabSettings={tab.settings}
                placeholder={`Ask ${modelLabel} anything...`}
                modelId={tab.model}
                availableModels={models}
                isLoading={isLoading}
                restoredDraft={restoredDraft}
                onRestoredDraftConsumed={clearRestoredDraft}
                centered
              />
            </div>

            <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 max-w-2xl">
              {STARTER_SUGGESTIONS.map(({ Icon, text, prompt }, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={isLoading}
                  onClick={() => sendMessage(prompt)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/80 px-3.5 py-1.5 text-xs font-medium text-muted-foreground backdrop-blur-md transition-colors hover:border-border hover:bg-secondary/70 hover:text-foreground disabled:opacity-50"
                >
                  <Icon className="h-3.5 w-3.5 opacity-80" strokeWidth={1.6} />
                  <span>{text}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
