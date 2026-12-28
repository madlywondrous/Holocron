import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  FileText,
  Folder,
  Image as ImageIcon,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Square,
  Star,
  X,
} from 'lucide-react'
import { HolocronLogo } from '@/components/ui/holocron-logo'
import type { ChatAttachment } from '@/lib/chat'
import {
  formatContextWindow,
  getModelInfo,
  getModelSpecs,
  isValidModelId,
  isValidOpenRouterSlug,
  PROVIDER_LABELS,
  type ModelInfo,
} from '@/lib/models'
import { useAPIKeyStore } from '@/lib/api-key-store'
import { useMemoryStore } from '@/lib/memory-store'
import { useChatStore, type ChatTabSettings } from '@/lib/store'
import { cn } from '@/lib/utils'

const MAX_ATTACHMENTS = 5
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_DOC_BYTES = 2 * 1024 * 1024

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface MessageInputProps {
  onSendMessage: (message: string, attachments?: ChatAttachment[]) => void
  onModelChange?: (model: string) => void
  onUpdateSettings?: (settings: ChatTabSettings) => void
  tabSettings?: ChatTabSettings
  onStop?: () => void
  placeholder?: string
  modelId?: string
  availableModels?: ModelInfo[]
  isLoading?: boolean
  centered?: boolean
  floating?: boolean
}

