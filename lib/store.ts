import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { normalizeStoredMessage, type ChatMessage } from '@/lib/chat'
import {
  DEFAULT_MODEL,
  getDefaultModelForProvider,
  isSupportedModel,
  upgradeDeprecatedModelId,
  type Provider,
} from '@/lib/models'
import { useAPIKeyStore } from '@/lib/api-key-store'
import { idbStorage } from '@/lib/idb-storage'
import { apiUrl } from '@/lib/api-url'

export interface ChatTabSettings {
  systemPrompt?: string
  temperature?: number
  maxTokens?: number
  thinkingEnabled?: boolean
}

export interface ChatTab {
  id: string
  name: string
  model: string
  messages: ChatMessage[]
  settings?: ChatTabSettings
}

export interface Session {
  id: string
  name: string
  tabs: ChatTab[]
  activeTabId: string
  createdAt: string
  updatedAt: string
}

interface ChatStore {
  sessions: Session[]
  activeSessionId?: string
  hydrated: boolean
  initialized: boolean
  backendSynced: boolean
  sidebarCollapsed: boolean
  showSettings: boolean
  settingsSection?: 'keys' | 'local' | 'memory' | 'appearance' | 'shortcuts' | 'data' | 'about'
  showSessionPalette: boolean
  showSearchPalette: boolean
  pendingScrollMessageId: string | null
  defaultSettings: ChatTabSettings
  navHistory: Array<{ sessionId: string; tabId: string }>
  navIndex: number
  initializeApp: () => void
  setHydrated: (hydrated: boolean) => void
  syncWithBackend: () => Promise<void>
  replaceSessions: (sessions: Session[]) => void
  createSession: (name?: string) => string
  deleteSession: (sessionId: string) => void
  setActiveSession: (sessionId: string) => void
  createTab: (sessionId: string, name?: string, model?: string) => void
  deleteTab: (sessionId: string, tabId: string) => void
  setActiveTab: (sessionId: string, tabId: string) => void
  updateTab: (sessionId: string, tabId: string, updates: Partial<ChatTab>) => void
  renameTab: (sessionId: string, tabId: string, newName: string) => void
  renameSession: (sessionId: string, newName: string) => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setShowSettings: (show: boolean, section?: 'keys' | 'local' | 'memory' | 'appearance' | 'shortcuts' | 'data' | 'about') => void
  setShowSessionPalette: (show: boolean) => void
  setShowSearchPalette: (show: boolean) => void
  setPendingScrollMessageId: (messageId: string | null) => void
  setDefaultSettings: (updates: Partial<ChatTabSettings>) => void
  goBack: () => void
  goForward: () => void
}

function now() {
  return new Date().toISOString()
}

// Tracks the last payload synced with SQLite so rehydration never triggers a blind wipe/rewrite
let lastSyncedSerialized = ''

function resolvePreferredDefaultModel(): string {
  const keyState = useAPIKeyStore.getState()
  const endpoints = Array.isArray(keyState.endpoints) ? keyState.endpoints : []
  const enabledEp = endpoints.find(
    (ep) => ep && ep.enabled && ((ep.apiKey || '').trim().length > 0 || ep.kind === 'local'),
  )
  if (enabledEp) {
    const models = Array.isArray(enabledEp.models) ? enabledEp.models : []
    const hidden = new Set(Array.isArray(enabledEp.hiddenModels) ? enabledEp.hiddenModels : [])
    const visible = models.filter((m) => m && !hidden.has(m.id))
    if (visible[0]?.id) return upgradeDeprecatedModelId(visible[0].id)
    if (models[0]?.id) return upgradeDeprecatedModelId(models[0].id)
  }

  const candidateProviders: Provider[] = [
    keyState.provider,
    'google',
    'openai',
    'anthropic',
    'openrouter',
    'groq',
    'xai',
    'custom',
  ]
  for (const prov of candidateProviders) {
    const hasKey =
      (prov === 'google' && keyState.googleKey) ||
      (prov === 'openai' && keyState.openaiKey) ||
      (prov === 'anthropic' && keyState.anthropicKey) ||
      (prov === 'openrouter' && keyState.openrouterKey) ||
      (prov === 'groq' && keyState.groqKey) ||
      (prov === 'xai' && keyState.xaiKey) ||
      (prov === 'custom' && (keyState.customKey || keyState.customBaseUrl))
    if (hasKey) {
      const discovered = keyState.discoveredModels?.[prov]
      if (Array.isArray(discovered) && discovered.length > 0 && discovered[0]?.id) {
        return upgradeDeprecatedModelId(discovered[0].id)
      }
      return getDefaultModelForProvider(prov)
    }
  }

  return DEFAULT_MODEL
}

