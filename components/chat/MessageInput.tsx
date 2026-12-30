import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Database,
  FileText,
  Folder,
  Image as ImageIcon,
  Mic,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Square,
  Star,
  X,
} from 'lucide-react'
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
import { getTemperatureColor, TemperatureBar } from '@/components/ui/temperature-bar'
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
  restoredDraft?: { id: number; text: string; attachments: ChatAttachment[] } | null
  onRestoredDraftConsumed?: () => void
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
  restoredDraft = null,
  onRestoredDraftConsumed,
}: MessageInputProps) {
  const [inputValue, setInputValue] = useState('')
  const [attachments, setAttachments] = useState<ChatAttachment[]>([])

  // Restore a failed prompt back into the composer so the user can retry or switch models
  useEffect(() => {
    if (!restoredDraft) return
    setInputValue((prev) => (prev.trim() ? `${restoredDraft.text}\n${prev}` : restoredDraft.text))
    if (restoredDraft.attachments.length > 0) {
      setAttachments((prev) => [...restoredDraft.attachments, ...prev])
    }
    requestAnimationFrame(() => textareaRef.current?.focus())
    onRestoredDraftConsumed?.()
  }, [restoredDraft, onRestoredDraftConsumed])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [contextMenuOpen, setContextMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [pickerFilter, setPickerFilter] = useState<string>('all')
  const [isRecording, setIsRecording] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)

  const dictationBaseTextRef = useRef('')
  const cancelRecordingRef = useRef(false)
  const tauriUnlistenRef = useRef<(() => void) | null>(null)
  const webRecognitionRef = useRef<{ stop: () => void; abort: () => void } | null>(null)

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
  const rawRagDocs = useMemoryStore((s) => s.ragDocuments)
  const ragDocCount = Array.isArray(rawRagDocs) ? rawRagDocs.length : 0

  const stopDictationCleanup = () => {
    if (tauriUnlistenRef.current) {
      tauriUnlistenRef.current()
      tauriUnlistenRef.current = null
    }
    webRecognitionRef.current = null
    setIsRecording(false)
  }

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true
      if (webRecognitionRef.current) {
        try {
          webRecognitionRef.current.abort()
        } catch {
          // Ignore
        }
      }
      if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
        void import('@tauri-apps/api/core')
          .then(({ invoke }) => invoke('stop_dictation'))
          .catch(() => {})
      }
      stopDictationCleanup()
    }
  }, [])

  const applyTranscript = (transcript: string) => {
    if (cancelRecordingRef.current) return
    const clean = transcript.trim()
    const base = dictationBaseTextRef.current
    setInputValue(base ? (clean ? `${base} ${clean}` : base) : clean)
  }

  const startRecording = async () => {
    setVoiceError(null)
    cancelRecordingRef.current = false
    dictationBaseTextRef.current = inputValue.trim()

    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

    // 1. macOS Desktop (Tauri): Apple's built-in SFSpeechRecognizer (free, real-time, offline-capable)
    if (isTauri) {
      try {
        const [{ invoke }, { listen }] = await Promise.all([
          import('@tauri-apps/api/core'),
          import('@tauri-apps/api/event'),
        ])

        const unlisten = await listen<{ type?: string; text?: string; error?: string }>(
          'dictation-event',
          (event) => {
            const payload = event.payload
            if (!payload) return
            if (payload.type === 'partial' && typeof payload.text === 'string') {
              applyTranscript(payload.text)
            } else if (payload.type === 'final') {
              if (typeof payload.text === 'string' && payload.text.trim()) {
                applyTranscript(payload.text)
              }
              stopDictationCleanup()
              requestAnimationFrame(() => textareaRef.current?.focus())
            } else if (payload.type === 'error') {
              setVoiceError(payload.error || 'Dictation error.')
              stopDictationCleanup()
            } else if (payload.type === 'ended') {
              stopDictationCleanup()
              requestAnimationFrame(() => textareaRef.current?.focus())
            }
          },
        )
        tauriUnlistenRef.current = unlisten

        await invoke('start_dictation')
        setIsRecording(true)
        requestAnimationFrame(() => textareaRef.current?.focus())
      } catch (err) {
        stopDictationCleanup()
        setVoiceError(
          err instanceof Error ? err.message : 'Could not start macOS dictation.',
        )
      }
      return
    }

    // 2. Web browser: built-in SpeechRecognition / webkitSpeechRecognition (free, real-time)
    const SpeechRec =
      typeof window !== 'undefined'
        ? (
            window as unknown as {
              SpeechRecognition?: new () => {
                continuous: boolean
                interimResults: boolean
                lang: string
                onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null
                onerror: ((ev: { error?: string }) => void) | null
                onend: (() => void) | null
                start: () => void
                stop: () => void
                abort: () => void
              }
              webkitSpeechRecognition?: new () => {
                continuous: boolean
                interimResults: boolean
                lang: string
                onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null
                onerror: ((ev: { error?: string }) => void) | null
                onend: (() => void) | null
                start: () => void
                stop: () => void
                abort: () => void
              }
            }
          ).SpeechRecognition ||
          (window as unknown as { webkitSpeechRecognition?: new () => {
            continuous: boolean
            interimResults: boolean
            lang: string
            onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null
            onerror: ((ev: { error?: string }) => void) | null
            onend: (() => void) | null
            start: () => void
            stop: () => void
            abort: () => void
          } }).webkitSpeechRecognition
        : undefined

    if (!SpeechRec) {
      setVoiceError('Live dictation is not supported in this browser. Try Chrome or Safari.')
      return
    }

    try {
      const recognition = new SpeechRec()
      recognition.continuous = true
      recognition.interimResults = true
      recognition.lang = navigator.language || 'en-US'
      webRecognitionRef.current = recognition

      recognition.onresult = (event) => {
        let combined = ''
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0]?.transcript || ''
        }
        applyTranscript(combined)
      }

      recognition.onerror = (event) => {
        if (event.error && event.error !== 'no-speech' && event.error !== 'aborted') {
          setVoiceError(`Speech error: ${event.error}`)
        }
      }

      recognition.onend = () => {
        stopDictationCleanup()
        requestAnimationFrame(() => textareaRef.current?.focus())
      }

      recognition.start()
      setIsRecording(true)
      requestAnimationFrame(() => textareaRef.current?.focus())
    } catch {
      stopDictationCleanup()
      setVoiceError('Could not start browser speech recognition.')
    }
  }

  const finishRecording = (cancel: boolean) => {
    cancelRecordingRef.current = cancel
    if (cancel) {
      setInputValue(dictationBaseTextRef.current)
    }

    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
    if (isTauri) {
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('stop_dictation'))
        .catch(() => {})
      if (cancel) stopDictationCleanup()
      return
    }

    if (webRecognitionRef.current) {
      try {
        if (cancel) webRecognitionRef.current.abort()
        else webRecognitionRef.current.stop()
      } catch {
        stopDictationCleanup()
      }
    } else {
      stopDictationCleanup()
    }
  }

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
            ? 'border-border/80 bg-card shadow-lg'
            : 'border-border bg-card shadow-sm',
          centered && 'shadow-lg',
          isDragging
            ? 'border-primary/60 ring-1 ring-primary/25'
            : 'hover:border-border focus-within:border-primary/45',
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

        {voiceError && (
          <div className="mx-3 mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
            <span className="truncate">{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="shrink-0 opacity-75 hover:opacity-100"
              aria-label="Dismiss voice error"
            >
              <X className="h-3 w-3" strokeWidth={1.8} />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2.5 p-3">
          <div className="flex-1 min-w-0">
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
              placeholder={isRecording ? 'Listening...' : placeholder}
              aria-label="Message input"
              disabled={isLoading}
              className={cn(
                'min-h-[20px] max-h-[150px] w-full resize-none border-none bg-transparent text-base sm:text-sm leading-5 outline-none transition-colors duration-200 placeholder:text-muted-foreground focus:ring-0 disabled:opacity-50',
                isRecording ? 'text-muted-foreground' : 'text-foreground',
              )}
              rows={1}
              style={{ height: 'auto' }}
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isRecording ? (
              <button
                type="button"
                onClick={() => finishRecording(false)}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-destructive text-destructive-foreground shadow-sm transition-all hover:opacity-90 active:scale-95"
                title="Stop dictation"
                aria-label="Stop dictation"
              >
                <span className="flex items-center gap-[2px]" aria-hidden="true">
                  <span className="holocron-wave-bar" />
                  <span className="holocron-wave-bar" />
                  <span className="holocron-wave-bar" />
                  <span className="holocron-wave-bar" />
                  <span className="holocron-wave-bar" />
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isLoading}
                onClick={startRecording}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
                title="Live dictation"
                aria-label="Start live dictation"
              >
                <Mic className="h-4 w-4" strokeWidth={1.7} />
              </button>
            )}

            {isLoading && onStop ? (
              <span className="holocron-stop-wrap">
                <button
                  type="button"
                  onClick={onStop}
                  className="relative z-10 flex h-[29px] w-[29px] items-center justify-center rounded-[11.5px] bg-card text-foreground transition-colors hover:bg-secondary active:scale-95"
                  title="Stop generating (Esc)"
                  aria-label="Stop generating"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              </span>
            ) : (
              <button
                type="submit"
                disabled={isLoading || (!inputValue.trim() && attachments.length === 0)}
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-xl font-medium',
                  (inputValue.trim() || attachments.length > 0) && !isLoading
                    ? 'holocron-send-ready'
                    : 'cursor-not-allowed bg-muted/70 text-muted-foreground transition-colors',
                )}
                title={isLoading ? 'Sending...' : 'Send message'}
              >
                {isLoading ? (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <ArrowUp className="holocron-send-arrow h-4 w-4" strokeWidth={2} />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Bottom Composer Bar */}
        {onModelChange && (
          <div className="border-t border-border/40 bg-muted/20 px-2.5 py-1 rounded-b-2xl">
            <div className="flex items-center justify-between gap-2">
              {/* Left controls: Add context + Model picker */}
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground min-w-0">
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
                      'inline-flex h-[24px] w-[24px] items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-40',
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
                        'absolute left-0 z-50 w-[224px] rounded-xl border border-border/80 bg-popover/95 p-1.5 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150',
                        floating ? 'bottom-full mb-2' : 'top-full mt-2',
                      )}
                    >
                      <div className="px-2.5 pt-1 pb-1 text-[11px] font-medium text-foreground/60">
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

                      <div className="my-1 border-t border-border/40" />

                      <div className="space-y-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setContextMenuOpen(false)
                            setShowSettings(true, 'memory')
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Database className="h-3.5 w-3.5 text-muted-foreground shrink-0" strokeWidth={1.6} />
                            <span className="truncate">Knowledge Base</span>
                          </span>
                          <span className="text-[11px] font-mono text-foreground/65 shrink-0">
                            {!ragEnabled
                              ? 'Off'
                              : ragDocCount > 0
                                ? `${ragDocCount} doc${ragDocCount === 1 ? '' : 's'}`
                                : 'Manage'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setMemoryEnabled(!memoryEnabled)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                              aria-hidden="true"
                            >
                              <path d="M9.5 18.5v2.5" />
                              <path d="M12.5 18.2c.4 1.3 1.4 2.1 2.8 2.1 1.7 0 3.1-1.3 3.2-3 1.8-.6 3-2.3 3-4.2 0-1.6-.8-3-2.1-3.8-.3-2.6-2.5-4.6-5.2-4.6-1 0-1.9.3-2.7.8-.7-.6-1.7-1-2.8-1-2.3 0-4.2 1.8-4.4 4.1C3 9.7 2.2 11 2.2 12.5c0 2.4 1.9 4.4 4.3 4.5.7.9 1.8 1.5 3 1.5h3Z" />
                              <path d="M8.5 9.8c1.1 0 2 .9 2 2" />
                              <path d="M15.6 10.2c-.9.5-1.5 1.4-1.5 2.5" />
                            </svg>
                            <span className="truncate">Memory</span>
                          </span>
                          <span
                            className={cn(
                              'rounded px-1.5 py-0.5 text-[11px] font-mono shrink-0',
                              memoryEnabled
                                ? 'bg-primary/15 text-primary'
                                : 'bg-muted/70 text-foreground/65',
                            )}
                          >
                            {memoryEnabled ? 'On' : 'Off'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Model Selector Trigger & Popover */}
                <div ref={pickerRef} className="relative min-w-0">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setContextMenuOpen(false)
                      setControlsOpen(false)
                      setPickerOpen((prev) => !prev)
                    }}
                    className={cn(
                      'inline-flex h-[26px] items-center gap-1 rounded-md px-1.5 text-xs font-medium text-foreground/90 transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-50',
                      pickerOpen && 'bg-muted/70 text-foreground',
                    )}
                    title={
                      activeModelInfo
                        ? `${activeModelInfo.label}${activeContextWindow ? ` · ${formatContextWindow(activeContextWindow)} context` : ''}`
                        : 'Select model'
                    }
                  >
                    <span className="truncate max-w-[140px] sm:max-w-[200px]">
                      {activeModelInfo?.label ?? modelId ?? 'Select model'}
                    </span>
                    <ChevronDown
                      className={cn(
                        'h-3 w-3 shrink-0 text-muted-foreground/70 transition-transform duration-150',
                        pickerOpen && 'rotate-180',
                      )}
                      strokeWidth={1.7}
                    />
                  </button>

                  {pickerOpen && (
                    <div
                      className={cn(
                        'absolute left-0 z-50 w-[308px] sm:w-[340px] rounded-xl border border-border/80 bg-popover/95 p-2 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150',
                        floating ? 'bottom-full mb-2' : 'top-full mt-2',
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
              </div>

              {/* Right controls: Per-chat parameters */}
              <div className="flex items-center gap-1 shrink-0">
                {/* Per-chat parameters */}
                {onUpdateSettings && (
                  <div ref={controlsRef} className="relative">
                    <button
                      type="button"
                      disabled={isLoading}
                      onClick={() => {
                        setContextMenuOpen(false)
                        setPickerOpen(false)
                        setControlsOpen((prev) => !prev)
                      }}
                      aria-label="Parameters"
                      title="Parameters"
                      className={cn(
                        'relative inline-flex h-[26px] w-[26px] items-center justify-center rounded-md border border-border/60 bg-background/80 text-foreground/75 transition-colors hover:border-border hover:bg-muted/60 hover:text-foreground disabled:opacity-50',
                        controlsOpen && 'border-border bg-secondary text-foreground',
                      )}
                    >
                      <Settings2 className="h-3.5 w-3.5" strokeWidth={1.65} />
                      {hasCustomControls && (
                        <span className="absolute right-[3px] top-[3px] h-[5px] w-[5px] rounded-full bg-primary ring-[1.5px] ring-card" />
                      )}
                    </button>

                    {controlsOpen && (
                      <div
                        className={cn(
                          'absolute right-0 z-50 w-[268px] rounded-xl border border-border/80 bg-popover/95 p-3 shadow-2xl backdrop-blur-xl space-y-3 text-left animate-in fade-in zoom-in-95 duration-150',
                          floating ? 'bottom-full mb-2' : 'top-full mt-2',
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-foreground">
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
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-foreground/70 hover:bg-muted/60 hover:text-foreground transition-colors"
                              title="Reset all"
                            >
                              <RotateCcw className="h-3 w-3" strokeWidth={1.7} />
                              <span>Reset</span>
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium text-foreground/75">Temperature</span>
                            <span
                              className="font-mono text-[11px] tabular-nums font-medium text-foreground"
                              style={
                                typeof tabSettings?.temperature === 'number'
                                  ? { color: getTemperatureColor(tabSettings.temperature / 2) }
                                  : undefined
                              }
                            >
                              {typeof tabSettings?.temperature === 'number'
                                ? tabSettings.temperature.toFixed(1)
                                : 'Auto'}
                            </span>
                          </div>
                          <TemperatureBar
                            value={tabSettings?.temperature}
                            onChange={(next) => onUpdateSettings({ temperature: next })}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[11px] font-medium text-foreground/75 shrink-0">
                            Max output
                          </span>
                          <div className="inline-flex items-center rounded-md border border-border/65 bg-muted/45 p-0.5">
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
                                    'h-[20px] rounded px-2 text-[11px] font-mono leading-none transition-colors',
                                    active
                                      ? 'border border-border/80 bg-background text-foreground shadow-sm'
                                      : 'border border-transparent text-foreground/65 hover:text-foreground',
                                  )}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-foreground/75">Reasoning</span>
                          <div className="inline-flex items-center rounded-md border border-border/65 bg-muted/45 p-0.5">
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
                                    'h-[20px] rounded px-2.5 text-[11px] font-medium leading-none transition-colors',
                                    active
                                      ? 'border border-border/80 bg-background text-foreground shadow-sm'
                                      : 'border border-transparent text-foreground/65 hover:text-foreground',
                                  )}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        <div className="border-t border-border/45 pt-2.5 space-y-1">
                          <label className="block text-[11px] font-medium text-foreground/75">
                            System prompt
                          </label>
                          <textarea
                            rows={1}
                            value={tabSettings?.systemPrompt ?? ''}
                            onChange={(e) =>
                              onUpdateSettings({ systemPrompt: e.target.value || undefined })
                            }
                            placeholder="Optional instructions..."
                            className="w-full resize-none rounded-md border border-border/50 bg-transparent px-2 py-1.5 text-xs leading-snug text-foreground placeholder:text-foreground/40 outline-none transition-colors focus:border-border focus:bg-background/50"
                          />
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
