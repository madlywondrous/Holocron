'use client'

import React, { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  Brain,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  FileText,
  Loader2,
  Pencil,
  RotateCw,
  Trash2,
} from 'lucide-react'
import type { ChatMessage, ChatMessageUsage } from '@/lib/chat'
import { getMessageText, getMessageTimestamp } from '@/lib/chat'
import { formatContextWindow, getModelInfo, getModelSpecs, type ModelInfo } from '@/lib/models'
import { useChatStore, type ResponseMode } from '@/lib/store'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { MarkdownRenderer } from './MarkdownRenderer'
import { useAppToast } from './MainLayout'
import { cn } from '@/lib/utils'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

interface MessageListProps {
  messages: ChatMessage[]
  modelId: string
  availableModels?: ModelInfo[]
  isLoading: boolean
  responseMode?: ResponseMode
  onQuickReply?: (text: string) => void
  onDeleteTurn?: (messageIds: string[]) => void
  onRegenerateResponse?: (messageId?: string) => void
  onSwitchMessageVersion?: (messageId: string, delta: number) => void
  onEditMessage?: (messageId: string, newContent: string) => void
}

interface ConversationPair {
  userMessage?: ChatMessage
  assistantMessage?: ChatMessage
}

function extractThinkingAndAnswer(message?: ChatMessage): {
  thinkingText: string
  answerText: string
  isThinkingOpen: boolean
} {
  if (!message) {
    return { thinkingText: '', answerText: '', isThinkingOpen: false }
  }

  const reasoningParts = message.parts
    .filter((p) => p.type === 'reasoning')
    .map((p) => ('text' in p && typeof p.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n\n')

  const rawText = getMessageText(message)

  const thinkBlocks: string[] = []
  let cleanedText = rawText.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
    if (inner?.trim()) thinkBlocks.push(inner.trim())
    return ''
  })

  let isThinkingOpen = false
  const openMatch = /<think>([\s\S]*)$/i.exec(cleanedText)
  if (openMatch) {
    isThinkingOpen = true
    if (openMatch[1]?.trim()) {
      thinkBlocks.push(openMatch[1].trim())
    }
    cleanedText = cleanedText.slice(0, openMatch.index)
  }

  const combinedThinking = [reasoningParts, ...thinkBlocks].filter(Boolean).join('\n\n').trim()
  return {
    thinkingText: combinedThinking,
    answerText: cleanedText.trim(),
    isThinkingOpen,
  }
}

function formatCost(cost?: number | null): string | null {
  if (typeof cost !== 'number' || Number.isNaN(cost)) return null
  if (cost === 0) return '$0.00'
  if (cost < 0.0001) return '<$0.0001'
  return `$${cost < 0.01 ? cost.toFixed(4) : cost.toFixed(3)}`
}

