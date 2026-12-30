'use client'

import { useMemo, useCallback, useEffect, useState } from 'react'
import {
  PanelLeft,
  PanelLeftClose,
  Search,
  Settings,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HolocronLogo } from '@/components/ui/holocron-logo'
import { hasConfiguredProvider, useAPIKeyStore } from '@/lib/api-key-store'
import { useChatStore } from '@/lib/store'
import { formatShortcut, useShortcutsStore } from '@/lib/shortcuts-store'

export function TopBar() {
  const sessions = useChatStore((s) => s.sessions)
  const activeSessionId = useChatStore((s) => s.activeSessionId)
  const sidebarCollapsed = useChatStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useChatStore((s) => s.setSidebarCollapsed)
  const setShowSearchPalette = useChatStore((s) => s.setShowSearchPalette)
  const setShowSessionPalette = useChatStore((s) => s.setShowSessionPalette)
  const setShowSettings = useChatStore((s) => s.setShowSettings)
  const isConfigured = useAPIKeyStore(hasConfiguredProvider)
  const searchBinding = useShortcutsStore((s) => s.bindings.search)
  const searchShortcutLabel = formatShortcut(searchBinding)
  const [isTauri, setIsTauri] = useState(false)

  useEffect(() => {
    setIsTauri(typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)
  }, [])

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [activeSessionId, sessions],
  )

  const activeTab = useMemo(() => {
    if (!activeSession?.activeTabId) {
      return undefined
    }

    return activeSession.tabs.find((tab) => tab.id === activeSession.activeTabId)
  }, [activeSession])

  const tabName = activeTab?.name ?? 'New Tab'

  const handleOpenSearch = useCallback(() => {
    setShowSessionPalette(false)
    setShowSearchPalette(true)
  }, [setShowSearchPalette, setShowSessionPalette])

  const handleOpenSettings = useCallback(() => {
    setShowSettings(true)
  }, [setShowSettings])

  return (
    <header
      data-tauri-drag-region
      className="sticky top-0 z-30 border-b border-border/70 bg-card/90 backdrop-blur-xl select-none"
    >
      <div
        data-tauri-drag-region
        className={`flex items-center justify-between gap-2.5 px-2 sm:px-3 ${
          isTauri ? 'h-[38px] pl-[88px] sm:pl-[88px]' : 'h-11'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {isConfigured ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="group -mr-1.5 h-8 w-8 flex-shrink-0 text-muted-foreground transition-all duration-200"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <HolocronLogo className={`${isTauri ? 'h-[20px] w-[20px]' : 'h-[20px] w-[20px]'} text-foreground/90 group-hover:hidden transition-opacity`} />
              {sidebarCollapsed ? (
                <PanelLeft className="h-4 w-4 hidden group-hover:block" strokeWidth={1.7} />
              ) : (
                <PanelLeftClose className="h-4 w-4 hidden group-hover:block" strokeWidth={1.7} />
              )}
            </Button>
          ) : (
            <div className="flex h-8 w-8 -mr-1.5 flex-shrink-0 items-center justify-center">
              <HolocronLogo className="h-[20px] w-[20px] text-foreground/90" />
            </div>
          )}

          <span className="text-[15px] font-semibold text-border select-none">/</span>

          <span
            className={
              isConfigured
                ? 'truncate text-[14px] font-medium text-foreground/90'
                : 'truncate text-[15px] font-semibold uppercase tracking-[0.08em] text-foreground/85'
            }
          >
            {isConfigured ? tabName : 'HOLOCRON'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isConfigured ? (
            <>
              <button
                type="button"
                onClick={handleOpenSearch}
                className={`flex w-40 sm:w-52 items-center gap-2 rounded-md border border-border/70 bg-background/70 px-2.5 text-xs text-muted-foreground hover:border-primary/40 hover:bg-background hover:text-foreground transition-colors ${
                  isTauri ? 'h-6 text-[11px]' : 'h-7'
                }`}
                title={`Search (${searchShortcutLabel})`}
                aria-label="Search"
              >
                <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                <span className="flex-1 text-left truncate">Search...</span>
                <kbd className="hidden sm:inline rounded border border-border/60 bg-background/60 px-1 py-0.5 text-[10px] font-mono text-muted-foreground/80">
                  {searchShortcutLabel}
                </kbd>
              </button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              onClick={handleOpenSettings}
              className={`text-muted-foreground hover:text-foreground transition-colors ${
                isTauri ? 'h-7 w-7' : 'h-8 w-8'
              }`}
              aria-label="Open settings"
              title="Settings"
            >
              <Settings className="h-4 w-4" strokeWidth={1.7} />
            </Button>
          )}
        </div>
      </div>
    </header>
  )
}
