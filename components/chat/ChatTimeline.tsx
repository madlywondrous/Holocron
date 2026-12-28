'use client'

import { useMemo, useState } from 'react'
import { MessageSquare, Paperclip } from 'lucide-react'
import { getMessageText, getMessageTimestamp } from '@/lib/chat'
import { useChatStore } from '@/lib/store'
import { cn } from '@/lib/utils'

interface ChatTimelineProps {
  sessionId: string
  tabId: string
}

export function ChatTimeline({ sessionId, tabId }: ChatTimelineProps) {
  const sessions = useChatStore((s) => s.sessions)
  const [activeId, setActiveId] = useState<string | null>(null)

  const session = useMemo(
    () => sessions.find((candidateSession) => candidateSession.id === sessionId),
    [sessionId, sessions],
  )

  const tab = useMemo(
    () => session?.tabs.find((candidateTab) => candidateTab.id === tabId),
    [session, tabId],
  )

  const prompts = useMemo(() => {
    if (!tab) return []

    return tab.messages
      .filter((message) => message.role === 'user')
      .map((message, index) => {
        const attachmentCount = Array.isArray(message.parts)
          ? message.parts.filter((p) => p.type === 'file').length
          : 0
        return {
          id: message.id,
          content: getMessageText(message),
          createdAt: getMessageTimestamp(message),
          attachmentCount,
          fallbackLabel: attachmentCount > 0 ? 'Attachment' : `Prompt ${index + 1}`,
        }
      })
  }, [tab])

  const scrollToMessage = (messageId: string) => {
    setActiveId(messageId)
    const element = document.getElementById(`message-${messageId}`)
    if (!element) return

    element.scrollIntoView({ behavior: 'smooth', block: 'center' })
    element.classList.add('highlight-message')
    setTimeout(() => element.classList.remove('highlight-message'), 2000)
  }

  return (
    <div className="flex h-full min-h-0 flex-col border-l border-border/40 bg-card/25">
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-border/35 px-4">
        <span className="text-xs font-medium text-foreground/85">Timeline</span>
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
          {prompts.length}
        </span>
      </div>

      {/* Scrollable prompt outline */}
      <div className="scrollbar-thin flex-1 min-h-0 overflow-y-auto px-2.5 py-2.5">
        {prompts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <MessageSquare
              className="mb-2.5 h-6 w-6 text-muted-foreground/35"
              strokeWidth={1.5}
            />
            <p className="text-xs font-medium text-muted-foreground">No prompts yet</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground/65">
              Your conversation outline will appear here.
            </p>
          </div>
        ) : (
          <nav aria-label="Prompt timeline" className="space-y-1">
            {prompts.map((prompt) => {
              const isActive = activeId === prompt.id
              return (
                <button
                  key={prompt.id}
                  type="button"
                  onClick={() => scrollToMessage(prompt.id)}
                  className={cn(
                    'group relative flex w-full items-stretch gap-2.5 rounded-lg px-2 py-2 text-left transition-colors',
                    isActive
                      ? 'bg-muted/65 text-foreground'
                      : 'text-foreground/75 hover:bg-muted/45 hover:text-foreground',
                  )}
                >
                  {/* Crisp left indicator bar */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'w-[2px] shrink-0 rounded-full transition-colors',
                      isActive
                        ? 'bg-foreground'
                        : 'bg-border group-hover:bg-muted-foreground/70',
                    )}
                  />

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="line-clamp-2 text-xs leading-snug">
                      {prompt.content || prompt.fallbackLabel}
                    </p>

                    {(prompt.createdAt || prompt.attachmentCount > 0) && (
                      <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-muted-foreground/65">
                        {prompt.createdAt && (
                          <span>
                            {new Date(prompt.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                        {prompt.createdAt && prompt.attachmentCount > 0 && (
                          <span className="text-muted-foreground/30">·</span>
                        )}
                        {prompt.attachmentCount > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Paperclip className="h-2.5 w-2.5" strokeWidth={1.6} />
                            {prompt.attachmentCount}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </nav>
        )}
      </div>
    </div>
  )
}
