'use client'

import { Sidebar } from '@/components/chat/Sidebar'
import { SettingsView } from '@/components/chat/SettingsView'
import { SessionsSpotlight } from '@/components/chat/SessionsSpotlight'
import { SearchSpotlight } from '@/components/chat/SearchSpotlight'
import { TopBar } from '@/components/chat/TopBar'
import { ToastContainer, useToast } from '@/components/ui/toast'
import { getMessageText } from '@/lib/chat'
import { useChatStore } from '@/lib/store'
import { matchesShortcut, useShortcutsStore } from '@/lib/shortcuts-store'
import { hasConfiguredProvider, useAPIKeyStore } from '@/lib/api-key-store'
import { cn } from '@/lib/utils'
import { createContext, useContext, useEffect } from 'react'

const ToastContext = createContext<ReturnType<typeof useToast> | null>(null)

export function useAppToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useAppToast must be used within MainLayout')
  }
  return context
}

export function MainLayout({ children }: { children: React.ReactNode }) {
  const { sidebarCollapsed, setSidebarCollapsed, showSettings, setShowSettings, setShowSearchPalette, setShowSessionPalette, showSearchPalette, showSessionPalette, hydrated: chatHydrated, syncWithBackend } = useChatStore()
  const bindings = useShortcutsStore((s) => s.bindings)
  const isConfigured = useAPIKeyStore(hasConfiguredProvider)
  const keysHydrated = useAPIKeyStore((s) => s.hydrated)
  const effectiveSidebarCollapsed = !keysHydrated || !isConfigured || sidebarCollapsed
  const toast = useToast()

  useEffect(() => {
    if (!chatHydrated) return
    void syncWithBackend()
  }, [chatHydrated, syncWithBackend])

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip global shortcuts while the user is recording a new key binding in Settings
      if (document.querySelector('[data-recording-shortcut="true"]')) {
        return
      }

      // Search
      if (matchesShortcut(e, bindings.search)) {
        e.preventDefault()
        setShowSessionPalette(false)
        setShowSettings(false)
        setShowSearchPalette(!showSearchPalette)
        return
      }

      // Sessions
      if (matchesShortcut(e, bindings.sessions)) {
        e.preventDefault()
        setShowSearchPalette(false)
        setShowSettings(false)
        setShowSessionPalette(!showSessionPalette)
        return
      }

      // Toggle sidebar
      if (matchesShortcut(e, bindings.toggleSidebar)) {
        if (isConfigured) {
          e.preventDefault()
          setSidebarCollapsed(!useChatStore.getState().sidebarCollapsed)
          return
        }
      }

      // Settings
      if (matchesShortcut(e, bindings.settings)) {
        e.preventDefault()
        setShowSearchPalette(false)
        setShowSessionPalette(false)
        setShowSettings(!showSettings)
        return
      }

      // New chat tab in active session
      if (matchesShortcut(e, bindings.newTab)) {
        const state = useChatStore.getState()
        if (isConfigured && state.activeSessionId) {
          e.preventDefault()
          state.createTab(state.activeSessionId, 'New Tab')
          return
        }
      }

      // Copy last assistant reply
      if (matchesShortcut(e, bindings.copyLastReply)) {
        const state = useChatStore.getState()
        const session = state.sessions.find((s) => s.id === state.activeSessionId)
        const tab = session?.tabs.find((t) => t.id === session.activeTabId)
        const lastAssistant = tab?.messages
          ? [...tab.messages].reverse().find((m) => m.role === 'assistant')
          : undefined
        if (lastAssistant) {
          const text = getMessageText(lastAssistant)
          if (text) {
            e.preventDefault()
            void navigator.clipboard
              .writeText(text)
              .then(() => toast.addToast('Copied', 'success'))
              .catch(() => toast.addToast('Copy failed', 'error'))
            return
          }
        }
      }

      // Escape — close any open overlay (unless a child confirmation/rename dialog is open)
      if (e.key === 'Escape') {
        if (document.querySelector('[role="dialog"]')) {
          return
        }
        if (showSettings) {
          setShowSettings(false)
          return
        }
        if (showSearchPalette) {
          setShowSearchPalette(false)
          return
        }
        if (showSessionPalette) {
          setShowSessionPalette(false)
          return
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [bindings, isConfigured, toast, showSettings, showSearchPalette, showSessionPalette, setSidebarCollapsed, setShowSettings, setShowSearchPalette, setShowSessionPalette])

  return (
    <ToastContext.Provider value={toast}>
      <div
        data-sidebar-open={!effectiveSidebarCollapsed ? 'true' : 'false'}
        className="flex h-dvh bg-background overflow-hidden"
      >
        <ToastContainer toasts={toast.toasts} onRemove={toast.removeToast} />
        <SettingsView />
        <SessionsSpotlight />
        <SearchSpotlight />

        <aside
          className={cn(
            'transition-[width] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden flex-shrink-0 min-h-0',
            effectiveSidebarCollapsed ? 'w-0' : 'w-[252px]'
          )}
        >
          <Sidebar />
        </aside>

        <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden bg-background">
          <TopBar />
          <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-background overflow-hidden relative transition-all duration-300">
            {children}
          </main>
        </div>
      </div>
    </ToastContext.Provider>
  )
}
