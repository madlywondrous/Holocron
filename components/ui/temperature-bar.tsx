'use client'

import React, { useCallback, useRef } from 'react'
import { cn } from '@/lib/utils'

interface TemperatureBarProps {
  value?: number
  onChange: (value: number) => void
  className?: string
}

const STEPS = 20 // 0.0 to 2.0 in 0.1 increments (21 ticks: 0..20)

/**
 * Returns a restrained cool-to-warm thermal color for a normalized position (0..1).
 * 0.0 (precise) = cool blue → 0.5 (balanced) = warm gold → 1.0 (creative) = coral red.
 */
export function getTemperatureColor(t: number): string {
  const clamped = Math.max(0, Math.min(1, t))
  // Interpolate HSL hue from 210° (cool blue) through 165° (teal), 42° (amber) to 6° (coral-red)
  let hue: number
  let sat: number
  let light: number
  if (clamped < 0.35) {
    const p = clamped / 0.35
    hue = 212 - p * 32 // 212 -> 180
    sat = 78 - p * 10
    light = 62
  } else if (clamped < 0.65) {
    const p = (clamped - 0.35) / 0.3
    hue = 180 - p * 136 // 180 -> 44
    sat = 68 + p * 20
    light = 60
  } else {
    const p = (clamped - 0.65) / 0.35
    hue = 44 - p * 38 // 44 -> 6
    sat = 88
    light = 60
  }
  return `hsl(${Math.round(hue)} ${Math.round(sat)}% ${Math.round(light)}%)`
}

export function TemperatureBar({ value, onChange, className }: TemperatureBarProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const current = typeof value === 'number' ? value : 0.7
  const activeCount = Math.round(Math.max(0, Math.min(2, current)) * 10)

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      const stepped = Math.round(ratio * STEPS) / 10
      onChange(Number(stepped.toFixed(1)))
    },
    [onChange],
  )

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="Temperature"
      aria-valuemin={0}
      aria-valuemax={2}
      aria-valuenow={current}
      onPointerDown={(e) => {
        draggingRef.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        updateFromClientX(e.clientX)
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return
        updateFromClientX(e.clientX)
      }}
      onPointerUp={(e) => {
        if (!draggingRef.current) return
        draggingRef.current = false
        e.currentTarget.releasePointerCapture(e.pointerId)
      }}
      onPointerCancel={() => {
        draggingRef.current = false
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault()
          onChange(Number(Math.min(2, current + 0.1).toFixed(1)))
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault()
          onChange(Number(Math.max(0, current - 0.1).toFixed(1)))
        }
      }}
      className={cn(
        'flex h-5 w-full cursor-pointer select-none items-center gap-[3px] touch-none focus:outline-none',
        className,
      )}
    >
      {Array.from({ length: STEPS }).map((_, idx) => {
        const ratio = idx / (STEPS - 1)
        const isFilled = idx < activeCount
        return (
          <span
            key={idx}
            className={cn(
              'h-4 flex-1 rounded-[2.5px] transition-all duration-100',
              !isFilled && 'bg-muted/80',
            )}
            style={
              isFilled
                ? {
                    backgroundColor: getTemperatureColor(ratio),
                  }
                : undefined
            }
          />
        )
      })}
    </div>
  )
}
