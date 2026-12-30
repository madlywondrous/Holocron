'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Layers, MessageSquare, Search } from 'lucide-react'
import { getMessageText } from '@/lib/chat'
import { Input } from '@/components/ui/input'
import { useChatStore } from '@/lib/store'
import { apiUrl } from '@/lib/api-url'
import { cn } from '@/lib/utils'

interface SearchResult {
  id: string
  type: 'session' | 'tab' | 'message'
  sessionId: string
  tabId?: string
  messageId?: string
  headline: string
  metadata?: string
  preview?: string
}

export function SearchSpotlight() {
  const {
    sessions,
    showSearchPalette,
    setShowSearchPalette,
    setActiveSession,
    setActiveTab,
    setPendingScrollMessageId,
  } = useChatStore()
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [remoteMessages, setRemoteMessages] = useState<SearchResult[] | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null)

  useEffect(() => {
    if (!showSearchPalette) {
      return
    }

    setQuery('')
    setDebouncedQuery('')
    setRemoteMessages(null)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [showSearchPalette])

  // Debounce the query by 200ms to avoid searching on every keystroke
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    debounceTimerRef.current = setTimeout(() => {
      setDebouncedQuery(query)
    }, 200)

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [query])

  // Query SQLite FTS5 backend for ranked full-text message results
  useEffect(() => {
    const trimmed = debouncedQuery.trim()
    if (!showSearchPalette || trimmed.length < 2) {
      setRemoteMessages(null)
      return
    }

    let cancelled = false
    fetch(apiUrl('/api/chats/search'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: trimmed, limit: 20 }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok || data.offline || !Array.isArray(data.results)) {
          return
        }
        const lower = trimmed.toLowerCase()
        const mapped: SearchResult[] = data.results.map(
          (r: {
            messageId: string
            sessionId: string
            sessionName: string
            tabId: string
            tabName: string
            role: string
            content: string
          }) => {
            const text = r.content || ''
            const idx = text.toLowerCase().indexOf(lower)
            const start = Math.max(0, (idx >= 0 ? idx : 0) - 30)
            const snippet = text.slice(start, start + 120)
            return {
              id: `message-${r.messageId}`,
              type: 'message',
              sessionId: r.sessionId,
              tabId: r.tabId,
              messageId: r.messageId,
              headline: r.tabName,
              metadata: `${r.sessionName} • ${r.role}`,
              preview: `${start > 0 ? '...' : ''}${snippet}${snippet.length === 120 ? '...' : ''}`,
            }
          },
        )
        setRemoteMessages(mapped)
      })
      .catch(() => {
        if (!cancelled) setRemoteMessages(null)
      })

    return () => {
      cancelled = true
    }
  }, [debouncedQuery, showSearchPalette])

  const results = useMemo(() => {
    const normalized = debouncedQuery.trim().toLowerCase()
    if (!normalized) {
      return [] as SearchResult[]
    }

    const collected: SearchResult[] = []

    sessions.forEach((session) => {
      if (session.name.toLowerCase().includes(normalized)) {
        collected.push({
          id: `session-${session.id}`,
          type: 'session',
          sessionId: session.id,
          headline: session.name,
          metadata: `${session.tabs.length} tab${session.tabs.length === 1 ? '' : 's'}`,
        })
      }

      session.tabs.forEach((tab) => {
        if (tab.name.toLowerCase().includes(normalized)) {
          collected.push({
            id: `tab-${tab.id}`,
            type: 'tab',
            sessionId: session.id,
            tabId: tab.id,
            headline: tab.name,
            metadata: session.name,
          })
        }

        if (remoteMessages === null) {
          tab.messages.forEach((message) => {
            const text = getMessageText(message)
            const lowerText = text.toLowerCase()
            if (!lowerText.includes(normalized)) {
              return
            }

            const startIndex = Math.max(0, lowerText.indexOf(normalized) - 30)
            const snippet = text.slice(startIndex, startIndex + 120)

            collected.push({
              id: `message-${message.id}`,
              type: 'message',
              sessionId: session.id,
              tabId: tab.id,
              messageId: message.id,
              headline: tab.name,
              metadata: `${session.name} • ${message.role}`,
              preview: `${startIndex > 0 ? '...' : ''}${snippet}${snippet.length === 120 ? '...' : ''}`,
            })
          })
        }
      })
    })

    if (remoteMessages !== null) {
      collected.push(...remoteMessages)
    }

    return collected.slice(0, 20)
  }, [debouncedQuery, remoteMessages, sessions])

  const handleResultClick = (result: SearchResult) => {
    setActiveSession(result.sessionId)
    if (result.tabId) {
      setActiveTab(result.sessionId, result.tabId)
    }
    if (result.messageId) {
      setPendingScrollMessageId(result.messageId)
    }
    setShowSearchPalette(false)
  }

  if (!showSearchPalette) {
    return null
  }

  return (
    <div className="spotlight-overlay">
      <div className="spotlight-backdrop" onClick={() => setShowSearchPalette(false)} />

      <div className="spotlight-panel overflow-hidden rounded-2xl border-border/80 bg-popover/95 backdrop-blur-xl">
        <div className="border-b border-border/60 bg-background px-4 py-3.5">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/70" strokeWidth={1.7} />
            <Input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search sessions, tabs, or messages"
              className="h-9 border-border/60 bg-background/85 pl-9 pr-3 text-sm focus-visible:ring-ring/40"
            />
          </div>
          <p className="mt-2.5 text-xs text-muted-foreground/80">Tip: <kbd className="rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-mono">⌘K</kbd> to toggle search from anywhere.</p>
        </div>

        <div className="max-h-80 overflow-y-auto scrollbar-thin">
          {query.trim().length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-muted-foreground/80">Start typing to search across conversations.</div>
          ) : results.length === 0 && debouncedQuery === query ? (
            <div className="px-6 py-10 text-center text-sm text-muted-foreground/80">No matches yet. Try another keyword.</div>
          ) : results.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-muted-foreground/80">
              <div className="flex items-center justify-center gap-2">
                <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50" />
                <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50" style={{ animationDelay: '0.1s' }} />
                <div className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50" style={{ animationDelay: '0.2s' }} />
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-border/50">
              {results.map((result) => (
                <li key={result.id}>
                  <button
                    type="button"
                    onClick={() => handleResultClick(result)}
                    className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition hover:bg-muted/40"
                  >
                    <span className="mt-0.5 text-muted-foreground shrink-0">
                      {result.type === 'session' ? (
                        <Layers className="h-4 w-4 text-foreground" strokeWidth={1.7} />
                      ) : result.type === 'tab' ? (
                        <MessageSquare className="h-4 w-4 text-foreground/80" strokeWidth={1.7} />
                      ) : (
                        <FileText className="h-4 w-4 text-muted-foreground" strokeWidth={1.7} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="truncate text-sm font-medium text-foreground">{result.headline}</p>
                        {result.metadata && (
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground/60 shrink-0">{result.metadata}</span>
                        )}
                      </div>
                      {result.preview && <p className="max-h-12 overflow-hidden text-xs leading-relaxed text-muted-foreground/90">{result.preview}</p>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
