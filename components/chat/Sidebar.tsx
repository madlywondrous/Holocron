'use client'

import React from 'react'
import { ArrowLeft, ArrowRight, Download, Layers, MoreHorizontal, PanelLeftClose, Pencil, Search, Settings, SquarePen, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { RenameDialog } from '@/components/ui/rename-dialog'
import { getMessageTimestamp } from '@/lib/chat'
import { exportTabAsMarkdown } from '@/lib/chat-export'
import { useChatStore, type ChatTab } from '@/lib/store'
import { cn } from '@/lib/utils'

function getTabDateGroup(tab: ChatTab, fallbackIso?: string): 'Today' | 'Yesterday' | 'Older' {
  const lastMsg = Array.isArray(tab.messages) && tab.messages.length > 0
    ? tab.messages[tab.messages.length - 1]
    : undefined
  const iso = (lastMsg ? getMessageTimestamp(lastMsg) : null) ?? fallbackIso
  if (!iso) return 'Today'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Today'

  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000
  const t = d.getTime()
  if (t >= startOfToday) return 'Today'
  if (t >= startOfYesterday) return 'Yesterday'
  return 'Older'
}

export function Sidebar() {
  const sessions = useChatStore((s) => s.sessions)
  const activeSessionId = useChatStore((s) => s.activeSessionId)
  const sidebarCollapsed = useChatStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useChatStore((s) => s.setSidebarCollapsed)
  const navHistory = useChatStore((s) => s.navHistory)
  const navIndex = useChatStore((s) => s.navIndex)
  const goBack = useChatStore((s) => s.goBack)
  const goForward = useChatStore((s) => s.goForward)
  const canGoBack = navIndex > 0
  const canGoForward = navIndex >= 0 && navIndex < navHistory.length - 1
  const createTab = useChatStore((s) => s.createTab)
  const setActiveTab = useChatStore((s) => s.setActiveTab)
  const deleteTab = useChatStore((s) => s.deleteTab)
  const renameTab = useChatStore((s) => s.renameTab)

  const setShowSessionPalette = useChatStore((s) => s.setShowSessionPalette)
  const setShowSearchPalette = useChatStore((s) => s.setShowSearchPalette)
  const setShowSettings = useChatStore((s) => s.setShowSettings)

  const handleOpenSessions = React.useCallback(() => {
    setShowSearchPalette(false)
    setShowSessionPalette(true)
  }, [setShowSearchPalette, setShowSessionPalette])

  const handleOpenSearch = React.useCallback(() => {
    setShowSessionPalette(false)
    setShowSearchPalette(true)
  }, [setShowSearchPalette, setShowSessionPalette])

  const handleOpenSettings = React.useCallback(() => {
    setShowSettings(true)
  }, [setShowSettings])

  const [renamingTabId, setRenamingTabId] = React.useState<string | null>(null)
  const [renameValue, setRenameValue] = React.useState('')
  const [deletingTabId, setDeletingTabId] = React.useState<string | null>(null)
  const [menuTabId, setMenuTabId] = React.useState<string | null>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (!menuTabId) return
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuTabId(null)
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuTabId(null)
    }
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [menuTabId])

  const activeSession = React.useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId],
  )

  const handleCreateTab = React.useCallback(() => {
    if (!activeSession) return
    createTab(activeSession.id, 'New Tab')
  }, [activeSession, createTab])

  const handleStartRename = React.useCallback((tabId: string, currentName: string) => {
    setMenuTabId(null)
    setRenamingTabId(tabId)
    setRenameValue(currentName)
  }, [])

  const handleFinishRename = React.useCallback(
    (newValue: string) => {
      if (activeSession && renamingTabId && newValue.trim()) {
        renameTab(activeSession.id, renamingTabId, newValue.trim())
      }
      setRenamingTabId(null)
      setRenameValue('')
    },
    [activeSession, renamingTabId, renameTab],
  )

  const handleCancelRename = React.useCallback(() => {
    setRenamingTabId(null)
    setRenameValue('')
  }, [])

  const handleConfirmDeleteTab = React.useCallback(() => {
    if (activeSession && deletingTabId) {
      deleteTab(activeSession.id, deletingTabId)
    }
    setDeletingTabId(null)
  }, [activeSession, deletingTabId, deleteTab])

  if (sidebarCollapsed) {
    return null
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-border/65 bg-card">
      {/* Native macOS traffic-light drag strip + navigation & sidebar controls */}
      <div
        data-tauri-drag-region
        className="holocron-sidebar-top flex shrink-0 items-center justify-end gap-0 px-1.5 select-none"
      >
        <button
          type="button"
          disabled={!canGoBack}
          onClick={goBack}
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-20 disabled:hover:bg-transparent"
          title="Back"
          aria-label="Back"
        >
          <ArrowLeft className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          disabled={!canGoForward}
          onClick={goForward}
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-20 disabled:hover:bg-transparent"
          title="Forward"
          aria-label="Forward"
        >
          <ArrowRight className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={handleOpenSearch}
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted/60 hover:text-foreground"
          title="Search (⌘K)"
          aria-label="Search chats"
        >
          <Search className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={handleOpenSessions}
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted/60 hover:text-foreground"
          title="Sessions (⌘/)"
          aria-label="Open sessions"
        >
          <Layers className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => setSidebarCollapsed(true)}
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground/80 transition-colors hover:bg-muted/60 hover:text-foreground"
          title="Collapse sidebar (⌘B)"
          aria-label="Collapse sidebar"
        >
          <PanelLeftClose className="h-[15px] w-[15px]" strokeWidth={1.75} />
        </button>
      </div>

      <div className="px-2 pb-1.5 pt-1.5 shrink-0">
        <button
          type="button"
          onClick={handleCreateTab}
          disabled={!activeSession}
          className="flex h-8 w-full items-center justify-center gap-2 rounded-lg bg-secondary px-3 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
          title="New Chat"
          aria-label="New Chat"
        >
          <SquarePen className="h-3.5 w-3.5" strokeWidth={1.7} />
          <span>New Chat</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-2 scrollbar-thin">
        {!activeSession || activeSession.tabs.length === 0 ? (
          <div className="mt-6 text-center text-xs text-muted-foreground/80 px-3">
            <p>{activeSession ? 'Create a chat to begin.' : 'Pick or create a session first.'}</p>
          </div>
        ) : (
          (() => {
            const grouped: Record<'Today' | 'Yesterday' | 'Older', ChatTab[]> = {
              Today: [],
              Yesterday: [],
              Older: [],
            }
            for (const tab of activeSession.tabs) {
              grouped[getTabDateGroup(tab, activeSession.updatedAt)].push(tab)
            }
            const showHeaders = activeSession.tabs.length > 2
            const order: Array<'Today' | 'Yesterday' | 'Older'> = ['Today', 'Yesterday', 'Older']

            return order
              .filter((label) => grouped[label].length > 0)
              .map((label) => (
                <div key={label} className="space-y-0.5">
                  {showHeaders && (
                    <div className="px-2.5 pb-0.5 pt-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/65 select-none">
                      {label}
                    </div>
                  )}
                  {grouped[label].map((tab) => {
            const isActive = activeSession.activeTabId === tab.id
            const isMenuOpen = menuTabId === tab.id

            return (
              <div
                key={tab.id}
                ref={isMenuOpen ? menuRef : undefined}
                className={cn(
                  'group relative flex h-8 w-full items-center gap-1 rounded-lg pl-2.5 pr-1 text-[13px] transition-colors',
                  isActive
                    ? 'bg-secondary font-medium text-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab(activeSession.id, tab.id)}
                  className="min-w-0 flex-1 truncate text-left"
                >
                  {tab.name}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setMenuTabId((prev) => (prev === tab.id ? null : tab.id))
                  }}
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-background/70 hover:text-foreground',
                    isMenuOpen
                      ? 'opacity-100 bg-background/70 text-foreground'
                      : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
                  )}
                  title="Chat actions"
                  aria-label="Chat actions"
                  aria-expanded={isMenuOpen}
                >
                  <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.7} />
                </button>

                {isMenuOpen && (
                  <div className="absolute right-1 top-full z-40 mt-1 w-40 rounded-xl border border-border/80 bg-popover/95 p-1 shadow-xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleStartRename(tab.id, tab.name)
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground"
                    >
                      <Pencil className="h-3 w-3 text-muted-foreground" strokeWidth={1.7} />
                      <span>Rename</span>
                    </button>

                    {tab.messages.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setMenuTabId(null)
                          exportTabAsMarkdown(activeSession.name, tab)
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground"
                      >
                        <Download className="h-3 w-3 text-muted-foreground" strokeWidth={1.7} />
                        <span>Export Markdown</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setMenuTabId(null)
                        setDeletingTabId(tab.id)
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-destructive transition-colors hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.7} />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            )
          })}
                </div>
              ))
          })()
        )}
      </div>

      <div className="border-t border-border/45 px-1.5 py-1 shrink-0">
        <button
          type="button"
          onClick={handleOpenSettings}
          className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
          aria-label="Open settings"
          title="Settings"
        >
          <Settings className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
          <span>Settings</span>
        </button>
      </div>

      {renamingTabId && (
        <RenameDialog
          title="Rename chat"
          initialValue={renameValue}
          onConfirm={handleFinishRename}
          onCancel={handleCancelRename}
        />
      )}

      {deletingTabId && (
        <ConfirmDialog
          title="Close chat?"
          message="Messages in this tab will be removed."
          confirmLabel="Close"
          cancelLabel="Cancel"
          variant="danger"
          onConfirm={handleConfirmDeleteTab}
          onCancel={() => setDeletingTabId(null)}
        />
      )}
    </div>
  )
}
