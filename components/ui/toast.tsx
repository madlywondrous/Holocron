import React, { useState, useEffect } from 'react'
import { Check, Info, X } from 'lucide-react'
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
    <div className="fixed top-14 right-4 z-[60] pointer-events-none">
      <div className="flex flex-col gap-2 items-end">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onRemove={onRemove} />
        ))}
      </div>
    </div>
  )
}

function ToastItem({ toast, onRemove }: { toast: Toast; onRemove: (id: string) => void }) {
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const raf = requestAnimationFrame(() => setIsVisible(true))
    const duration = toast.duration || 4000
    const timer = setTimeout(() => {
      setIsVisible(false)
      setTimeout(() => onRemove(toast.id), 220)
    }, duration)

    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [toast.id, toast.duration, onRemove])

  const handleRemove = () => {
    setIsVisible(false)
    setTimeout(() => onRemove(toast.id), 220)
  }

  return (
    <div
      className={cn(
        'pointer-events-auto flex items-center gap-2.5 px-3 py-2.5 rounded-xl shadow-md border backdrop-blur-md transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
        'w-auto min-w-[200px] max-w-xs',
        {
          'bg-card/95 border-emerald-500/40 text-foreground': toast.type === 'success',
          'bg-card/95 border-destructive/40 text-foreground': toast.type === 'error',
          'bg-card/95 border-border text-foreground': toast.type === 'info',
        },
        isVisible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 -translate-y-1.5 scale-[0.97]',
      )}
    >
      <div className="flex-shrink-0">
        {toast.type === 'success' && (
          <div className="w-4 h-4 rounded-full bg-emerald-500/10 flex items-center justify-center">
            <Check className="w-2.5 h-2.5 text-emerald-500" strokeWidth={2.2} />
          </div>
        )}
        {toast.type === 'error' && (
          <div className="w-4 h-4 rounded-full bg-destructive/10 flex items-center justify-center">
            <X className="w-2.5 h-2.5 text-destructive" strokeWidth={2.2} />
          </div>
        )}
        {toast.type === 'info' && (
          <div className="w-4 h-4 rounded-full bg-muted flex items-center justify-center">
            <Info className="w-2.5 h-2.5 text-foreground/80" strokeWidth={2} />
          </div>
        )}
      </div>
      <p className="text-xs font-medium flex-1 leading-tight">{toast.message}</p>
      <button
        onClick={handleRemove}
        className="flex-shrink-0 w-5 h-5 flex items-center justify-center rounded hover:bg-muted transition-colors"
      >
        <X className="w-3 h-3 text-muted-foreground" strokeWidth={1.8} />
      </button>
    </div>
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
