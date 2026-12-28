'use client'

import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Info } from 'lucide-react'
import { Button } from './button'
import { cn } from '@/lib/utils'

interface ConfirmDialogProps {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
  variant?: 'danger' | 'default'
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  variant = 'default'
}: ConfirmDialogProps) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [onCancel])

  if (!mounted) return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
        onClick={onCancel}
      />

      {/* Dialog */}
      <div 
        className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-border/70 bg-card p-5 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
      >
        <div className="flex flex-col items-center text-center sm:flex-row sm:items-start sm:text-left gap-3.5">
          <div className={cn(
            "flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center border",
            variant === 'danger'
              ? "bg-destructive/10 text-destructive border-destructive/20"
              : "bg-secondary text-foreground border-border"
          )}>
            {variant === 'danger' ? (
              <AlertTriangle className="h-4 w-4" strokeWidth={1.7} />
            ) : (
              <Info className="h-4 w-4" strokeWidth={1.7} />
            )}
          </div>

          <div className="flex-1 min-w-0 mt-2 sm:mt-0">
            <h3 id="dialog-title" className="text-sm font-semibold text-foreground mb-1.5">
              {title}
            </h3>
            <p className="text-xs text-muted-foreground mb-5 leading-relaxed">
              {message}
            </p>

            <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={onCancel}
                className="w-full sm:w-auto"
              >
                {cancelLabel}
              </Button>
              <Button
                variant={variant === 'danger' ? 'destructive' : 'default'}
                size="sm"
                onClick={onConfirm}
                className="w-full sm:w-auto"
              >
                {confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