export const MessageList = forwardRef<HTMLDivElement, MessageListProps>(function MessageList(
  {
    messages,
    modelId,
    availableModels,
    isLoading,
    responseMode,
    onQuickReply,
    onDeleteTurn,
    onRegenerateResponse,
    onSwitchMessageVersion,
    onEditMessage,
  },
  ref,
) {
  const { addToast } = useAppToast()
  const pendingScrollMessageId = useChatStore((s) => s.pendingScrollMessageId)
  const setPendingScrollMessageId = useChatStore((s) => s.setPendingScrollMessageId)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(!pendingScrollMessageId)
  const lastScrollTopRef = useRef(0)
  const prevMessageCountRef = useRef(messages.length)
  const prevUserCountRef = useRef(messages.filter((m) => m.role === 'user').length)
  const [showScrollButton, setShowScrollButton] = useState(false)

  const pairs = useMemo<ConversationPair[]>(() => {
    return messages
      .filter((m) => m.role !== 'system')
      .reduce<ConversationPair[]>((collection, message) => {
        if (message.role === 'user') {
          collection.push({ userMessage: message })
          return collection
        }

        const currentPair = collection[collection.length - 1]
        if (currentPair && !currentPair.assistantMessage) {
          currentPair.assistantMessage = message
        } else {
          collection.push({ assistantMessage: message })
        }

        return collection
      }, [])
  }, [messages])

  const tabTotals = useMemo(() => {
    let totalCost = 0
    let hasCost = false
    let totalTokens = 0

    for (const msg of messages) {
      const usage = msg.metadata?.usage
      if (!usage) continue
      totalTokens += usage.totalTokens || 0
      if (typeof usage.costUsd === 'number') {
        totalCost += usage.costUsd
        hasCost = true
      }
    }

    return {
      totalCost: hasCost ? totalCost : null,
      totalTokens,
    }
  }, [messages])

  const setScrollRef = useCallback(
    (el: HTMLDivElement | null) => {
      scrollRef.current = el
      if (!ref) return
      if (typeof ref === 'function') ref(el)
      else ref.current = el
    },
    [ref],
  )

  const scrollToBottomInstant = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    lastScrollTopRef.current = el.scrollTop
  }, [])

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    const currentScrollTop = el.scrollTop
    const scrolledUp = currentScrollTop < lastScrollTopRef.current - 2
    lastScrollTopRef.current = currentScrollTop

    const distanceFromBottom = el.scrollHeight - currentScrollTop - el.clientHeight
    const isNearBottom = distanceFromBottom <= 80

    if (scrolledUp && distanceFromBottom > 24) {
      // User intentionally scrolled up — detach immediately, never fight them
      stickToBottomRef.current = false
      setShowScrollButton(true)
    } else if (isNearBottom) {
      stickToBottomRef.current = true
      setShowScrollButton(false)
    } else {
      setShowScrollButton(true)
    }
  }, [])

  // Initial mount: land cleanly at the bottom unless jumping to a search hit
  useIsomorphicLayoutEffect(() => {
    if (pendingScrollMessageId) return
    stickToBottomRef.current = true
    scrollToBottomInstant()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Smoothly glide toward the bottom as content expands during streaming
  // instead of teleporting scrollTop in chunky discrete jumps
  useEffect(() => {
    const contentEl = contentRef.current
    if (!contentEl || typeof ResizeObserver === 'undefined') return

    let rafId = 0
    const glide = () => {
      rafId = 0
      const el = scrollRef.current
      if (!el || !stickToBottomRef.current) return

      const target = Math.max(0, el.scrollHeight - el.clientHeight)
      const delta = target - el.scrollTop
      if (delta <= 0.5) {
        return
      }
      if (delta < 1.5) {
        el.scrollTop = target
        lastScrollTopRef.current = el.scrollTop
        return
      }

      // Exponential ease-out: glides smoothly on line wraps, catches up quickly on big jumps
      el.scrollTop = el.scrollTop + delta * 0.22
      lastScrollTopRef.current = el.scrollTop
      rafId = requestAnimationFrame(glide)
    }

    const observer = new ResizeObserver(() => {
      if (!stickToBottomRef.current) return
      if (!rafId) {
        rafId = requestAnimationFrame(glide)
      }
    })
    observer.observe(contentEl)
    return () => {
      observer.disconnect()
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [])

  // Explicitly detach on wheel-up / touch drag up so streaming never yanks back
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) {
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
        if (distanceFromBottom > 12) {
          stickToBottomRef.current = false
          setShowScrollButton(true)
        }
      }
    }

    el.addEventListener('wheel', handleWheel, { passive: true })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [])

  // Jump to a specific message from Search Spotlight
  useEffect(() => {
    if (!pendingScrollMessageId) return

    const targetPair = pairs.find(
      (p) => p.userMessage?.id === pendingScrollMessageId || p.assistantMessage?.id === pendingScrollMessageId,
    )
    const targetDomId = targetPair
      ? `message-${targetPair.userMessage?.id ?? targetPair.assistantMessage?.id}`
      : `message-${pendingScrollMessageId}`

    stickToBottomRef.current = false
    requestAnimationFrame(() => {
      const element = document.getElementById(targetDomId)
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' })
        element.classList.add('highlight-message')
        setTimeout(() => element.classList.remove('highlight-message'), 1500)
        setPendingScrollMessageId(null)
      }
    })
  }, [pendingScrollMessageId, pairs, setPendingScrollMessageId])

  // When the user sends a new prompt, always re-attach and scroll smoothly to the bottom.
  // When an assistant reply arrives while the user is reading history, do NOT yank them away.
  useEffect(() => {
    const userCount = messages.filter((m) => m.role === 'user').length
    const userSentNewMessage = userCount > prevUserCountRef.current
    const messageAdded = messages.length > prevMessageCountRef.current

    prevUserCountRef.current = userCount
    prevMessageCountRef.current = messages.length

    if (userSentNewMessage) {
      stickToBottomRef.current = true
      setShowScrollButton(false)
      requestAnimationFrame(() => {
        scrollToBottomInstant()
      })
    } else if (messageAdded && stickToBottomRef.current) {
      requestAnimationFrame(() => {
        scrollToBottomInstant()
      })
    }
  }, [messages, scrollToBottomInstant])

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    stickToBottomRef.current = true
    setShowScrollButton(false)
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [])

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      <div
        ref={setScrollRef}
        onScroll={handleScroll}
        className="scrollbar-thin flex-1 overflow-y-auto min-h-0 overscroll-contain"
      >
        <div ref={contentRef} className="mx-auto max-w-3xl px-4 pb-48 pt-4 sm:px-5">
          <div className="flex flex-col gap-8">
            {pairs.map((pair, pairIndex) => {
              const pairKey = pair.userMessage?.id ?? pair.assistantMessage?.id ?? `pair-${pairIndex}`
              const pairMessageIds = [pair.userMessage?.id, pair.assistantMessage?.id].filter(
                (value): value is string => Boolean(value),
              )
              const pairModelId = pair.assistantMessage?.metadata?.model ?? modelId

              return (
                <ConversationPairCard
                  key={pairKey}
                  userMessage={pair.userMessage}
                  assistantMessage={pair.assistantMessage}
                  modelId={pairModelId}
                  availableModels={availableModels}
                  tabTotalCost={tabTotals.totalCost}
                  tabTotalTokens={tabTotals.totalTokens}
                  isLoading={isLoading && pairIndex === pairs.length - 1}
                  isLatest={pairIndex === pairs.length - 1}
                  responseMode={responseMode}
                  onQuickReply={onQuickReply}
                  onDeleteTurn={onDeleteTurn}
                  onRegenerateResponse={onRegenerateResponse}
                  onSwitchMessageVersion={onSwitchMessageVersion}
                  onEditMessage={onEditMessage}
                  onToast={addToast}
                  messageIds={pairMessageIds}
                />
              )
            })}
          </div>
        </div>
      </div>

      {showScrollButton && (
        <div className="absolute bottom-[144px] left-1/2 z-20 -translate-x-1/2 animate-in fade-in duration-150">
          <button
            type="button"
            onClick={scrollToBottom}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border/70 bg-popover/95 text-foreground/80 shadow-lg backdrop-blur-md transition-colors hover:bg-secondary hover:text-foreground"
            title="Scroll to bottom"
            aria-label="Scroll to bottom"
          >
            <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        </div>
      )}
    </div>
  )
})

