'use client'

import React, { useCallback, useMemo, useState } from 'react'
import { Check, Copy, RefreshCw, RotateCcw, Terminal } from 'lucide-react'
import { HolocronLogo } from '@/components/ui/holocron-logo'

interface ErrorBoundaryState {
  hasError: boolean
  error?: Error
  componentStack?: string
}

interface ErrorFallbackProps {
  error: Error
  componentStack?: string
  reset: () => void
}

interface ErrorBoundaryProps {
  children: React.ReactNode
  fallback?: React.ComponentType<ErrorFallbackProps>
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Error caught by boundary:', error, errorInfo)
    this.setState({ componentStack: errorInfo.componentStack ?? undefined })
  }

  render() {
    if (this.state.hasError && this.state.error) {
      const FallbackComponent = this.props.fallback || DefaultErrorFallback
      return (
        <FallbackComponent
          error={this.state.error}
          componentStack={this.state.componentStack}
          reset={() =>
            this.setState({
              hasError: false,
              error: undefined,
              componentStack: undefined,
            })
          }
        />
      )
    }

    return this.props.children
  }
}

function DefaultErrorFallback({ error, componentStack, reset }: ErrorFallbackProps) {
  const [copied, setCopied] = useState(false)

  const timestamp = useMemo(() => new Date().toISOString().replace('T', ' ').slice(0, 19), [])
  const routePath = typeof window !== 'undefined' ? window.location.pathname : '/'

  const stackLines = useMemo(() => {
    if (!error.stack) return []
    return error.stack
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('at '))
      .slice(0, 6)
  }, [error.stack])

  const componentLines = useMemo(() => {
    if (!componentStack) return []
    return componentStack
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 4)
  }, [componentStack])

  const copyReport = useCallback(async () => {
    const report = [
      `[${timestamp}] ${error.name || 'Error'}: ${error.message || 'Unknown error'}`,
      `route: ${routePath}`,
      stackLines.length > 0 ? `\nstack:\n${stackLines.map((l) => `  ${l}`).join('\n')}` : '',
      componentLines.length > 0 ? `\ncomponent:\n${componentLines.map((l) => `  ${l}`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    try {
      await navigator.clipboard.writeText(report)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard permission errors
    }
  }, [componentLines, error.message, error.name, routePath, stackLines, timestamp])

  return (
    <div className="min-h-dvh w-full bg-background p-6 sm:p-10 text-foreground animate-in fade-in duration-200">
      <div className="w-full max-w-2xl space-y-5">
        {/* Top-left brand breadcrumb */}
        <div className="flex items-center gap-2">
          <HolocronLogo className="h-[18px] w-[18px] text-foreground/90" />
          <span className="text-xs font-semibold text-border select-none">/</span>
          <span className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Error
          </span>
        </div>

        {/* Terminal diagnostic card */}
        <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border/50 bg-muted/30 px-3.5 py-2">
            <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
              <Terminal className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>runtime exception</span>
            </div>
            <button
              type="button"
              onClick={copyReport}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" strokeWidth={2} />
                  <span>copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" strokeWidth={1.6} />
                  <span>copy</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-3 p-4 font-mono text-xs leading-relaxed">
            <div className="space-y-1">
              <div className="text-destructive font-medium">
                {error.name || 'Error'}
              </div>
              <div className="text-foreground break-words">
                {error.message || 'An unexpected runtime error occurred.'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/40 pt-2.5 text-[11px] text-muted-foreground">
              <span>route: {routePath}</span>
              <span>time: {timestamp}</span>
            </div>

            {stackLines.length > 0 && (
              <div className="border-t border-border/40 pt-2.5 space-y-0.5 text-[11px] text-muted-foreground overflow-x-auto">
                {stackLines.map((line, idx) => (
                  <div key={idx} className="whitespace-pre">
                    {line}
                  </div>
                ))}
              </div>
            )}

            {componentLines.length > 0 && (
              <div className="border-t border-border/40 pt-2.5 space-y-0.5 text-[11px] text-muted-foreground/80 overflow-x-auto">
                {componentLines.map((line, idx) => (
                  <div key={idx} className="whitespace-pre">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Compact actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-foreground px-3 text-xs font-medium text-background transition-colors hover:bg-foreground/90"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.8} />
            <span>Retry</span>
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border/70 bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          >
            <RefreshCw className="h-3 w-3" strokeWidth={1.7} />
            <span>Reload</span>
          </button>
        </div>
      </div>
    </div>
  )
}
