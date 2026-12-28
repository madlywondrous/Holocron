'use client'

import React from 'react'
import { Download, Layers, Pencil, Settings, SquarePen, X } from 'lucide-react'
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

  const activeSession = React.useMemo(
    () => sessions.find((session) => session.id === activeSessionId),
    [sessions, activeSessionId]
  )

  const handleCreateTab = React.useCallback(() => {
    if (!activeSession) {
      return
    }
    // Always use "New Tab" as name, the store will handle checking for existing empty tabs
    createTab(activeSession.id, 'New Tab')
  }, [activeSession, createTab])

  const handleStartRename = React.useCallback((tabId: string, currentName: string) => {
    setRenamingTabId(tabId)
    setRenameValue(currentName)
  }, [])

  const handleFinishRename = React.useCallback((newValue: string) => {
    if (activeSession && renamingTabId && newValue.trim()) {
      renameTab(activeSession.id, renamingTabId, newValue.trim())
    }
    setRenamingTabId(null)
    setRenameValue('')
  }, [activeSession, renamingTabId, renameTab])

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

  // Focus input when renaming starts (Removed as we now use RenameDialog modal which handles focus)

  if (sidebarCollapsed) {
    return null
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-border/60 bg-card/35 backdrop-blur">
      <div className="flex items-center justify-between px-3 py-3 shrink-0 gap-2">
        <Button
          variant="secondary"
          onClick={handleCreateTab}
          disabled={!activeSession}
          className="flex-1 h-8 gap-2 justify-center px-3 text-xs font-medium transition-colors"
          title="New Chat"
          aria-label="New Chat"
        >
          <SquarePen className="h-3.5 w-3.5" strokeWidth={1.7} />
          <span>New Chat</span>
        </Button>

        <Button
          variant="secondary"
          size="icon"
          onClick={handleOpenSessions}
          className="h-8 w-8 shrink-0 transition-all duration-200"
          title="Open sessions (⌘/)"
          aria-label="Open sessions"
        >
          <Layers className="h-4 w-4" strokeWidth={1.7} />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-2">
        {!activeSession || activeSession.tabs.length === 0 ? (
          <div className="mt-6 text-center text-sm text-muted-foreground/80 px-3">
            <p>{activeSession ? 'Create a tab to begin chatting.' : 'Pick or create a session first.'}</p>
          </div>
        ) : (
          activeSession.tabs.map((tab) => (
            <div
              key={tab.id}
              className={cn(
                'group flex h-8 w-full items-center gap-2 rounded-lg border pl-2.5 pr-1 text-sm font-medium transition-all backdrop-blur-sm',
                activeSession.activeTabId === tab.id
                  ? 'border-primary/60 bg-primary/15 text-foreground shadow-sm'
                  : 'border-transparent bg-background/60 text-muted-foreground hover:text-foreground hover:bg-muted/40'
              )}
            >
              <>
                <span
                  onClick={() => setActiveTab(activeSession.id, tab.id)}
                  className="flex-1 truncate text-left cursor-pointer"
                >
                  {tab.name}
                </span>

                {/* Action Buttons - Reveal on Hover */}
                <div className="flex items-center gap-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 transition-opacity duration-200">
                  {/* Export Markdown Button */}
                  {tab.messages.length > 0 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        exportTabAsMarkdown(activeSession.name, tab)
                      }}
                      className="h-6 w-6 flex items-center justify-center text-muted-foreground hover:text-foreground bg-background border border-border/70 hover:bg-muted rounded-md transition-colors flex-shrink-0"
                      title="Export Markdown"
                      aria-label="Export tab as Markdown"
                    >
                      <Download className="h-3 w-3" strokeWidth={1.7} />
                    </button>
                  )}

                  {/* Rename Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handleStartRename(tab.id, tab.name)
                    }}
                    className="h-6 w-6 flex items-center justify-center text-muted-foreground hover:text-foreground bg-background border border-border/70 hover:bg-muted rounded-md transition-colors flex-shrink-0"
                    title="Rename"
                    aria-label="Rename tab"
                  >
                    <Pencil className="h-3 w-3" strokeWidth={1.7} />
                  </button>

                  {/* Delete Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setDeletingTabId(tab.id)
                    }}
                    className="h-6 w-6 flex items-center justify-center text-muted-foreground hover:text-destructive bg-background border border-border/70 hover:bg-destructive/10 rounded-md transition-colors flex-shrink-0"
                    title="Close tab"
                    aria-label="Close tab"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                  </button>
                </div>
              </>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-end gap-1 px-3 py-2 shrink-0">
        <Button
          variant="ghost"
          size="icon"
          onClick={handleOpenSettings}
          className="h-8 w-8 text-muted-foreground transition-all duration-200"
          aria-label="Open settings"
          title="Settings & API Keys"
        >
          <Settings className="h-4 w-4" strokeWidth={1.7} />
        </Button>
      </div>

      {renamingTabId && (
        <RenameDialog
          title="Rename Tab"
          initialValue={renameValue}
          onConfirm={handleFinishRename}
          onCancel={handleCancelRename}
        />
      )}

      {deletingTabId && (
        <ConfirmDialog
          title="Close Tab"
          message="Close this tab and delete its conversation history?"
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