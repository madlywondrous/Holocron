'use client'

import { useMemo } from 'react'
import { ArrowRight, MessageSquare } from 'lucide-react'
import { getMessageText, getMessageTimestamp } from '@/lib/chat'
import { formatContextWindow, getModelInfo, getModelSpecs } from '@/lib/models'
import { useChatStore } from '@/lib/store'

interface ChatTimelineProps {
  sessionId: string
  tabId: string
}

export function ChatTimeline({ sessionId, tabId }: ChatTimelineProps) {
  const sessions = useChatStore((s) => s.sessions)

  const session = useMemo(
    () => sessions.find((candidateSession) => candidateSession.id === sessionId),
    [sessionId, sessions],
  )

  const tab = useMemo(
    () => session?.tabs.find((candidateTab) => candidateTab.id === tabId),
    [session, tabId],
  )

  const prompts = useMemo(() => {
    if (!tab) {
      return []
    }

    return tab.messages
      .filter((message) => message.role === 'user')
      .map((message, index) => ({
        id: message.id,
        content: getMessageText(message),
        createdAt: getMessageTimestamp(message),
        index: index + 1,
      }))
  }, [tab])

  const telemetrySummary = useMemo(() => {
    if (!tab) return null
    let totalTokens = 0
    let totalCost = 0
    let hasCost = false
    let latestContextPct = 0

    for (const msg of tab.messages) {
      const u = msg.metadata?.usage
      if (!u) continue
      totalTokens += u.totalTokens || 0
      if (typeof u.costUsd === 'number') {
        totalCost += u.costUsd
        hasCost = true
      }
      if (typeof u.contextPercent === 'number') {
        latestContextPct = u.contextPercent
      }
    }

    const specs = getModelSpecs(tab.model)
    const ctxWindow = specs?.contextWindow ?? getModelInfo(tab.model).contextWindow ?? 128000

    return {
      totalTokens,
      totalCost: hasCost ? totalCost : null,
      latestContextPct,
      ctxWindow,
    }
  }, [tab])

  const scrollToMessage = (messageId: string) => {
    const element = document.getElementById(`message-${messageId}`)
    if (!element) {
      return
    }

    element.scrollIntoView({ behavior: 'smooth', block: 'center' })
    element.classList.add('highlight-message')
    setTimeout(() => element.classList.remove('highlight-message'), 2000)
  }

  return (
    <div className="flex h-full flex-col bg-background/50 backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-border/50 px-4 py-3 shrink-0">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Prompt Timeline
        </span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {prompts.length}
        </span>
      </div>

      <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden">
        <div className="scrollbar-thin flex-1 overflow-y-auto px-4 py-5 pb-28">
          {prompts.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-center">
              <MessageSquare className="mb-3 h-8 w-8 text-muted-foreground/40" strokeWidth={1.5} />
              <p className="text-sm text-muted-foreground">No prompts yet</p>
              <p className="mt-1 text-xs text-muted-foreground/70">
                Start chatting to build a prompt timeline.
              </p>
            </div>
          ) : (
            <div className="relative">
              <div className="absolute bottom-0 left-[9px] top-0 w-[2px] bg-gradient-to-b from-primary via-primary/60 to-primary/20" />
              <div className="space-y-2">
                {prompts.map((prompt) => (
                  <button
                    key={prompt.id}
                    onClick={() => scrollToMessage(prompt.id)}
                    className="group relative -ml-2 flex w-full items-start gap-2 rounded-lg p-2 text-left transition-all duration-200 hover:bg-primary/5"
                  >
                    <div className="relative mt-1 flex-shrink-0">
                      <div className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-primary bg-background transition-transform duration-200 group-hover:scale-110">
                        <div className="h-1.5 w-1.5 rounded-full bg-primary group-hover:animate-pulse" />
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 pt-0.5">
                      <p className="line-clamp-2 text-sm leading-relaxed text-foreground/90 transition-colors group-hover:text-foreground">
                        {prompt.content || `Prompt ${prompt.index}`}
                      </p>
                      {prompt.createdAt && (
                        <span className="mt-1 block text-[10px] text-muted-foreground">
                          {new Date(prompt.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>

                    <div className="flex-shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
                      <ArrowRight className="h-3.5 w-3.5 text-primary" strokeWidth={1.7} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {prompts.length > 0 && (
          <div className="absolute bottom-4 left-4 right-4">
            <div className="rounded-xl border border-border/60 bg-card/90 px-3.5 py-2.5 shadow-lg backdrop-blur-md space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="truncate max-w-[140px] font-medium text-foreground">
                  {getModelInfo(tab?.model ?? '').label}
                </span>
                <span>
                  {prompts[0].createdAt
                    ? new Date(prompts[0].createdAt).toLocaleDateString()
                    : 'Active tab'}
                </span>
              </div>

              {telemetrySummary && telemetrySummary.totalTokens > 0 && (
                <div className="flex items-center justify-between border-t border-border/40 pt-1.5 text-[11px] font-mono text-muted-foreground">
                  <span>{telemetrySummary.totalTokens.toLocaleString()} tok</span>
                  {telemetrySummary.totalCost !== null && (
                    <span>
                      $
                      {telemetrySummary.totalCost < 0.01
                        ? telemetrySummary.totalCost.toFixed(4)
                        : telemetrySummary.totalCost.toFixed(3)}
                    </span>
                  )}
                  <span>
                    {telemetrySummary.latestContextPct}% /{' '}
                    {formatContextWindow(telemetrySummary.ctxWindow)}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
