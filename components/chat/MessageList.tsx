'use client'

import React, { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  Brain,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Loader2,
  Pencil,
  RotateCw,
  Trash2,
} from 'lucide-react'
import type { ChatMessage, ChatMessageUsage } from '@/lib/chat'
import { getMessageText } from '@/lib/chat'
import { formatContextWindow, getModelInfo, getModelSpecs, type ModelInfo } from '@/lib/models'
import { useChatStore } from '@/lib/store'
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
  onDeleteTurn?: (messageIds: string[]) => void
  onRegenerateResponse?: (messageId?: string) => void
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
  { messages, modelId, availableModels, isLoading, onDeleteTurn, onRegenerateResponse, onEditMessage },
  ref,
) {
  const { addToast } = useAppToast()
  const pendingScrollMessageId = useChatStore((s) => s.pendingScrollMessageId)
  const setPendingScrollMessageId = useChatStore((s) => s.setPendingScrollMessageId)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const prevMessageCountRef = useRef(messages.length)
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

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const isAtBottom = distanceFromBottom < 60

    stickToBottomRef.current = isAtBottom
    setShowScrollButton(!isAtBottom)
  }, [])

  useEffect(() => {
    if (!pendingScrollMessageId) return

    const targetPair = pairs.find(
      (p) => p.userMessage?.id === pendingScrollMessageId || p.assistantMessage?.id === pendingScrollMessageId,
    )
    const targetDomId = targetPair
      ? `message-${targetPair.userMessage?.id ?? targetPair.assistantMessage?.id}`
      : `message-${pendingScrollMessageId}`

    requestAnimationFrame(() => {
      const element = document.getElementById(targetDomId)
      if (element) {
        stickToBottomRef.current = false
        element.scrollIntoView({ behavior: 'smooth', block: 'center' })
        element.classList.add('highlight-message')
        setTimeout(() => element.classList.remove('highlight-message'), 2000)
        setPendingScrollMessageId(null)
      }
    })
  }, [pendingScrollMessageId, pairs, setPendingScrollMessageId])

  useEffect(() => {
    const added = messages.length > prevMessageCountRef.current
    prevMessageCountRef.current = messages.length

    if (added) {
      stickToBottomRef.current = true
      setShowScrollButton(false)

      requestAnimationFrame(() => {
        const el = scrollRef.current
        if (el) {
          el.scrollTop = el.scrollHeight
        }
      })
    }
  }, [messages.length])

  useIsomorphicLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !stickToBottomRef.current) return

    el.scrollTop = el.scrollHeight
  })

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
        className="scrollbar-thin flex-1 overflow-y-auto min-h-0"
      >
        <div className="mx-auto max-w-3xl px-4 pb-36 pt-4 sm:px-5">
          <div className="flex flex-col gap-5">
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
                  onDeleteTurn={onDeleteTurn}
                  onRegenerateResponse={onRegenerateResponse}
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
        <div className="absolute bottom-[140px] left-1/2 z-20 -translate-x-1/2">
          <button
            onClick={scrollToBottom}
            className="flex items-center gap-2 rounded-full border border-border/60 bg-background/95 px-4 py-1.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-md transition-all hover:bg-muted/50"
            title="Scroll to bottom"
          >
            <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.7} />
            Scroll to bottom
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
  messageIds: string[]
  onDeleteTurn?: (messageIds: string[]) => void
  onRegenerateResponse?: (messageId?: string) => void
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
  messageIds,
  onDeleteTurn,
  onRegenerateResponse,
  onEditMessage,
  onToast,
}: ConversationPairCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [thinkingExpanded, setThinkingExpanded] = useState(false)
  const conversationId = userMessage?.id ?? assistantMessage?.id
  const userText = userMessage ? getMessageText(userMessage) : ''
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
      onToast?.('Regenerating response...', 'info')
    } else if (userMessage) {
      onEditMessage?.(userMessage.id, userText)
      onToast?.('Retrying prompt...', 'info')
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
    <div id={conversationId ? `message-${conversationId}` : undefined} className="animate-in slide-in-from-bottom-4 fade-in duration-300">
      <div className="rounded-lg border border-border/40 bg-card px-4 py-3 shadow-sm">
        {userMessage && (
          <div className="mb-2.5 group relative">
            {userAttachments.length > 0 && (
              <div className="mb-2.5 flex flex-wrap items-start gap-2">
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-muted/35 px-2.5 py-1 text-xs text-muted-foreground"
                    >
                      <FileText className="h-3.5 w-3.5" strokeWidth={1.6} />
                      <span className="max-w-[200px] truncate">{att.filename || 'Attachment'}</span>
                    </div>
                  )
                })}
              </div>
            )}
            {isEditing ? (
              <div className="space-y-3">
                <textarea
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  className="w-full resize-none rounded-md bg-muted/30 p-2.5 text-sm sm:text-[15px] font-medium leading-relaxed text-foreground outline-none focus:ring-1 focus:ring-primary/50"
                  rows={Math.min(5, editValue.split('\n').length || 1)}
                  autoFocus
                />
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      setIsEditing(false)
                      setEditValue(userText)
                    }}
                    className="rounded bg-muted px-3 py-1.5 text-sm font-medium transition-colors hover:bg-muted/80"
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
                    className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                  >
                    Save &amp; Submit
                  </button>
                </div>
              </div>
            ) : (
              <p className="break-words text-sm sm:text-[15px] font-medium leading-relaxed text-foreground">{userText}</p>
            )}
          </div>
        )}

        {userMessage && (assistantMessage || isLoading) && <div className="my-4 border-b border-border/60" />}

        <div className="transition-all duration-300 ease-out space-y-3">
          {thinkingText && (
            <div className="rounded-lg border border-border/50 bg-muted/20 overflow-hidden">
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
                <div className="border-t border-border/40 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap font-mono">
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
        </div>
      </div>

      {/* Turn Footer: Left = Model + Telemetry Pill | Right = All Turn Actions */}
      {(assistantMessage || (!isLoading && userMessage)) && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-medium text-foreground/90">{modelLabel}</span>

            {usage && (
              <TurnTelemetryBadge
                usage={usage}
                modelId={modelId}
                modelLabel={modelLabel}
                tabTotalCost={tabTotalCost}
                tabTotalTokens={tabTotalTokens}
              />
            )}
          </div>

          <div className="flex items-center gap-1">
            {!isLoading && userMessage && (
              <button
                onClick={() => {
                  setEditValue(userText)
                  setIsEditing(true)
                }}
                className="flex h-8 w-8 items-center justify-center rounded border border-border/50 bg-card text-muted-foreground transition-all duration-200 hover:bg-muted/30 hover:text-foreground"
                title="Edit prompt"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            )}
            <button
              onClick={handleRegenerateOrRetry}
              disabled={isLoading}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/50 bg-card text-muted-foreground transition-all duration-200 hover:bg-muted/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              title={assistantMessage ? 'Regenerate response' : 'Retry prompt'}
            >
              <RotateCw className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>
            {assistantMessage && <CopyButton message={assistantMessage} />}
            <DeleteTurnButton messageIds={messageIds} onDeleteTurn={onDeleteTurn} />
          </div>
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
            'absolute left-0 z-40 w-[268px] rounded-2xl border border-border/70 bg-background/95 p-3.5 text-xs shadow-2xl backdrop-blur-xl space-y-3 animate-in fade-in zoom-in-95 duration-150',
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
      addToast('Message copied to clipboard', 'success')
    } catch (error) {
      console.error('Failed to copy text:', error)
      addToast('Failed to copy message', 'error')
    }
  }

  return (
    <button
      onClick={handleCopy}
      className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/50 bg-card text-muted-foreground transition-all duration-200 hover:bg-muted/30 hover:text-foreground"
      title="Copy message"
    >
      <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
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
    addToast('Conversation turn deleted', 'success')
    setShowConfirm(false)
  }

  return (
    <>
      <button
        onClick={() => setShowConfirm(true)}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-border/50 bg-card text-muted-foreground transition-all duration-200 hover:bg-destructive/10 hover:text-destructive"
        title="Delete turn"
      >
        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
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
