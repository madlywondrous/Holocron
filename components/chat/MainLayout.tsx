'use client'

import { Sidebar } from '@/components/chat/Sidebar'
import { SettingsView } from '@/components/chat/SettingsView'
import { SessionsSpotlight } from '@/components/chat/SessionsSpotlight'
import { SearchSpotlight } from '@/components/chat/SearchSpotlight'
import { TopBar } from '@/components/chat/TopBar'
import { ToastContainer, useToast } from '@/components/ui/toast'
import { getMessageText } from '@/lib/chat'
import { useChatStore } from '@/lib/store'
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
  const { sidebarCollapsed, showSettings, setShowSettings, setShowSearchPalette, setShowSessionPalette, showSearchPalette, showSessionPalette, hydrated: chatHydrated, syncWithBackend } = useChatStore()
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
      const isMod = e.metaKey || e.ctrlKey

      // ⌘K — toggle search
      if (isMod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setShowSessionPalette(false)
        setShowSettings(false)
        setShowSearchPalette(!showSearchPalette)
        return
      }

      // ⌘/ — toggle session palette
      if (isMod && e.key === '/') {
        e.preventDefault()
        setShowSearchPalette(false)
        setShowSettings(false)
        setShowSessionPalette(!showSessionPalette)
        return
      }

      // ⌘, — toggle settings
      if (isMod && e.key === ',') {
        e.preventDefault()
        setShowSearchPalette(false)
        setShowSessionPalette(false)
        setShowSettings(!showSettings)
        return
      }

      // ⌘N — new chat tab in active session
      if (isMod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        const state = useChatStore.getState()
        if (isConfigured && state.activeSessionId) {
          e.preventDefault()
          state.createTab(state.activeSessionId, 'New Tab')
          return
        }
      }

      // ⌘⇧C — copy last assistant reply
      if (isMod && e.shiftKey && e.key.toLowerCase() === 'c') {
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
  }, [isConfigured, toast, showSettings, showSearchPalette, showSessionPalette, setShowSettings, setShowSearchPalette, setShowSessionPalette])

  return (
    <ToastContext.Provider value={toast}>
      <div className="flex h-dvh flex-col bg-background overflow-hidden">
        <TopBar />
        <ToastContainer toasts={toast.toasts} onRemove={toast.removeToast} />
        <SettingsView />
        <SessionsSpotlight />
        <SearchSpotlight />

        <div className="flex flex-1 overflow-hidden min-h-0">
          <aside
            className={cn(
              'transition-[width] duration-[240ms] ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden flex-shrink-0 min-h-0',
              effectiveSidebarCollapsed ? 'w-0' : 'w-[260px]'
            )}
          >
            <Sidebar />
          </aside>

          <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-background overflow-hidden relative transition-all duration-300">
            {children}
          </main>
        </div>
      </div>
    </ToastContext.Provider>
  )
}
