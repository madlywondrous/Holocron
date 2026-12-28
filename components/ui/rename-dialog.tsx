'use client'

import React, { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Pencil } from 'lucide-react'
import { Button } from './button'
import { Input } from './input'

interface RenameDialogProps {
  title: string
  initialValue: string
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: (newValue: string) => void
  onCancel: () => void
}

export function RenameDialog({
  title,
  initialValue,
  confirmLabel = 'Save',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel
}: RenameDialogProps) {
  const [mounted, setMounted] = useState(false)
  const [value, setValue] = useState(initialValue)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setMounted(true)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onCancel])

  useEffect(() => {
    if (mounted && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [mounted])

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
        aria-labelledby="rename-dialog-title"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center border bg-secondary text-foreground border-border">
              <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
            </div>
            <h3 id="rename-dialog-title" className="text-sm font-semibold text-foreground">
              {title}
            </h3>
          </div>
          
          <div>
            <Input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onConfirm(value)
                }
              }}
              className="w-full h-9 text-sm font-medium bg-background"
              placeholder="Enter new tab name"
            />
          </div>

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
              size="sm"
              onClick={() => onConfirm(value)}
              disabled={!value.trim()}
              className="w-full sm:w-auto"
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
