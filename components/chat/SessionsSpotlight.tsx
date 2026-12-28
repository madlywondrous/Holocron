'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Pencil, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useChatStore } from '@/lib/store'
import { cn } from '@/lib/utils'

export function SessionsSpotlight() {
  const { showSessionPalette, setShowSessionPalette, sessions, activeSessionId, setActiveSession, createSession, deleteSession, renameSession } = useChatStore()
  const [query, setQuery] = useState('')
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!showSessionPalette) {
      return
    }

    setQuery('')
    setRenamingSessionId(null)
    setDeletingSessionId(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [showSessionPalette])

  useEffect(() => {
    if (renamingSessionId && renameInputRef.current) {
      renameInputRef.current.focus()
      renameInputRef.current.select()
    }
  }, [renamingSessionId])

  const filteredSessions = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) {
      return sessions
    }

    return sessions.filter((session) => session.name.toLowerCase().includes(normalized))
  }, [query, sessions])

  const defaultSessionName = useMemo(() => {
    const existingNumbers = sessions.map((session) => {
      const match = /^Session\s+(\d+)$/i.exec(session.name.trim())
      return match ? Number(match[1]) : 0
    })
    return `Session ${Math.max(sessions.length, ...existingNumbers) + 1}`
  }, [sessions])

  const nextSessionName = query.trim() || defaultSessionName

  const handleFinishRename = () => {
    if (renamingSessionId && renameValue.trim()) {
      renameSession(renamingSessionId, renameValue.trim())
    }
    setRenamingSessionId(null)
    setRenameValue('')
  }

  const handleConfirmDelete = () => {
    if (deletingSessionId) {
      deleteSession(deletingSessionId)
    }
    setDeletingSessionId(null)
  }

  if (!showSessionPalette) {
    return null
  }

  return (
    <div className="spotlight-overlay">
      <div className="spotlight-backdrop" onClick={() => setShowSessionPalette(false)} />

      <div className="spotlight-panel overflow-hidden rounded-2xl border-border/70 bg-background/95 backdrop-blur-xl">
        <div className="border-b border-border/60 bg-background px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">Sessions</h2>
              <p className="text-xs text-muted-foreground/80">Jump between sessions or create a fresh one.</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShowSessionPalette(false)}
              className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" strokeWidth={1.7} />
            </Button>
          </div>

          <div className="mt-3 flex gap-2">
            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a session or type a new name"
              className="h-9 border-border/60 bg-background/85 text-sm focus-visible:ring-ring/40"
            />
            <Button
              onClick={() => {
                const id = createSession(nextSessionName)
                setActiveSession(id)
                setShowSessionPalette(false)
              }}
              size="sm"
              className="h-9 px-3.5 text-xs"
            >
              New Session
            </Button>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto scrollbar-thin">
          {filteredSessions.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-muted-foreground/80">
              No session matches yet. Create <span className="font-medium text-foreground">{nextSessionName}</span>.
            </div>
          ) : (
            <ul className="p-1.5 space-y-0.5">
              {filteredSessions.map((session) => (
                <li key={session.id}>
                  <div
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-muted/50',
                      session.id === activeSessionId && 'bg-secondary/70',
                    )}
                  >
                    {renamingSessionId === session.id ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onBlur={handleFinishRename}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            handleFinishRename()
                          } else if (e.key === 'Escape') {
                            e.preventDefault()
                            setRenamingSessionId(null)
                            setRenameValue('')
                          }
                          e.stopPropagation()
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex-1 bg-background border border-border rounded-lg px-2 py-1 text-sm outline-none focus:ring-1 focus:ring-ring/40"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSession(session.id)
                          setShowSessionPalette(false)
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-medium text-foreground">{session.name}</p>
                        <p className="mt-0.5 text-[10px] uppercase tracking-wider text-muted-foreground/60">
                          {session.tabs.length} tab{session.tabs.length === 1 ? '' : 's'}
                        </p>
                      </button>
                    )}

                    <div className="flex items-center gap-1 flex-shrink-0">
                      {session.id === activeSessionId && renamingSessionId !== session.id && (
                        <CheckCircle2 className="h-4 w-4 text-foreground mr-1" strokeWidth={1.7} />
                      )}

                      {/* Rename button */}
                      {renamingSessionId !== session.id && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            setRenamingSessionId(session.id)
                            setRenameValue(session.name)
                          }}
                          className="h-7 w-7 flex items-center justify-center rounded-md text-muted-foreground/70 hover:text-foreground hover:bg-muted/60 transition-colors"
                          title="Rename session"
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                        </button>
                      )}

                      {/* Delete button */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setDeletingSessionId(session.id)
                        }}
                        className="h-7 w-7 flex items-center justify-center rounded-md text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10 transition-colors"
                        title="Delete session"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {deletingSessionId && (
        <ConfirmDialog
          title="Delete session?"
          message="All chats in this session will be removed."
          confirmLabel="Delete"
          cancelLabel="Cancel"
          variant="danger"
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeletingSessionId(null)}
        />
      )}
    </div>
  )
}
