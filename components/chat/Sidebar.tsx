'use client'

import React from 'react'
import { Download, Layers, MoreHorizontal, Pencil, Settings, SquarePen, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { RenameDialog } from '@/components/ui/rename-dialog'
import { exportTabAsMarkdown } from '@/lib/chat-export'
import { useChatStore } from '@/lib/store'
import { cn } from '@/lib/utils'

export function Sidebar() {
  const sessions = useChatStore((s) => s.sessions)
  const activeSessionId = useChatStore((s) => s.activeSessionId)
  const sidebarCollapsed = useChatStore((s) => s.sidebarCollapsed)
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
    <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-border/70 bg-card">
      <div className="flex items-center justify-between px-2.5 py-2.5 shrink-0 gap-1.5">
        <Button
          variant="secondary"
          onClick={handleCreateTab}
          disabled={!activeSession}
          className="flex-1 h-8 gap-2 justify-center px-3 text-xs font-medium"
          title="New Chat"
          aria-label="New Chat"
        >
          <SquarePen className="h-3.5 w-3.5" strokeWidth={1.7} />
          <span>New Chat</span>
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={handleOpenSessions}
          className="h-8 w-8 shrink-0 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          title="Sessions (⌘/)"
          aria-label="Open sessions"
        >
          <Layers className="h-4 w-4" strokeWidth={1.7} />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5 scrollbar-thin">
        {!activeSession || activeSession.tabs.length === 0 ? (
          <div className="mt-6 text-center text-xs text-muted-foreground/80 px-3">
            <p>{activeSession ? 'Create a chat to begin.' : 'Pick or create a session first.'}</p>
          </div>
        ) : (
          activeSession.tabs.map((tab) => {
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
          })
        )}
      </div>

      <div className="flex items-center justify-end gap-1 px-2.5 py-2 shrink-0">
        <Button
          variant="ghost"
          size="icon"
          onClick={handleOpenSettings}
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
          aria-label="Open settings"
          title="Settings"
        >
          <Settings className="h-4 w-4" strokeWidth={1.7} />
        </Button>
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
