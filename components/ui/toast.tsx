import React, { useState, useEffect } from 'react'
import { AlertCircle, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

interface Toast {
  id: string
  message: string
  type: 'success' | 'error' | 'info'
  duration?: number
}

interface ToastContainerProps {
  toasts: Toast[]
  onRemove: (id: string) => void
}

export function ToastContainer({ toasts, onRemove }: ToastContainerProps) {
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-1.5">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onRemove={onRemove} />
      ))}
    </div>
  )
}

function ToastItem({ toast, onRemove }: { toast: Toast; onRemove: (id: string) => void }) {
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const raf = requestAnimationFrame(() => setIsVisible(true))
    const duration = toast.duration ?? (toast.type === 'error' ? 3600 : 2200)
    const timer = setTimeout(() => {
      setIsVisible(false)
      setTimeout(() => onRemove(toast.id), 180)
    }, duration)

    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [toast.id, toast.duration, toast.type, onRemove])

  const handleRemove = () => {
    setIsVisible(false)
    setTimeout(() => onRemove(toast.id), 180)
  }

  return (
    <button
      type="button"
      onClick={handleRemove}
      className={cn(
        'pointer-events-auto inline-flex items-center gap-2 rounded-full border border-border/80 bg-popover px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-lg transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]',
        isVisible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-1.5 scale-[0.97]',
      )}
      role="status"
      aria-live="polite"
    >
      {toast.type === 'success' && (
        <Check className="h-3 w-3 text-foreground/80" strokeWidth={2.2} />
      )}
      {toast.type === 'error' && (
        <AlertCircle className="h-3 w-3 text-destructive" strokeWidth={2} />
      )}
      <span>{toast.message}</span>
    </button>
  )
}

export function useToast() {
  const [toasts, setToasts] = useState<Toast[]>([])

  const addToast = (message: string, type: Toast['type'] = 'info', duration?: number) => {
    const id = crypto.randomUUID()
    const toast: Toast = { id, message, type, duration }
    setToasts((prev) => [...prev, toast])
    return id
  }

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id))
  }

  return { toasts, addToast, removeToast }
}