export const MessageInput = React.memo(function MessageInput({
  onSendMessage,
  onModelChange,
  onUpdateSettings,
  tabSettings,
  onStop,
  placeholder = 'Type your message...',
  modelId,
  availableModels = [],
  isLoading = false,
  centered = false,
  floating = false,
}: MessageInputProps) {
  const [inputValue, setInputValue] = useState('')
  const [attachments, setAttachments] = useState<ChatAttachment[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [contextMenuOpen, setContextMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [pickerFilter, setPickerFilter] = useState<string>('all')

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const dragCounterRef = useRef(0)
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const setShowSettings = useChatStore((s) => s.setShowSettings)
  const rawFavoriteModels = useAPIKeyStore((s) => s.favoriteModels)
  const favoriteModels = useMemo(
    () => (Array.isArray(rawFavoriteModels) ? rawFavoriteModels : []),
    [rawFavoriteModels],
  )
  const toggleFavoriteModel = useAPIKeyStore((s) => s.toggleFavoriteModel)

  const memoryEnabled = useMemoryStore((s) => s.memoryEnabled)
  const setMemoryEnabled = useMemoryStore((s) => s.setMemoryEnabled)
  const ragEnabled = useMemoryStore((s) => s.ragEnabled)
  const rawMemories = useMemoryStore((s) => s.memories)
  const rawRagDocs = useMemoryStore((s) => s.ragDocuments)
  const memoryCount = Array.isArray(rawMemories) ? rawMemories.length : 0
  const ragDocCount = Array.isArray(rawRagDocs) ? rawRagDocs.length : 0

  const addFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList)
    if (incoming.length === 0) return
    setAttachmentError(null)

    const remainingSlots = MAX_ATTACHMENTS - attachments.length
    if (remainingSlots <= 0) {
      setAttachmentError(`Up to ${MAX_ATTACHMENTS} attachments per message.`)
      return
    }

    for (const file of incoming.slice(0, remainingSlots)) {
      const isImage = file.type.startsWith('image/')
      const limit = isImage ? MAX_IMAGE_BYTES : MAX_DOC_BYTES
      if (file.size > limit) {
        setAttachmentError(
          `${file.name} exceeds ${isImage ? '5 MB' : '2 MB'} limit.`,
        )
        continue
      }

      const reader = new FileReader()
      reader.onload = () => {
        if (typeof reader.result !== 'string') return
        const fallbackMime = file.name.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : 'text/plain'
        setAttachments((prev) => {
          if (prev.length >= MAX_ATTACHMENTS) return prev
          return [
            ...prev,
            {
              id: crypto.randomUUID(),
              filename: file.name || (isImage ? 'pasted-image.png' : 'attachment.txt'),
              mediaType: file.type || fallbackMime,
              url: reader.result as string,
              size: file.size,
            },
          ]
        })
      }
      reader.readAsDataURL(file)
    }
  }

  const submit = () => {
    if ((!inputValue.trim() && attachments.length === 0) || isLoading) {
      return
    }

    onSendMessage(inputValue.trim(), attachments.length > 0 ? attachments : undefined)
    setInputValue('')
    setAttachments([])
    setAttachmentError(null)
  }

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) {
      return
    }

    requestAnimationFrame(() => {
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`
    })
  }, [inputValue])

  useEffect(() => {
    if (centered) {
      textareaRef.current?.focus()
    }
  }, [centered])

  // Close Add Context / Model Picker / Controls popovers on outside click or Escape
  useEffect(() => {
    if (!pickerOpen && !controlsOpen && !contextMenuOpen) return

    const handleClickOutside = (event: MouseEvent) => {
      if (contextMenuOpen && contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        setContextMenuOpen(false)
      }
      if (pickerOpen && pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setPickerOpen(false)
      }
      if (controlsOpen && controlsRef.current && !controlsRef.current.contains(event.target as Node)) {
        setControlsOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setContextMenuOpen(false)
        setPickerOpen(false)
        setControlsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleKeyDown, true)
    if (pickerOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [pickerOpen, controlsOpen, contextMenuOpen])

  const hasCustomControls = Boolean(
    tabSettings?.systemPrompt?.trim() ||
      typeof tabSettings?.temperature === 'number' ||
      typeof tabSettings?.maxTokens === 'number' ||
      typeof tabSettings?.thinkingEnabled === 'boolean',
  )

  const activeModelInfo = modelId ? getModelInfo(modelId, availableModels) : null
  const activeModelSpecs = modelId ? getModelSpecs(modelId) : null
  const activeContextWindow = activeModelInfo?.contextWindow ?? activeModelSpecs?.contextWindow

  // Distinct provider groups present in the user's live verified models
  const providerGroups = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of availableModels) {
      const label = m.providerLabel || PROVIDER_LABELS[m.provider] || m.provider
      counts.set(label, (counts.get(label) || 0) + 1)
    }
    return Array.from(counts.entries()).map(([label, count]) => ({ label, count }))
  }, [availableModels])

  const filteredModels = useMemo(() => {
    const favSet = new Set(favoriteModels)
    const q = searchQuery.trim().toLowerCase()

    return availableModels.filter((model) => {
      const provLabel = model.providerLabel || PROVIDER_LABELS[model.provider] || model.provider
      if (pickerFilter === 'favorites' && !favSet.has(model.id)) {
        return false
      }
      if (pickerFilter !== 'all' && pickerFilter !== 'favorites' && provLabel !== pickerFilter) {
        return false
      }
      if (!q) return true
      return (
        model.label.toLowerCase().includes(q) ||
        model.id.toLowerCase().includes(q) ||
        provLabel.toLowerCase().includes(q)
      )
    })
  }, [availableModels, favoriteModels, pickerFilter, searchQuery])

  const canUseCustomSlug = useMemo(() => {
    const trimmed = searchQuery.trim()
    if (!trimmed) return false
    const exactExists = availableModels.some(
      (m) => m.id.toLowerCase() === trimmed.toLowerCase(),
    )
    return !exactExists && (isValidOpenRouterSlug(trimmed) || isValidModelId(trimmed))
  }, [searchQuery, availableModels])

  const handleSelectModel = (id: string) => {
    onModelChange?.(id)
    setPickerOpen(false)
    setSearchQuery('')
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      className="w-full"
    >
      <div
        onDragEnter={(event) => {
          if (!event.dataTransfer?.types?.includes('Files')) return
          event.preventDefault()
          event.stopPropagation()
          dragCounterRef.current += 1
          setIsDragging(true)
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer?.types?.includes('Files')) return
          event.preventDefault()
          event.stopPropagation()
        }}
        onDragLeave={(event) => {
          if (!event.dataTransfer?.types?.includes('Files')) return
          event.preventDefault()
          event.stopPropagation()
          dragCounterRef.current -= 1
          if (dragCounterRef.current <= 0) {
            dragCounterRef.current = 0
            setIsDragging(false)
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
          dragCounterRef.current = 0
          setIsDragging(false)
          if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
            addFiles(event.dataTransfer.files)
          }
        }}
        className={cn(
          'group relative rounded-2xl border transition-all duration-200 focus-ring',
          floating
            ? 'border-border/60 bg-background/95 shadow-[0_0_40px_-10px_rgba(0,0,0,0.35)] backdrop-blur-md'
            : 'border-border bg-card shadow-sm',
          centered && 'shadow-lg',
          isDragging
            ? 'border-foreground/50 ring-1 ring-foreground/20'
            : 'hover:border-border/80 focus-within:border-primary/50',
        )}
      >
        {isDragging && (
          <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center rounded-2xl border border-dashed border-foreground/40 bg-background/90 backdrop-blur-sm">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
              <Paperclip className="h-3.5 w-3.5" strokeWidth={1.7} />
              Drop files to attach
            </span>
          </div>
        )}
        {(attachments.length > 0 || attachmentError) && (
          <div className="flex flex-col gap-1.5 px-3 pt-3 pb-1">
            {attachments.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {attachments.map((att) => {
                  const isImage = att.mediaType.startsWith('image/')
                  return (
                    <div
                      key={att.id}
                      className="group/att relative flex items-center gap-2 rounded-xl border border-border/60 bg-muted/35 p-1 pr-2 text-xs"
                    >
                      {isImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={att.url}
                          alt={att.filename}
                          className="h-9 w-9 rounded-lg object-cover border border-border/40"
                        />
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-background/80 text-muted-foreground border border-border/40">
                          <FileText className="h-3.5 w-3.5" strokeWidth={1.6} />
                        </div>
                      )}
                      <div className="min-w-0 max-w-[140px]">
                        <div className="truncate text-[11px] font-medium text-foreground">
                          {att.filename}
                        </div>
                        {att.size ? (
                          <div className="text-[10px] font-mono text-muted-foreground">
                            {formatFileSize(att.size)}
                          </div>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-background/80 text-muted-foreground hover:text-foreground border border-border/60 transition-colors"
                        aria-label={`Remove ${att.filename}`}
                      >
                        <X className="h-2.5 w-2.5" strokeWidth={2} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            {attachmentError && (
              <p className="text-[11px] text-destructive">{attachmentError}</p>
            )}
          </div>
        )}

        <div className="flex items-center gap-2.5 p-3">
          <HolocronLogo className="h-[20px] w-[20px] text-foreground/80" />
          <div className="min-w-0 flex-1">
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              onPaste={(event) => {
                const items = event.clipboardData?.files
                if (items && items.length > 0) {
                  event.preventDefault()
                  addFiles(items)
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  submit()
                }
              }}
              placeholder={placeholder}
              aria-label="Message input"
              disabled={isLoading}
              className="min-h-[20px] max-h-[150px] w-full resize-none border-none bg-transparent text-base sm:text-sm leading-5 text-foreground outline-none transition-all duration-200 placeholder:text-muted-foreground focus:ring-0 disabled:opacity-50"
              rows={1}
              style={{ height: 'auto' }}
            />
          </div>

          {isLoading && onStop ? (
            <button
              type="button"
              onClick={onStop}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-destructive/80 text-destructive-foreground shadow-sm transition-all duration-200 hover:bg-destructive"
              title="Stop generating"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={isLoading || (!inputValue.trim() && attachments.length === 0)}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-xl font-medium transition-all duration-200',
                (inputValue.trim() || attachments.length > 0) && !isLoading
                  ? 'bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/90'
                  : 'cursor-not-allowed bg-muted/60 text-muted-foreground',
              )}
              title={isLoading ? 'Sending...' : 'Send message'}
            >
              {isLoading ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : (
                <ArrowUp className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        {/* Bottom Composer Bar */}
        {onModelChange && (
          <div className="border-t border-border/40 bg-muted/20 px-3 py-1.5 rounded-b-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.txt,.md,.csv,.json,.xml,.yaml,.yml,.py,.js,.ts,.tsx,.jsx,.html,.css,.sql,.sh,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      addFiles(e.target.files)
                    }
                    e.target.value = ''
                  }}
                />
                <input
                  ref={imageInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      addFiles(e.target.files)
                    }
                    e.target.value = ''
                  }}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      addFiles(e.target.files)
                    }
                    e.target.value = ''
                  }}
                />

                <div ref={contextMenuRef} className="relative">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setPickerOpen(false)
                      setControlsOpen(false)
                      setContextMenuOpen((prev) => !prev)
                    }}
                    className={cn(
                      'inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-40',
                      contextMenuOpen && 'bg-muted/70 text-foreground',
                    )}
                    title="Add context"
                    aria-label="Add context"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.7} />
                  </button>

                  {contextMenuOpen && (
                    <div
                      className={cn(
                        'absolute left-0 z-50 w-[212px] rounded-2xl border border-border/70 bg-background/95 p-1.5 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150',
                        floating ? 'bottom-full mb-2.5' : 'top-full mt-2.5',
                      )}
                    >
                      <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground/80">
                        Add Context
                      </div>

                      <div className="space-y-0.5">
                        <button
                          type="button"
                          disabled={attachments.length >= MAX_ATTACHMENTS}
                          onClick={() => {
                            setContextMenuOpen(false)
                            fileInputRef.current?.click()
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
                        >
                          <Paperclip className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.6} />
                          <span>Files</span>
                        </button>

                        <button
                          type="button"
                          disabled={attachments.length >= MAX_ATTACHMENTS}
                          onClick={() => {
                            setContextMenuOpen(false)
                            imageInputRef.current?.click()
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
                        >
                          <ImageIcon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.6} />
                          <span>Image</span>
                        </button>

                        <button
                          type="button"
                          disabled={attachments.length >= MAX_ATTACHMENTS}
                          onClick={() => {
                            setContextMenuOpen(false)
                            folderInputRef.current?.click()
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
                        >
                          <Folder className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.6} />
                          <span>Folder</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowSettings(true, 'memory')}
                  className={cn(
                    'relative inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground',
                    ragEnabled && ragDocCount > 0 && 'text-foreground/85',
                  )}
                  title={
                    ragDocCount > 0
                      ? `Knowledge Base (${ragDocCount} doc${ragDocCount === 1 ? '' : 's'})`
                      : 'Knowledge Base'
                  }
                  aria-label="Knowledge Base"
                >
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.6} />
                  {ragEnabled && ragDocCount > 0 && (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setMemoryEnabled(!memoryEnabled)}
                  className={cn(
                    'relative inline-flex h-[26px] w-[26px] items-center justify-center rounded-lg transition-colors hover:bg-muted/60 hover:text-foreground',
                    memoryEnabled ? 'text-foreground/85' : 'text-muted-foreground/60',
                  )}
                  title={
                    memoryEnabled
                      ? `Memory on${memoryCount > 0 ? ` (${memoryCount})` : ''} — click to turn off`
                      : 'Memory off — click to turn on'
                  }
                  aria-label={memoryEnabled ? 'Disable memory' : 'Enable memory'}
                  aria-pressed={memoryEnabled}
                >
                  <Brain className="h-3.5 w-3.5" strokeWidth={1.6} />
                  {memoryEnabled && (
                    <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  )}
                </button>
              </div>

              {/* Right controls: Model Selector + Per-chat parameters */}
              <div className="flex items-center gap-1.5">
                {/* Model Selector Trigger & Popover */}
                <div ref={pickerRef} className="relative">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setControlsOpen(false)
                      setPickerOpen((prev) => !prev)
                    }}
                    className={cn(
                      'inline-flex h-[28px] items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-foreground/85 transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-50',
                      pickerOpen && 'bg-muted/70 text-foreground',
                    )}
                    title={
                      activeModelInfo
                        ? `${activeModelInfo.label}${activeContextWindow ? ` · ${formatContextWindow(activeContextWindow)} context` : ''}`
                        : 'Select model'
                    }
                  >
                    <span className="truncate max-w-[160px] sm:max-w-[210px]">
                      {activeModelInfo?.label ?? modelId ?? 'Select model'}
                    </span>
                    <ChevronDown
                      className={cn(
                        'h-3 w-3 text-muted-foreground/70 transition-transform duration-150',
                        pickerOpen && 'rotate-180',
                      )}
                      strokeWidth={1.7}
                    />
                  </button>

                  {pickerOpen && (
                    <div
                      className={cn(
                        'absolute right-0 z-50 w-[304px] sm:w-[336px] rounded-2xl border border-border/70 bg-background/95 p-2 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150',
                        floating ? 'bottom-full mb-2.5' : 'top-full mt-2.5',
                      )}
                    >
                      <div className="space-y-1.5 pb-2 border-b border-border/40">
                        <div className="relative">
                          <Search
                            className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/70"
                            strokeWidth={1.6}
                          />
                          <input
                            ref={searchInputRef}
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                if (filteredModels.length > 0) {
                                  handleSelectModel(filteredModels[0].id)
                                } else if (canUseCustomSlug) {
                                  handleSelectModel(searchQuery.trim())
                                }
                              }
                            }}
                            placeholder="Search models..."
                            className="h-8 w-full rounded-xl border border-border/50 bg-muted/35 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-border focus:bg-background"
                          />
                        </div>

                        {/* Provider & Favorites Filter Pills */}
                        {(providerGroups.length > 1 || favoriteModels.length > 0) && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5 px-0.5">
                            <button
                              type="button"
                              onClick={() => setPickerFilter('all')}
                              className={cn(
                                'rounded-lg px-2 py-0.5 text-[10px] font-medium transition-colors',
                                pickerFilter === 'all'
                                  ? 'bg-foreground text-background'
                                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                              )}
                            >
                              All
                            </button>
                            {favoriteModels.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setPickerFilter('favorites')}
                                className={cn(
                                  'rounded-lg px-2 py-0.5 text-[10px] font-medium transition-colors inline-flex items-center gap-1',
                                  pickerFilter === 'favorites'
                                    ? 'bg-foreground text-background'
                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                )}
                              >
                                <Star className="h-2.5 w-2.5 fill-current" strokeWidth={1.6} />
                                <span>{favoriteModels.length}</span>
                              </button>
                            )}
                            {providerGroups.map((grp) => (
                              <button
                                key={grp.label}
                                type="button"
                                onClick={() => setPickerFilter(grp.label)}
                                className={cn(
                                  'rounded-lg px-2 py-0.5 text-[10px] font-medium transition-colors truncate max-w-[120px]',
                                  pickerFilter === grp.label
                                    ? 'bg-foreground text-background'
                                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                )}
                              >
                                {grp.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="max-h-60 overflow-y-auto py-1 space-y-0.5 scrollbar-thin">
                        {canUseCustomSlug && (
                          <button
                            type="button"
                            onClick={() => handleSelectModel(searchQuery.trim())}
                            className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs bg-muted/50 text-foreground hover:bg-muted transition-colors"
                          >
                            <span className="font-mono truncate">
                              Use custom ID: <strong>{searchQuery.trim()}</strong>
                            </span>
                            <span className="text-[10px] text-muted-foreground">↵</span>
                          </button>
                        )}

                        {filteredModels.length === 0 && !canUseCustomSlug ? (
                          <div className="py-5 px-3 text-center text-xs text-muted-foreground space-y-2">
                            <p>
                              {availableModels.length === 0
                                ? 'No verified models loaded yet.'
                                : 'No matching models.'}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setPickerOpen(false)
                                setShowSettings(true)
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted transition-colors"
                            >
                              Connect API key
                            </button>
                          </div>
                        ) : (
                          filteredModels.map((model) => {
                            const isSelected = model.id === modelId
                            const isFav = favoriteModels.includes(model.id)
                            const specs = getModelSpecs(model.id)
                            const ctx = model.contextWindow ?? specs?.contextWindow
                            const vendorBadge =
                              model.providerLabel || PROVIDER_LABELS[model.provider] || model.provider
                            const showSubtitle =
                              providerGroups.length > 1 || Boolean(searchQuery.trim())

                            return (
                              <div
                                key={`${model.endpointId || model.provider}-${model.id}`}
                                onClick={() => handleSelectModel(model.id)}
                                className={cn(
                                  'group/row flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs cursor-pointer transition-colors',
                                  isSelected
                                    ? 'bg-muted/70 text-foreground'
                                    : 'text-foreground/85 hover:bg-muted/40 hover:text-foreground',
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className={cn('truncate', isSelected && 'font-medium')}>
                                      {model.label}
                                    </span>
                                  </div>
                                  {showSubtitle && (
                                    <div className="text-[10px] text-muted-foreground/70 truncate">
                                      {vendorBadge}
                                    </div>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {ctx && (
                                    <span className="text-[10px] font-mono tabular-nums text-muted-foreground/65">
                                      {formatContextWindow(ctx)}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      toggleFavoriteModel(model.id)
                                    }}
                                    className={cn(
                                      'p-0.5 rounded transition-opacity',
                                      isFav
                                        ? 'text-foreground/80 opacity-100'
                                        : 'text-muted-foreground/40 opacity-0 group-hover/row:opacity-100 hover:text-foreground',
                                    )}
                                    title={isFav ? 'Unfavorite' : 'Favorite'}
                                  >
                                    <Star
                                      className={cn('h-3 w-3', isFav && 'fill-current')}
                                      strokeWidth={1.6}
                                    />
                                  </button>
                                  <span className="flex h-3.5 w-3.5 items-center justify-center">
                                    {isSelected && (
                                      <Check className="h-3.5 w-3.5 text-foreground" strokeWidth={2} />
                                    )}
                                  </span>
                                </div>
                              </div>
                            )
                          })
                        )}
                      </div>

                      <div className="border-t border-border/40 pt-1.5 mt-1 px-1 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setPickerOpen(false)
                            setShowSettings(true)
                          }}
                          className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
                        >
                          Manage keys
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Per-chat parameters */}
                {onUpdateSettings && (
                  <div ref={controlsRef} className="relative">
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => {
                        setPickerOpen(false)
                        setControlsOpen((prev) => !prev)
                      }}
                      aria-label="Parameters"
                      title="Parameters"
                      className={cn(
                        'relative inline-flex h-[28px] w-[28px] items-center justify-center rounded-lg border border-border/50 bg-background/70 text-muted-foreground transition-colors hover:border-border hover:bg-muted/60 hover:text-foreground disabled:opacity-50',
                        controlsOpen && 'border-border bg-secondary text-foreground',
                      )}
                    >
                      <Settings2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                      {hasCustomControls && (
                        <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-foreground" />
                      )}
                    </button>

                    {controlsOpen && (
                      <div
                        className={cn(
                          'absolute right-0 z-50 w-[296px] rounded-2xl border border-border/70 bg-background/95 p-4 shadow-2xl backdrop-blur-xl space-y-4 text-left animate-in fade-in zoom-in-95 duration-150',
                          floating ? 'bottom-full mb-2.5' : 'top-full mt-2.5',
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold tracking-wide text-foreground">
                            Parameters
                          </span>
                          {hasCustomControls && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSettings({
                                  systemPrompt: undefined,
                                  temperature: undefined,
                                  maxTokens: undefined,
                                  thinkingEnabled: undefined,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors"
                              title="Reset all"
                            >
                              <RotateCcw className="h-3 w-3" strokeWidth={1.7} />
                              <span>Reset</span>
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-[11px] text-muted-foreground">
                            System prompt
                          </label>
                          <textarea
                            rows={2}
                            value={tabSettings?.systemPrompt ?? ''}
                            onChange={(e) =>
                              onUpdateSettings({ systemPrompt: e.target.value || undefined })
                            }
                            placeholder="Optional instructions..."
                            className="w-full resize-none rounded-xl border border-border/50 bg-muted/35 px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/60 outline-none transition-colors focus:border-border focus:bg-background"
                          />
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-muted-foreground">Temperature</span>
                            <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                              {typeof tabSettings?.temperature === 'number'
                                ? tabSettings.temperature.toFixed(1)
                                : 'Auto'}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={2}
                            step={0.1}
                            value={typeof tabSettings?.temperature === 'number' ? tabSettings.temperature : 0.7}
                            onChange={(e) =>
                              onUpdateSettings({ temperature: Number(e.target.value) })
                            }
                            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-foreground"
                          />
                          <div className="flex justify-between text-[10px] text-muted-foreground/60">
                            <span>Precise</span>
                            <span>Balanced</span>
                            <span>Creative</span>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-[11px] text-muted-foreground">
                            Max output
                          </span>
                          <div className="grid grid-cols-4 gap-0.5 rounded-xl border border-border/50 bg-muted/35 p-0.5">
                            {[
                              { label: 'Auto', val: undefined },
                              { label: '1K', val: 1024 },
                              { label: '4K', val: 4096 },
                              { label: '8K', val: 8192 },
                            ].map((opt) => {
                              const active = tabSettings?.maxTokens === opt.val
                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  onClick={() => onUpdateSettings({ maxTokens: opt.val })}
                                  className={cn(
                                    'rounded-lg py-1.5 text-[11px] font-mono transition-colors',
                                    active
                                      ? 'bg-foreground text-background shadow-sm'
                                      : 'text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-0.5">
                          <span className="text-[11px] text-muted-foreground">Reasoning</span>
                          <div className="flex items-center gap-0.5 rounded-xl border border-border/50 bg-muted/35 p-0.5">
                            {[
                              { label: 'Auto', val: undefined },
                              { label: 'Off', val: false },
                            ].map((opt) => {
                              const active = tabSettings?.thinkingEnabled === opt.val
                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  onClick={() => onUpdateSettings({ thinkingEnabled: opt.val })}
                                  className={cn(
                                    'rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors',
                                    active
                                      ? 'bg-foreground text-background shadow-sm'
                                      : 'text-muted-foreground hover:text-foreground',
                                  )}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </form>
  )
})
