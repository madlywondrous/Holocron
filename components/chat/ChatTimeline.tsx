'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { getMessageText, getMessageTimestamp } from '@/lib/chat'
import { useChatStore } from '@/lib/store'
import { cn } from '@/lib/utils'

interface ChatTimelineProps {
  sessionId: string
  tabId: string
}

function formatShortTime(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatTimeRange(firstIso?: string | null, lastIso?: string | null): string {
  if (!firstIso) return ''
  const first = new Date(firstIso)
  if (Number.isNaN(first.getTime())) return ''
  const day = first.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
  const startTime = formatShortTime(firstIso)
  const endTime = lastIso ? formatShortTime(lastIso) : ''
  if (endTime && endTime !== startTime) {
    return `${day}, ${startTime} – ${endTime}`
  }
  return `${day}, ${startTime}`
}

export function ChatTimeline({ sessionId, tabId }: ChatTimelineProps) {
  const sessions = useChatStore((s) => s.sessions)
  const [hovered, setHovered] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const session = useMemo(
    () => sessions.find((s) => s.id === sessionId),
    [sessionId, sessions],
  )

  const tab = useMemo(
    () => session?.tabs.find((t) => t.id === tabId),
    [session, tabId],
  )

  const prompts = useMemo(() => {
    if (!tab) return []
    return tab.messages
      .filter((m) => m.role === 'user')
      .map((m, idx) => {
        const attachmentCount = Array.isArray(m.parts)
          ? m.parts.filter((p) => p.type === 'file').length
          : 0
        const text = getMessageText(m).trim()
        return {
          id: m.id,
          content: text || (attachmentCount > 0 ? 'Attachment' : `Prompt ${idx + 1}`),
          createdAt: getMessageTimestamp(m),
        }
      })
  }, [tab])

  // Track which prompt is currently visible using a scroll listener on the chat container
  // (guarantees the last prompt is always highlighted when scrolled to the bottom)
  useEffect(() => {
    if (prompts.length === 0) return

    const firstEl = document.getElementById(`message-${prompts[0].id}`)
    const scrollParent = firstEl?.closest('.overflow-y-auto') as HTMLElement | null

    const updateActive = () => {
      if (!scrollParent) {
        setActiveId(prompts[prompts.length - 1].id)
        return
      }

      const { scrollTop, clientHeight, scrollHeight } = scrollParent
      if (scrollTop + clientHeight >= scrollHeight - 80) {
        setActiveId(prompts[prompts.length - 1].id)
        return
      }

      const parentRect = scrollParent.getBoundingClientRect()
      const anchorY = parentRect.top + clientHeight * 0.35

      let currentId = prompts[0].id
      for (const p of prompts) {
        const el = document.getElementById(`message-${p.id}`)
        if (!el) continue
        if (el.getBoundingClientRect().top <= anchorY) {
          currentId = p.id
        } else {
          break
        }
      }
      setActiveId(currentId)
    }

    updateActive()
    if (!scrollParent) return

    scrollParent.addEventListener('scroll', updateActive, { passive: true })
    window.addEventListener('resize', updateActive, { passive: true })
    return () => {
      scrollParent.removeEventListener('scroll', updateActive)
      window.removeEventListener('resize', updateActive)
    }
  }, [prompts])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [])

  const openPopover = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    setHovered(true)
  }

  const scheduleClose = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    closeTimerRef.current = setTimeout(() => setHovered(false), 120)
  }

  const scrollToMessage = (messageId: string) => {
    setActiveId(messageId)
    setHovered(false)
    const el = document.getElementById(`message-${messageId}`)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.add('highlight-message')
    setTimeout(() => el.classList.remove('highlight-message'), 1500)
  }

  if (prompts.length < 2) {
    return null
  }

  // Cap visible rail ticks cleanly for very long chats
  const maxTicks = 24
  const railPrompts =
    prompts.length > maxTicks ? prompts.slice(prompts.length - maxTicks) : prompts

  const rangeText = formatTimeRange(
    prompts[0]?.createdAt,
    prompts[prompts.length - 1]?.createdAt,
  )

  return (
    <div
      className="pointer-events-auto absolute right-2.5 top-1/2 z-20 -translate-y-1/2 hidden sm:flex items-center"
      onMouseEnter={openPopover}
      onMouseLeave={scheduleClose}
    >
      {/* Hover preview popover */}
      {hovered && (
        <div
          className="mr-2.5 w-[312px] max-w-[calc(100vw-4rem)] overflow-hidden rounded-2xl border border-border/70 bg-popover/95 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150"
          role="navigation"
          aria-label="Prompt timeline"
        >
          <div className="px-3.5 pt-3 pb-2 border-b border-border/40">
            <p className="truncate text-sm font-semibold text-foreground">
              {tab?.name || 'Conversation'}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {rangeText ? `${rangeText} · ` : ''}
              {prompts.length} {prompts.length === 1 ? 'turn' : 'turns'}
            </p>
          </div>

          <div className="scrollbar-thin max-h-[280px] overflow-y-auto p-1.5 space-y-0.5">
            {prompts.map((prompt) => {
              const isActive = activeId === prompt.id
              return (
                <button
                  key={prompt.id}
                  type="button"
                  onClick={() => scrollToMessage(prompt.id)}
                  className={cn(
                    'flex w-full items-baseline gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors',
                    isActive
                      ? 'bg-secondary/80 text-foreground font-medium'
                      : 'text-foreground/80 hover:bg-muted/55 hover:text-foreground',
                  )}
                >
                  <span className="w-[54px] shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground/75">
                    {formatShortTime(prompt.createdAt)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{prompt.content}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Slim vertical dot/pill minimap rail */}
      <div
        className="flex flex-col items-center justify-center gap-1.5 py-2 px-1"
        aria-hidden="true"
      >
        {railPrompts.map((prompt, idx) => {
          const isActive = activeId === prompt.id
          const isLatest = idx === railPrompts.length - 1
          return (
            <button
              key={prompt.id}
              type="button"
              tabIndex={-1}
              onClick={() => scrollToMessage(prompt.id)}
              className={cn(
                'w-1 rounded-full transition-all duration-150',
                isActive
                  ? 'h-3.5 bg-foreground/45 hover:bg-foreground/85'
                  : isLatest
                    ? 'h-1.5 bg-foreground/25 hover:bg-foreground/70'
                    : 'h-1.5 bg-muted-foreground/25 hover:bg-muted-foreground/65',
              )}
            />
          )
        })}
      </div>
    </div>
  )
}