interface ConversationPairCardProps {
  userMessage?: ChatMessage
  assistantMessage?: ChatMessage
  modelId: string
  availableModels?: ModelInfo[]
  tabTotalCost: number | null
  tabTotalTokens: number
  isLoading: boolean
  isLatest: boolean
  responseMode?: ResponseMode
  onQuickReply?: (text: string) => void
  messageIds: string[]
  onDeleteTurn?: (messageIds: string[]) => void
  onRegenerateResponse?: (messageId?: string) => void
  onSwitchMessageVersion?: (messageId: string, delta: number) => void
  onEditMessage?: (messageId: string, newContent: string) => void
  onToast?: (message: string, type?: 'success' | 'error' | 'info', duration?: number) => void
}

const ConversationPairCard = React.memo(function ConversationPairCard({
  userMessage,
  assistantMessage,
  modelId,
  availableModels,
  tabTotalCost,
  tabTotalTokens,
  isLoading,
  isLatest,
  responseMode,
  onQuickReply,
  messageIds,
  onDeleteTurn,
  onRegenerateResponse,
  onSwitchMessageVersion,
  onEditMessage,
  onToast,
}: ConversationPairCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [thinkingExpanded, setThinkingExpanded] = useState(false)
  const conversationId = userMessage?.id ?? assistantMessage?.id
  const userText = userMessage ? getMessageText(userMessage) : ''
  const userTimestamp = userMessage ? getMessageTimestamp(userMessage) : undefined
  const [editValue, setEditValue] = useState(userText)
  const modelLabel = getModelInfo(modelId, availableModels).label

  const { thinkingText, answerText, isThinkingOpen } = useMemo(
    () => extractThinkingAndAnswer(assistantMessage),
    [assistantMessage],
  )

  useEffect(() => {
    if (!isEditing) {
      setEditValue(userText)
    }
  }, [userText, isEditing])

  const handleRegenerateOrRetry = () => {
    if (assistantMessage) {
      onRegenerateResponse?.(assistantMessage.id)
      onToast?.('Regenerating', 'info')
    } else if (userMessage) {
      onEditMessage?.(userMessage.id, userText)
      onToast?.('Retrying', 'info')
    }
  }

  const usage = assistantMessage?.metadata?.usage
  const userAttachments = React.useMemo(() => {
    if (!userMessage || !Array.isArray(userMessage.parts)) return []
    return userMessage.parts.filter(
      (p): p is { type: 'file'; mediaType: string; url: string; filename?: string } =>
        p.type === 'file' && typeof p.url === 'string' && p.url.length > 0,
    )
  }, [userMessage])

  return (
    <div id={conversationId ? `message-${conversationId}` : undefined} className="group/turn space-y-5 animate-in slide-in-from-bottom-4 fade-in duration-300">
      {/* Snug right-aligned user prompt pill */}
      {userMessage && (
        <div className="flex flex-col items-end gap-2">
          {userAttachments.length > 0 && (
            <div className="flex flex-wrap items-start justify-end gap-2">
              {userAttachments.map((att, idx) => {
                const isImage = att.mediaType?.startsWith('image/')
                if (isImage) {
                  return (
                    <a
                      key={`${att.filename ?? 'img'}-${idx}`}
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block overflow-hidden rounded-xl border border-border/60 bg-muted/20"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={att.url}
                        alt={att.filename || 'Attached image'}
                        className="max-h-56 w-auto object-contain"
                      />
                    </a>
                  )
                }
                return (
                  <div
                    key={`${att.filename ?? 'file'}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-card/70 px-2.5 py-1 text-xs text-muted-foreground"
                  >
                    <FileText className="h-3.5 w-3.5" strokeWidth={1.6} />
                    <span className="max-w-[200px] truncate">{att.filename || 'Attachment'}</span>
                  </div>
                )
              })}
            </div>
          )}

          {isEditing ? (
            <div className="w-full max-w-[85%] space-y-2 rounded-2xl border border-border/60 bg-card p-3">
              <textarea
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                className="w-full resize-none rounded-xl border border-border/60 bg-background/70 p-2.5 text-sm leading-relaxed text-foreground outline-none focus:border-border"
                rows={Math.min(5, editValue.split('\n').length || 1)}
                autoFocus
              />
              <div className="flex justify-end gap-1.5">
                <button
                  onClick={() => {
                    setIsEditing(false)
                    setEditValue(userText)
                  }}
                  className="h-7 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    if (editValue.trim()) {
                      onEditMessage?.(userMessage.id, editValue.trim())
                    }
                    setIsEditing(false)
                  }}
                  disabled={!editValue.trim() || isLoading}
                  className="h-7 rounded-lg bg-foreground px-3 text-xs font-medium text-background transition-colors hover:bg-foreground/90 disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <div className="group/prompt flex max-w-[90%] items-center justify-end gap-2">
              <div className="flex items-center gap-1.5 opacity-0 transition-opacity duration-150 group-hover/prompt:opacity-100 group-focus-within/prompt:opacity-100 shrink-0">
                {userTimestamp && (
                  <span className="font-mono text-[10px] tabular-nums text-muted-foreground/65">
                    {new Date(userTimestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
                {userText && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        .writeText(userText)
                        .then(() => onToast?.('Copied', 'success'))
                        .catch(() => onToast?.('Copy failed', 'error'))
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-muted/60 hover:text-foreground"
                    title="Copy prompt"
                    aria-label="Copy prompt"
                  >
                    <Copy className="h-3 w-3" strokeWidth={1.6} />
                  </button>
                )}
                {!isLoading && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditValue(userText)
                      setIsEditing(true)
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-lg text-muted-foreground/70 transition-colors hover:bg-muted/60 hover:text-foreground"
                    title="Edit prompt"
                    aria-label="Edit prompt"
                  >
                    <Pencil className="h-3 w-3" strokeWidth={1.6} />
                  </button>
                )}
              </div>

              <div className="max-w-full rounded-2xl border border-border/75 bg-card px-4 py-2 text-sm leading-relaxed font-medium text-foreground shadow-sm break-words">
                {userText}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Industry-standard open assistant prose — no outer card box */}
      {(assistantMessage || isLoading || (!isLoading && userMessage)) && (
        <div className="space-y-2 px-1">
          {(assistantMessage || isLoading) && (
            <div className="space-y-3">
              {thinkingText && (
                <div className="rounded-xl border border-border/50 bg-muted/25 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setThinkingExpanded((prev) => !prev)}
                    className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40 hover:text-foreground transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      {isThinkingOpen ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                      ) : (
                        <Brain className="h-3.5 w-3.5" strokeWidth={1.7} />
                      )}
                      {isThinkingOpen ? 'Reasoning...' : 'Thought process'}
                    </span>
                    {thinkingExpanded || isThinkingOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.7} />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.7} />
                    )}
                  </button>
                  {(thinkingExpanded || isThinkingOpen) && (
                    <div className="border-t border-border/35 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap font-mono">
                      {thinkingText}
                    </div>
                  )}
                </div>
              )}

              {assistantMessage ? (
                answerText ? (
                  <MarkdownRenderer content={answerText} isStreaming={isLoading} />
                ) : isLoading ? (
                  <LoadingState />
                ) : !thinkingText ? (
                  <p className="text-xs italic text-muted-foreground">
                    No response text was returned. Try regenerating or switching models.
                  </p>
                ) : null
              ) : isLoading ? (
                <LoadingState />
              ) : null}

              {usage?.ragSources && usage.ragSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {usage.ragSources.map((src, idx) => (
                    <button
                      key={`${src.title}-${src.chunkIndex ?? idx}`}
                      type="button"
                      onClick={() => useChatStore.getState().setShowSettings(true, 'memory')}
                      className="inline-flex max-w-[220px] items-center gap-1 rounded-md border border-border/50 bg-muted/35 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                      title={
                        src.similarity !== undefined
                          ? `${src.title}${src.chunkIndex ? ` · chunk #${src.chunkIndex}` : ''} (${Math.round(src.similarity * 100)}% match)`
                          : src.title
                      }
                    >
                      <FileText className="h-3 w-3 shrink-0 opacity-70" strokeWidth={1.6} />
                      <span className="truncate">{src.title}</span>
                      {src.chunkIndex ? (
                        <span className="shrink-0 font-mono text-[10px] opacity-60">#{src.chunkIndex}</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}

              {assistantMessage && isLatest && !isLoading && responseMode === 'guided' && onQuickReply && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onQuickReply('Continue to the next step.')}
                    className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-card/60 px-2.5 py-1 text-[11px] font-medium text-foreground/85 transition-colors hover:border-primary/50 hover:bg-card hover:text-foreground"
                  >
                    <span>Next step</span>
                    <ChevronRight className="h-3 w-3 opacity-70" strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuickReply('Explain that step in more detail with a concrete example.')}
                    className="inline-flex items-center gap-1 rounded-full border border-border/50 bg-transparent px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border hover:bg-muted/40 hover:text-foreground"
                  >
                    <span>Go deeper</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {(assistantMessage || (!isLoading && userMessage)) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground/85">{modelLabel}</span>

                {usage && (
                  <TurnTelemetryBadge
                    usage={usage}
                    modelId={modelId}
                    modelLabel={modelLabel}
                    tabTotalCost={tabTotalCost}
                    tabTotalTokens={tabTotalTokens}
                  />
                )}

                {assistantMessage &&
                  Array.isArray(assistantMessage.metadata?.versions) &&
                  assistantMessage.metadata.versions.length > 1 &&
                  (() => {
                    const total = assistantMessage.metadata.versions.length
                    const activeIdx =
                      typeof assistantMessage.metadata.activeVersionIndex === 'number'
                        ? Math.max(0, Math.min(total - 1, assistantMessage.metadata.activeVersionIndex))
                        : total - 1
                    return (
                      <div className="inline-flex items-center gap-0.5 rounded-md border border-border/45 bg-muted/25 px-0.5 py-0.5 text-[11px] font-mono tabular-nums text-muted-foreground">
                        <button
                          type="button"
                          disabled={activeIdx <= 0 || isLoading}
                          onClick={() => onSwitchMessageVersion?.(assistantMessage.id, -1)}
                          className="flex h-4 w-4 items-center justify-center rounded hover:bg-muted/70 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                          title="Previous version"
                          aria-label="Previous version"
                        >
                          <ChevronLeft className="h-3 w-3" strokeWidth={1.8} />
                        </button>
                        <span className="px-1 select-none">
                          {activeIdx + 1}/{total}
                        </span>
                        <button
                          type="button"
                          disabled={activeIdx >= total - 1 || isLoading}
                          onClick={() => onSwitchMessageVersion?.(assistantMessage.id, 1)}
                          className="flex h-4 w-4 items-center justify-center rounded hover:bg-muted/70 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                          title="Next version"
                          aria-label="Next version"
                        >
                          <ChevronRight className="h-3 w-3" strokeWidth={1.8} />
                        </button>
                      </div>
                    )
                  })()}
              </div>

              <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/turn:opacity-100 group-focus-within/turn:opacity-100">
                <button
                  onClick={handleRegenerateOrRetry}
                  disabled={isLoading}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground/75 transition-colors hover:bg-muted/60 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                  title={assistantMessage ? 'Regenerate response' : 'Retry prompt'}
                >
                  <RotateCw className="h-3.5 w-3.5" strokeWidth={1.6} />
                </button>
                {assistantMessage && <CopyButton message={assistantMessage} />}
                <DeleteTurnButton messageIds={messageIds} onDeleteTurn={onDeleteTurn} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
})

function TurnTelemetryBadge({
  usage,
  modelId,
  modelLabel,
  tabTotalCost,
  tabTotalTokens,
}: {
  usage: ChatMessageUsage
  modelId: string
  modelLabel: string
  tabTotalCost: number | null
  tabTotalTokens: number
}) {
  const [open, setOpen] = useState(false)
  const [openDownward, setOpenDownward] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const handleToggle = () => {
    if (!open && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect()
      // Open downward if there is less than 280px between the badge and the top of the window
      setOpenDownward(rect.top < 280)
    }
    setOpen((prev) => !prev)
  }

  useEffect(() => {
    if (!open) return
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open])

  const specs = getModelSpecs(modelId)
  const ctxWindow = usage.contextWindow ?? specs?.contextWindow ?? 128000
  const ctxPct =
    usage.contextPercent ??
    (ctxWindow > 0 ? Number(Math.min(100, (usage.totalTokens / ctxWindow) * 100).toFixed(2)) : 0)

  const costText = formatCost(usage.costUsd)
  const tpsText =
    typeof usage.tokensPerSecond === 'number' && usage.tokensPerSecond > 0
      ? `${usage.tokensPerSecond.toFixed(1)} tok/s`
      : null

  const radius = 5.5
  const circumference = 2 * Math.PI * radius
  const strokeDashoffset = circumference - (Math.min(100, Math.max(2, ctxPct)) / 100) * circumference
  const ringColorClass =
    ctxPct >= 85
      ? 'text-destructive'
      : ctxPct >= 70
        ? 'text-amber-500'
        : 'text-emerald-500'

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={handleToggle}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-muted-foreground/75 transition-colors hover:bg-muted/50 hover:text-foreground',
          open && 'bg-muted/60 text-foreground',
        )}
        title="Turn stats"
      >
        <span>
          {usage.totalTokens.toLocaleString()} tok{usage.isEstimated ? '~' : ''}
        </span>
        {tpsText && (
          <>
            <span className="text-muted-foreground/35">·</span>
            <span>{tpsText}</span>
          </>
        )}
        {costText && (
          <>
            <span className="text-muted-foreground/35">·</span>
            <span>{costText}</span>
          </>
        )}
        <span className="inline-flex items-center pl-0.5">
          <svg width="11" height="11" viewBox="0 0 14 14" className="-rotate-90">
            <circle
              cx="7"
              cy="7"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="text-muted-foreground/25"
            />
            <circle
              cx="7"
              cy="7"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              className={ringColorClass}
            />
          </svg>
        </span>
      </button>

      {open && (
        <div
          className={cn(
            'absolute left-0 z-50 w-[268px] rounded-2xl border border-border/80 bg-popover/95 p-3.5 text-xs shadow-2xl backdrop-blur-xl space-y-3 animate-in fade-in zoom-in-95 duration-150',
            openDownward ? 'top-full mt-2' : 'bottom-full mb-2',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-wide text-foreground">
              Stats
            </span>
            <span className="font-mono text-[10px] text-muted-foreground/75 truncate max-w-[160px]">
              {modelLabel}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/40 bg-muted/30 px-2.5 py-2">
            <div>
              <div className="text-[10px] text-muted-foreground/75">Tokens</div>
              <div className="font-mono tabular-nums text-xs font-medium text-foreground">
                {usage.totalTokens.toLocaleString()}
                {usage.isEstimated ? '~' : ''}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground/75">Speed</div>
              <div className="font-mono tabular-nums text-xs font-medium text-foreground">
                {typeof usage.tokensPerSecond === 'number' && usage.tokensPerSecond > 0
                  ? `${usage.tokensPerSecond.toFixed(0)}/s`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground/75">Cost</div>
              <div className="font-mono tabular-nums text-xs font-medium text-foreground">
                {costText ?? '—'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Input / output</span>
              <span className="font-mono tabular-nums text-foreground/90">
                {usage.inputTokens.toLocaleString()} / {usage.outputTokens.toLocaleString()}
              </span>
            </div>
            {typeof usage.reasoningTokens === 'number' && usage.reasoningTokens > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Reasoning</span>
                <span className="font-mono tabular-nums text-foreground/90">
                  {usage.reasoningTokens.toLocaleString()}
                </span>
              </div>
            )}
            {typeof usage.ttftMs === 'number' && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">TTFT</span>
                <span className="font-mono tabular-nums text-foreground/90">
                  {(usage.ttftMs / 1000).toFixed(2)}s
                </span>
              </div>
            )}
            {typeof usage.responseTimeMs === 'number' && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total time</span>
                <span className="font-mono tabular-nums text-foreground/90">
                  {(usage.responseTimeMs / 1000).toFixed(2)}s
                </span>
              </div>
            )}
            {tabTotalCost !== null && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Chat total</span>
                <span className="font-mono tabular-nums text-foreground/90">
                  {formatCost(tabTotalCost)} · {tabTotalTokens.toLocaleString()}
                </span>
              </div>
            )}
            {typeof usage.memoriesUsed === 'number' && usage.memoriesUsed > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Memories</span>
                <span className="font-mono tabular-nums text-foreground/90">
                  {usage.memoriesUsed}
                </span>
              </div>
            )}
            {typeof usage.ragChunksUsed === 'number' && usage.ragChunksUsed > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">RAG chunks</span>
                <span className="font-mono tabular-nums text-foreground/90">
                  {usage.ragChunksUsed}
                </span>
              </div>
            )}
          </div>

          <div className="pt-0.5 space-y-1.5">
            <div className="flex justify-between text-[10px]">
              <span className="text-muted-foreground">Context</span>
              <span className="font-mono tabular-nums text-foreground/85">
                {ctxPct}% of {formatContextWindow(ctxWindow)}
              </span>
            </div>
            <div className="h-1 w-full rounded-full bg-muted/70 overflow-hidden">
              <div
                className={
                  ctxPct >= 85
                    ? 'h-full rounded-full bg-destructive'
                    : ctxPct >= 70
                      ? 'h-full rounded-full bg-amber-500'
                      : 'h-full rounded-full bg-emerald-500'
                }
                style={{ width: `${Math.min(100, Math.max(2, ctxPct))}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function LoadingState() {
  return (
    <div className="mb-2 flex items-center gap-2.5 text-muted-foreground">
      <div className="flex items-center gap-1">
        <span className="holocron-pulse-dot h-1.5 w-1.5 rounded-full bg-foreground/70" />
        <span
          className="holocron-pulse-dot h-1.5 w-1.5 rounded-full bg-foreground/70"
          style={{ animationDelay: '0.16s' }}
        />
        <span
          className="holocron-pulse-dot h-1.5 w-1.5 rounded-full bg-foreground/70"
          style={{ animationDelay: '0.32s' }}
        />
      </div>
      <span className="text-xs text-muted-foreground/80">Thinking...</span>
    </div>
  )
}

const CopyButton = React.memo(function CopyButton({ message }: { message: ChatMessage }) {
  const { addToast } = useAppToast()

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(getMessageText(message))
      addToast('Copied', 'success')
    } catch (error) {
      console.error('Failed to copy text:', error)
      addToast('Copy failed', 'error')
    }
  }

  return (
    <button
      onClick={handleCopy}
      className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground/75 transition-colors hover:bg-muted/60 hover:text-foreground"
      title="Copy message"
    >
      <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
    </button>
  )
})

function DeleteTurnButton({
  messageIds,
  onDeleteTurn,
}: {
  messageIds: string[]
  onDeleteTurn?: (messageIds: string[]) => void
}) {
  const { addToast } = useAppToast()
  const [showConfirm, setShowConfirm] = useState(false)

  const handleConfirm = () => {
    onDeleteTurn?.(messageIds)
    addToast('Deleted', 'success')
    setShowConfirm(false)
  }

  return (
    <>
      <button
        onClick={() => setShowConfirm(true)}
        className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground/75 transition-colors hover:bg-destructive/10 hover:text-destructive"
        title="Delete message"
      >
        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
      </button>

      {showConfirm && (
        <ConfirmDialog
          title="Delete message?"
          message="Removes this prompt and reply."
          confirmLabel="Delete"
          cancelLabel="Cancel"
          variant="danger"
          onConfirm={handleConfirm}
          onCancel={() => setShowConfirm(false)}
        />
      )}
    </>
  )
}
