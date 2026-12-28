import { cn } from '@/lib/utils'

interface LogoProps {
  className?: string
}

export function OpenAILogo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('h-4 w-4', className)}>
      <path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.52 2.9A5.98 5.98 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07ZM13.26 22.43a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.79.79 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5ZM3.6 18.3a4.47 4.47 0 0 1-.54-3.01l.14.09 4.78 2.75a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06L9.74 19.95a4.5 4.5 0 0 1-6.14-1.65ZM2.34 7.9a4.48 4.48 0 0 1 2.37-1.97v5.69a.77.77 0 0 0 .39.67l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9Zm16.6 3.85L13.1 8.37l2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.5 4.5 0 0 1-.68 8.1v-5.68a.79.79 0 0 0-.4-.67Zm2.01-3.02-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66ZM8.3 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08L8.7 5.46a.79.79 0 0 0-.39.68Zm1.1-2.36 2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5Z" />
    </svg>
  )
}

export function AnthropicLogo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('h-4 w-4', className)}>
      <path d="M13.83 3.5h3.07L23 20.5h-3.1l-1.35-3.85h-5.8L11.4 20.5H8.3l5.53-17Zm3.7 10.4L15.65 8.5l-1.88 5.4h3.76ZM7.1 3.5h3.07L4.07 20.5H1L7.1 3.5Z" />
    </svg>
  )
}

export function GeminiLogo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('h-4 w-4', className)}>
      <path d="M12 2c.2 5.4 4.6 9.8 10 10-5.4.2-9.8 4.6-10 10-.2-5.4-4.6-9.8-10-10 5.4-.2 9.8-4.6 10-10Z" />
    </svg>
  )
}

export function XAILogo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('h-4 w-4', className)}>
      <path d="M18.9 2H22l-7.2 8.2L23 22h-6.6l-5.2-6.8L5.3 22H2.2l7.7-8.8L1 2h6.8l4.7 6.2L18.9 2Zm-1.2 18h1.8L6.4 3.9H4.5L17.7 20Z" />
    </svg>
  )
}

export function MistralLogo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('h-4 w-4', className)}>
      <path d="M3 4h4v4H3V4Zm14 0h4v4h-4V4ZM3 8h8v4H3V8Zm10 0h8v4h-8V8ZM3 12h18v4H3v-4Zm0 4h4v4H3v-4Zm7 0h4v4h-4v-4Zm7 0h4v4h-4v-4Z" />
    </svg>
  )
}

export function LocalModelLogo({ className }: LogoProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('h-4 w-4', className)}>
      <rect x="4" y="5" width="16" height="10" rx="2" />
      <path d="M2 19h20" />
    </svg>
  )
}

export function ProviderLogoStrip({ className }: { className?: string }) {
  const items = [
    { name: 'OpenAI', Icon: OpenAILogo },
    { name: 'Anthropic', Icon: AnthropicLogo },
    { name: 'Google Gemini', Icon: GeminiLogo },
    { name: 'xAI Grok', Icon: XAILogo },
    { name: 'Mistral', Icon: MistralLogo },
    { name: 'Local Models', Icon: LocalModelLogo },
  ]

  return (
    <div className={cn('flex items-center gap-3 text-muted-foreground/80', className)}>
      {items.map(({ name, Icon }) => (
        <span
          key={name}
          title={name}
          aria-label={name}
          className="inline-flex items-center justify-center transition-colors hover:text-foreground"
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
      ))}
    </div>
  )
}
