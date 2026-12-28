'use client'

import React, { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'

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
  onCancel,
}: RenameDialogProps) {
  const [mounted, setMounted] = useState(false)
  const [value, setValue] = useState(initialValue)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setMounted(true)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onCancel])

  useEffect(() => {
    if (mounted && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [mounted])

  if (!mounted) return null

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px] animate-in fade-in duration-150"
        onClick={onCancel}
      />

      <div
        className="relative z-10 w-full max-w-[320px] rounded-2xl border border-border/70 bg-background/95 p-4 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-dialog-title"
      >
        <h3 id="rename-dialog-title" className="text-[13px] font-semibold text-foreground">
          {title}
        </h3>

        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value.trim()) {
              e.preventDefault()
              onConfirm(value.trim())
            }
          }}
          className="mt-3 h-8 w-full rounded-lg border border-border/60 bg-muted/35 px-2.5 text-xs font-medium text-foreground outline-none transition-colors focus:border-border focus:bg-background"
          placeholder="Enter name"
        />

        <div className="mt-4 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-7 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(value.trim())}
            disabled={!value.trim()}
            className="inline-flex h-7 items-center justify-center rounded-lg bg-foreground px-3 text-xs font-medium text-background transition-colors hover:bg-foreground/90 disabled:opacity-40"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
