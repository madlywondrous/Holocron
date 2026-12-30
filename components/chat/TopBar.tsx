'use client'

import { useMemo, useCallback, useEffect, useRef, useState } from 'react'
import {
  Download,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Search,
  Settings,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { HolocronLogo } from '@/components/ui/holocron-logo'
import { RenameDialog } from '@/components/ui/rename-dialog'
import { hasConfiguredProvider, useAPIKeyStore } from '@/lib/api-key-store'
import { exportTabAsMarkdown } from '@/lib/chat-export'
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
  const renameTab = useChatStore((s) => s.renameTab)
  const deleteTab = useChatStore((s) => s.deleteTab)
  const isConfigured = useAPIKeyStore(hasConfiguredProvider)
  const searchBinding = useShortcutsStore((s) => s.bindings.search)
  const searchShortcutLabel = formatShortcut(searchBinding)
  const [isTauri, setIsTauri] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setIsTauri(typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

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
  const showLeadingLogo = !isConfigured || sidebarCollapsed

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
      className="sticky top-0 z-30 border-b border-border/50 bg-background/90 backdrop-blur-xl select-none"
    >
      <div
        data-tauri-drag-region
        className="holocron-topbar-inner flex items-center justify-between gap-2.5"
      >
        <div className="flex min-w-0 items-center gap-2">
          {showLeadingLogo && (
            <>
              {isConfigured ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setSidebarCollapsed(false)}
                  className="group h-6 w-auto min-w-[20px] px-0.5 flex-shrink-0 text-muted-foreground transition-all duration-200"
                  aria-label="Expand sidebar"
                  title="Expand sidebar"
                >
                  <HolocronLogo className="h-[17px] w-[17px] text-foreground/90 group-hover:hidden transition-opacity" />
                  <PanelLeft className="h-4 w-4 hidden group-hover:block" strokeWidth={1.7} />
                </Button>
              ) : (
                <div className="flex h-6 w-auto px-0.5 flex-shrink-0 items-center justify-center">
                  <HolocronLogo className="h-[17px] w-[17px] text-foreground/90" />
                </div>
              )}
            </>
          )}

          <span className="text-[14px] leading-none font-medium text-muted-foreground/65 select-none">/</span>

          <span
            className={
              isConfigured
                ? 'truncate text-[13px] leading-none font-medium text-foreground/90'
                : 'truncate text-[13px] leading-none font-semibold uppercase tracking-[0.08em] text-foreground/85'
            }
          >
            {isConfigured ? tabName : 'HOLOCRON'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isConfigured ? (
            <>
              {sidebarCollapsed && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleOpenSearch}
                  className="h-6 w-6 text-muted-foreground hover:text-foreground transition-colors"
                  title={`Search (${searchShortcutLabel})`}
                  aria-label="Search"
                >
                  <Search className="h-[15px] w-[15px]" strokeWidth={1.75} />
                </Button>
              )}

              {activeSession && activeTab && (
                <div ref={menuRef} className="relative">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setMenuOpen((prev) => !prev)}
                    className="h-6 w-6 text-muted-foreground/80 hover:text-foreground transition-colors"
                    aria-label="Chat actions"
                    aria-expanded={menuOpen}
                    title="Chat actions"
                  >
                    <MoreHorizontal className="h-[15px] w-[15px]" strokeWidth={1.75} />
                  </Button>

                  {menuOpen && (
                    <div className="absolute right-0 top-full z-40 mt-1.5 w-40 rounded-xl border border-border/80 bg-popover/95 p-1 shadow-xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false)
                          setRenameValue(activeTab.name)
                          setRenaming(true)
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground"
                      >
                        <Pencil className="h-3 w-3 text-muted-foreground" strokeWidth={1.7} />
                        <span>Rename</span>
                      </button>

                      {activeTab.messages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false)
                            exportTabAsMarkdown(activeSession.name, activeTab)
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground"
                        >
                          <Download className="h-3 w-3 text-muted-foreground" strokeWidth={1.7} />
                          <span>Export Markdown</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false)
                          setConfirmDelete(true)
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-destructive transition-colors hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.7} />
                        <span>Delete</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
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

      {activeSession && activeTab && (
        <>
          {renaming && (
            <RenameDialog
              title="Rename chat"
              initialValue={renameValue}
              onConfirm={(next) => {
                if (next.trim()) {
                  renameTab(activeSession.id, activeTab.id, next.trim())
                }
                setRenaming(false)
              }}
              onCancel={() => setRenaming(false)}
            />
          )}
          {confirmDelete && (
            <ConfirmDialog
              title="Delete chat?"
              message={`Delete "${activeTab.name}" and its messages? This cannot be undone.`}
              confirmLabel="Delete"
              cancelLabel="Cancel"
              variant="danger"
              onConfirm={() => {
                deleteTab(activeSession.id, activeTab.id)
                setConfirmDelete(false)
              }}
              onCancel={() => setConfirmDelete(false)}
            />
          )}
        </>
      )}
    </header>
  )
}