function createTabRecord(name = 'New Tab', model?: string, defaultSettings?: ChatTabSettings): ChatTab {
  const hasDefaults =
    defaultSettings &&
    ((defaultSettings.systemPrompt && defaultSettings.systemPrompt.trim().length > 0) ||
      typeof defaultSettings.temperature === 'number' ||
      typeof defaultSettings.maxTokens === 'number' ||
      typeof defaultSettings.thinkingEnabled === 'boolean')

  return {
    id: crypto.randomUUID(),
    name,
    model: upgradeDeprecatedModelId(model ?? resolvePreferredDefaultModel()),
    messages: [],
    ...(hasDefaults ? { settings: { ...defaultSettings } } : {}),
  }
}

function createSessionRecord(name = 'New Session', defaultSettings?: ChatTabSettings): Session {
  const timestamp = now()
  const tab = createTabRecord('New Tab', undefined, defaultSettings)

  return {
    id: crypto.randomUUID(),
    name,
    tabs: [tab],
    activeTabId: tab.id,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

function getNextSessionName(sessions: Session[]): string {
  const existingNumbers = sessions.map((session) => {
    const match = /^Session\s+(\d+)$/i.exec(session.name.trim())
    return match ? Number(match[1]) : 0
  })
  const nextNumber = Math.max(sessions.length, ...existingNumbers) + 1
  return `Session ${nextNumber}`
}

function normalizeTimestamp(value: unknown): string {
  if (typeof value === 'string' && value.length > 0) {
    return value
  }

  if (value instanceof Date) {
    return value.toISOString()
  }

  return now()
}

function normalizeTab(tab: ChatTab): ChatTab {
  const upgradedModel = upgradeDeprecatedModelId(tab.model)
  const normalized: ChatTab = {
    id: typeof tab.id === 'string' && tab.id.length > 0 ? tab.id : crypto.randomUUID(),
    name: typeof tab.name === 'string' && tab.name.trim() ? tab.name : 'New Tab',
    model: isSupportedModel(upgradedModel) ? upgradedModel : resolvePreferredDefaultModel(),
    messages: Array.isArray(tab.messages)
      ? tab.messages
          .map((message) => normalizeStoredMessage(message))
          .filter((message): message is ChatMessage => Boolean(message))
      : [],
  }
  if (tab.settings && typeof tab.settings === 'object') {
    normalized.settings = tab.settings
  }
  return normalized
}

function ensureSessionHasTab(session: Session): Session {
  const normalizedTabs = Array.isArray(session.tabs) ? session.tabs.map(normalizeTab) : []

  if (normalizedTabs.length > 0) {
    const activeTabId = normalizedTabs.some((tab) => tab.id === session.activeTabId)
      ? session.activeTabId
      : normalizedTabs[0].id

    return {
      ...session,
      name: typeof session.name === 'string' && session.name.trim() ? session.name : 'New Session',
      tabs: normalizedTabs,
      activeTabId,
      createdAt: normalizeTimestamp(session.createdAt),
      updatedAt: normalizeTimestamp(session.updatedAt),
    }
  }

  const freshTab = createTabRecord()
  return {
    ...session,
    name: typeof session.name === 'string' && session.name.trim() ? session.name : 'New Session',
    tabs: [freshTab],
    activeTabId: freshTab.id,
    createdAt: normalizeTimestamp(session.createdAt),
    updatedAt: now(),
  }
}

export const useChatStore = create<ChatStore>()(
  persist(
    (set, get) => ({
      sessions: [],
      activeSessionId: undefined,
      hydrated: false,
      initialized: false,
      backendSynced: false,
      sidebarCollapsed: false,
      showSettings: false,
      showSessionPalette: false,
      showSearchPalette: false,
      pendingScrollMessageId: null,
      defaultSettings: {},
      navHistory: [],
      navIndex: -1,

      initializeApp: () => {
        const state = get()

        if (state.initialized) {
          return
        }

        if (state.sessions.length === 0) {
          const initialSession = createSessionRecord()
          set({
            sessions: [initialSession],
            activeSessionId: initialSession.id,
            initialized: true,
          })
          return
        }

        const repairedSessions = state.sessions.map(ensureSessionHasTab)
        const hasActiveSession = repairedSessions.some((session) => session.id === state.activeSessionId)

        set({
          sessions: repairedSessions,
          activeSessionId: hasActiveSession ? state.activeSessionId : repairedSessions[0]?.id,
          initialized: true,
        })
      },

      setHydrated: (hydrated) => {
        set({ hydrated })
      },

      syncWithBackend: async () => {
        try {
          const res = await fetch(apiUrl('/api/chats'), { method: 'GET', cache: 'no-store' })
          if (!res.ok) return
          const data = (await res.json()) as {
            ok?: boolean
            offline?: boolean
            sessions?: Session[]
          }
          if (data.offline || !data.ok) return

          const remoteSessions = Array.isArray(data.sessions)
            ? data.sessions.map(ensureSessionHasTab)
            : []
          const remoteHasMessages = remoteSessions.some((s) =>
            s.tabs.some((t) => t.messages.length > 0),
          )
          const localSessions = get().sessions.map(ensureSessionHasTab)
          const localHasMessages = localSessions.some((s) =>
            s.tabs.some((t) => t.messages.length > 0),
          )

          // Prefer whichever copy actually has conversation history; never let an empty
          // fresh session overwrite an existing SQLite database.
          if (remoteSessions.length > 0 && (remoteHasMessages || !localHasMessages)) {
            const currentActive = get().activeSessionId
            const hasActive = remoteSessions.some((s) => s.id === currentActive)
            lastSyncedSerialized = JSON.stringify(remoteSessions)
            set({
              sessions: remoteSessions,
              activeSessionId: hasActive ? currentActive : remoteSessions[0].id,
              backendSynced: true,
              initialized: true,
            })
            return
          }

          if (localHasMessages) {
            lastSyncedSerialized = JSON.stringify(localSessions)
            await fetch(apiUrl('/api/chats'), {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sessions: localSessions }),
            })
          } else {
            lastSyncedSerialized = JSON.stringify(localSessions)
          }
          set({ backendSynced: true })
        } catch {
          // Offline or backend not yet started; stay on local IndexedDB cache
        }
      },

      replaceSessions: (sessions) => {
        const normalized = sessions.map(ensureSessionHasTab)
        if (normalized.length === 0) {
          const fallback = createSessionRecord()
          set({
            sessions: [fallback],
            activeSessionId: fallback.id,
          })
          return
        }
        const currentActive = get().activeSessionId
        const hasActive = normalized.some((s) => s.id === currentActive)
        set({
          sessions: normalized,
          activeSessionId: hasActive ? currentActive : normalized[0].id,
        })
      },

      createSession: (name) => {
        const sessionName = name?.trim() || getNextSessionName(get().sessions)
        const session = createSessionRecord(sessionName, get().defaultSettings)

        set((state) => ({
          sessions: [...state.sessions, session],
          activeSessionId: session.id,
          showSessionPalette: false,
        }))

        return session.id
      },

      deleteSession: (sessionId) => {
        set((state) => {
          const remainingSessions = state.sessions.filter((session) => session.id !== sessionId)

          if (remainingSessions.length === 0) {
            const fallbackSession = createSessionRecord()
            return {
              sessions: [fallbackSession],
              activeSessionId: fallbackSession.id,
            }
          }

          const nextActiveSessionId =
            state.activeSessionId === sessionId
              ? remainingSessions[0].id
              : state.activeSessionId

          return {
            sessions: remainingSessions,
            activeSessionId: nextActiveSessionId,
          }
        })
      },

      setActiveSession: (sessionId) => {
        set({ activeSessionId: sessionId })
      },

      createTab: (sessionId, name = 'New Tab', model) => {
        set((state) => ({
          sessions: state.sessions.map((session) => {
            if (session.id !== sessionId) {
              return session
            }

            if (name === 'New Tab') {
              const existingEmptyTab = session.tabs.find(
                (tab) => tab.name === 'New Tab' && tab.messages.length === 0,
              )

              if (existingEmptyTab) {
                return {
                  ...session,
                  activeTabId: existingEmptyTab.id,
                  updatedAt: now(),
                }
              }
            }

            const tab = createTabRecord(name, model, state.defaultSettings)

            return {
              ...session,
              tabs: [...session.tabs, tab],
              activeTabId: tab.id,
              updatedAt: now(),
            }
          }),
        }))
      },

      deleteTab: (sessionId, tabId) => {
        set((state) => ({
          sessions: state.sessions.map((session) => {
            if (session.id !== sessionId) {
              return session
            }

            const remainingTabs = session.tabs.filter((tab) => tab.id !== tabId)

            if (remainingTabs.length === 0) {
              const fallbackTab = createTabRecord()
              return {
                ...session,
                tabs: [fallbackTab],
                activeTabId: fallbackTab.id,
                updatedAt: now(),
              }
            }

            const nextActiveTabId = session.activeTabId === tabId ? remainingTabs[0].id : session.activeTabId

            return {
              ...session,
              tabs: remainingTabs,
              activeTabId: nextActiveTabId,
              updatedAt: now(),
            }
          }),
        }))
      },

      setActiveTab: (sessionId, tabId) => {
        set((state) => {
          const prevSession = state.sessions.find((s) => s.id === state.activeSessionId)
          const prevTabId = prevSession?.activeTabId
          let history = state.navHistory
          let index = state.navIndex

          if (prevSession && prevTabId && (prevSession.id !== sessionId || prevTabId !== tabId)) {
            if (history.length === 0) {
              history = [{ sessionId: prevSession.id, tabId: prevTabId }]
              index = 0
            }
            const truncated = history.slice(0, index + 1)
            const last = truncated[truncated.length - 1]
            if (!last || last.sessionId !== sessionId || last.tabId !== tabId) {
              truncated.push({ sessionId, tabId })
            }
            if (truncated.length > 40) {
              truncated.splice(0, truncated.length - 40)
            }
            history = truncated
            index = history.length - 1
          }

          return {
            navHistory: history,
            navIndex: index,
            sessions: state.sessions.map((session) =>
              session.id === sessionId
                ? { ...session, activeTabId: tabId, updatedAt: now() }
                : session,
            ),
          }
        })
      },

      updateTab: (sessionId, tabId, updates) => {
        set((state) => ({
          sessions: state.sessions.map((session) =>
            session.id === sessionId
              ? {
                  ...session,
                  tabs: session.tabs.map((tab) =>
                    tab.id === tabId ? { ...tab, ...updates } : tab,
                  ),
                  updatedAt: now(),
                }
              : session,
          ),
        }))
      },

      renameTab: (sessionId, tabId, newName) => {
        set((state) => ({
          sessions: state.sessions.map((session) =>
            session.id === sessionId
              ? {
                  ...session,
                  tabs: session.tabs.map((tab) =>
                    tab.id === tabId ? { ...tab, name: newName.trim() || 'Untitled' } : tab,
                  ),
                  updatedAt: now(),
                }
              : session,
          ),
        }))
      },

      renameSession: (sessionId, newName) => {
        set((state) => ({
          sessions: state.sessions.map((session) =>
            session.id === sessionId
              ? { ...session, name: newName.trim() || 'Untitled Session', updatedAt: now() }
              : session,
          ),
        }))
      },

      setSidebarCollapsed: (collapsed) => {
        set({ sidebarCollapsed: collapsed })
      },

      setShowSettings: (show, section) => {
        set(section ? { showSettings: show, settingsSection: section } : { showSettings: show })
      },

      setShowSessionPalette: (show) => {
        set({ showSessionPalette: show })
      },

      setShowSearchPalette: (show) => {
        set({ showSearchPalette: show })
      },

      setPendingScrollMessageId: (messageId) => {
        set({ pendingScrollMessageId: messageId })
      },

      setDefaultSettings: (updates) => {
        set((state) => ({
          defaultSettings: {
            ...state.defaultSettings,
            ...updates,
          },
        }))
      },

      goBack: () => {
        set((state) => {
          let idx = state.navIndex - 1
          while (idx >= 0) {
            const entry = state.navHistory[idx]
            const sess = state.sessions.find((s) => s.id === entry.sessionId)
            if (sess && sess.tabs.some((t) => t.id === entry.tabId)) {
              return {
                navIndex: idx,
                activeSessionId: entry.sessionId,
                sessions: state.sessions.map((s) =>
                  s.id === entry.sessionId ? { ...s, activeTabId: entry.tabId } : s,
                ),
              }
            }
            idx -= 1
          }
          return {}
        })
      },

      goForward: () => {
        set((state) => {
          let idx = state.navIndex + 1
          while (idx < state.navHistory.length) {
            const entry = state.navHistory[idx]
            const sess = state.sessions.find((s) => s.id === entry.sessionId)
            if (sess && sess.tabs.some((t) => t.id === entry.tabId)) {
              return {
                navIndex: idx,
                activeSessionId: entry.sessionId,
                sessions: state.sessions.map((s) =>
                  s.id === entry.sessionId ? { ...s, activeTabId: entry.tabId } : s,
                ),
              }
            }
            idx += 1
          }
          return {}
        })
      },
    }),
    {
      name: 'holocron-chat-store',
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => ({
        sessions: state.sessions,
        activeSessionId: state.activeSessionId,
        defaultSettings: state.defaultSettings,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHydrated(true)
      },
    },
  ),
)

// Debounced push of chat history changes to the Python SQLite backend
if (typeof window !== 'undefined') {
  let syncTimer: ReturnType<typeof setTimeout> | null = null

  useChatStore.subscribe((state, prevState) => {
    if (!state.backendSynced || state.sessions === prevState.sessions) {
      return
    }
    const serialized = JSON.stringify(state.sessions)
    if (serialized === lastSyncedSerialized) {
      return
    }
    lastSyncedSerialized = serialized
    if (syncTimer) clearTimeout(syncTimer)
    syncTimer = setTimeout(() => {
      void fetch(apiUrl('/api/chats'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessions: state.sessions }),
      }).catch(() => {
        // Ignore transient offline errors; IndexedDB retains the latest copy
      })
    }, 600)
  })
}
