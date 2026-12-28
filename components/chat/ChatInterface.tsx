'use client'

import { useEffect, useMemo } from 'react'
import { ChatContainer } from '@/components/chat/ChatContainer'
import { useChatStore } from '@/lib/store'
import { useAPIKeyStore } from '@/lib/api-key-store'

export function ChatInterface() {
  const sessions = useChatStore((s) => s.sessions)
  const activeSessionId = useChatStore((s) => s.activeSessionId)
  const chatHydrated = useChatStore((s) => s.hydrated)
  const keysHydrated = useAPIKeyStore((s) => s.hydrated)
  const initializeApp = useChatStore((s) => s.initializeApp)

  const hydrated = chatHydrated && keysHydrated

  // Safety net: never let a slow/blocked WebView IndexedDB leave the UI stuck loading forever
  useEffect(() => {
    if (hydrated) return
    const timer = window.setTimeout(() => {
      if (!useChatStore.getState().hydrated) {
        useChatStore.getState().setHydrated(true)
      }
      if (!useAPIKeyStore.getState().hydrated) {
        useAPIKeyStore.getState().setHydrated(true)
      }
    }, 2000)
    return () => window.clearTimeout(timer)
  }, [hydrated])

  useEffect(() => {
    if (hydrated) {
      initializeApp()
    }
  }, [hydrated, initializeApp])

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId],
  )

  const activeTab = useMemo(
    () => activeSession?.tabs.find((tab) => tab.id === activeSession.activeTabId),
    [activeSession],
  )

  if (!hydrated) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading Holocron...</p>
      </div>
    )
  }

  if (!activeSession || !activeTab) {
    return (
      <div className="flex flex-1 items-center justify-center px-6">
        <div className="text-center space-y-3">
          <p className="text-sm font-semibold text-foreground">Holocron is ready</p>
          <p className="text-sm text-muted-foreground/70">Open settings, add your API key, and start chatting.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <ChatContainer
        key={`${activeSession.id}:${activeTab.id}`}
        sessionId={activeSession.id}
        tabId={activeTab.id}
      />
    </div>
  )
}
