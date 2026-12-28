'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Cpu,
  Droplet,
  Flame,
  Globe,
  Key,
  Network,
  Sparkles,
  Users,
  Wind,
  Zap,
} from 'lucide-react'
import {
  AnthropicLogo,
  GeminiLogo,
  LocalModelLogo,
  MistralLogo,
  OpenAILogo,
  XAILogo,
} from '@/components/ui/provider-logos'
import { cn } from '@/lib/utils'

export function AutoDetectLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('h-4 w-4', className)}
    >
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
      <path d="M11 8.2v5.6M8.2 11h5.6" strokeWidth="1.5" />
    </svg>
  )
}

export function ProviderIcon({
  presetId,
  className,
}: {
  presetId: string
  className?: string
}) {
  switch (presetId) {
    case 'auto':
      return <AutoDetectLogo className={className} />
    case 'openai':
      return <OpenAILogo className={className} />
    case 'anthropic':
      return <AnthropicLogo className={className} />
    case 'google':
      return <GeminiLogo className={className} />
    case 'xai':
      return <XAILogo className={className} />
    case 'mistral':
      return <MistralLogo className={className} />
    case 'local':
      return <LocalModelLogo className={className} />
    case 'openrouter':
      return <Network className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'groq':
      return <Zap className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'deepseek':
      return <Droplet className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'perplexity':
      return <Globe className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'nvidia':
      return <Cpu className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'fireworks':
      return <Flame className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'together':
      return <Users className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'featherless':
      return <Wind className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    case 'zai':
      return <Sparkles className={cn('h-4 w-4', className)} strokeWidth={1.7} />
    default:
      return <Key className={cn('h-4 w-4', className)} strokeWidth={1.7} />
  }
}

export interface ProviderOption {
  id: string
  name: string
}

interface ProviderSelectProps {
  value: string
  onChange: (value: string) => void
  options: ProviderOption[]
  className?: string
}

/**
 * Icon-only closed trigger with full logo + name dropdown list.
 */
export function ProviderSelect({
  value,
  onChange,
  options,
  className,
}: ProviderSelectProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  const selectedLabel =
    options.find((o) => o.id === value)?.name ?? 'Auto-Detect'

  useEffect(() => {
    if (!open) return
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onEsc, true)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onEsc, true)
    }
  }, [open])

  return (
    <div ref={rootRef} className={cn('relative shrink-0', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Provider: ${selectedLabel}`}
        title={selectedLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="flex h-10 w-10 items-center justify-center rounded-xl border border-border/60 bg-card/60 text-foreground/90 hover:bg-muted/70 hover:border-border transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/50"
      >
        <ProviderIcon presetId={value} className="h-5 w-5 text-[20px] text-foreground" />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 top-full z-50 mt-2 w-52 max-h-64 overflow-y-auto scrollbar-thin rounded-xl border border-border/70 bg-popover p-1 shadow-2xl animate-in fade-in zoom-in-95 duration-100"
        >
          {options.map((opt) => {
            const active = opt.id === value
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.id)
                  setOpen(false)
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-xs transition-colors text-left',
                  active
                    ? 'bg-secondary text-foreground font-medium'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <ProviderIcon presetId={opt.id} className="h-[18px] w-[18px] text-[19px] shrink-0 text-foreground/90" />
                  <span className="truncate">{opt.name}</span>
                </span>
                {active && (
                  <Check className="h-3.5 w-3.5 text-foreground shrink-0" strokeWidth={2} />
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
