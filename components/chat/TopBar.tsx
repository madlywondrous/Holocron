'use client'

import { useMemo, useCallback } from 'react'
import {
  Activity,
  PanelLeft,
  PanelLeftClose,
  Search,
  Settings,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HolocronLogo } from '@/components/ui/holocron-logo'
import { hasConfiguredProvider, useAPIKeyStore } from '@/lib/api-key-store'
import { useChatStore } from '@/lib/store'
import { cn } from '@/lib/utils'

interface TopBarProps {
  onToggleTimeline?: () => void
  showTimeline?: boolean
}

export function TopBar({ onToggleTimeline, showTimeline }: TopBarProps = {}) {
  const sessions = useChatStore((s) => s.sessions)
  const activeSessionId = useChatStore((s) => s.activeSessionId)
  const sidebarCollapsed = useChatStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useChatStore((s) => s.setSidebarCollapsed)
  const setShowSearchPalette = useChatStore((s) => s.setShowSearchPalette)
  const setShowSessionPalette = useChatStore((s) => s.setShowSessionPalette)
  const setShowSettings = useChatStore((s) => s.setShowSettings)
  const isConfigured = useAPIKeyStore(hasConfiguredProvider)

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
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-xl">
      <div className="flex h-11 items-center justify-between gap-3 px-2 sm:px-3">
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
              <HolocronLogo className="h-[20px] w-[20px] text-foreground/90 group-hover:hidden transition-opacity" />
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

          <span className="text-sm font-semibold text-border select-none">/</span>

          <span className="truncate text-sm font-semibold uppercase tracking-[0.08em] text-foreground/85">
            {isConfigured ? tabName.toUpperCase() : 'HOLOCRON'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isConfigured ? (
            <>
              <button
                type="button"
                onClick={handleOpenSearch}
                className="flex h-7 w-40 sm:w-52 items-center gap-2 rounded-md border border-border/60 bg-secondary/70 px-2.5 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                title="Search (⌘K)"
                aria-label="Search"
              >
                <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                <span className="flex-1 text-left truncate">Search...</span>
                <kbd className="hidden sm:inline rounded border border-border/60 bg-background/60 px-1 py-0.5 text-[10px] font-mono text-muted-foreground/80">
                  ⌘K
                </kbd>
              </button>

              {onToggleTimeline && activeSession && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onToggleTimeline}
                  className={cn(
                    'h-8 w-8 rounded-md text-muted-foreground transition-all duration-200',
                    showTimeline ? 'bg-secondary text-foreground ring-2 ring-primary/50' : '',
                  )}
                  aria-label="Toggle Prompt Timeline"
                  title="Prompt Timeline"
                >
                  <Activity className="h-4 w-4" strokeWidth={1.7} />
                </Button>
              )}
            </>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              onClick={handleOpenSettings}
              className="h-8 w-8 text-muted-foreground hover:text-foreground transition-colors"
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
