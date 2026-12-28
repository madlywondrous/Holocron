'use client'

import { useEffect, useRef } from 'react'

const GLYPHS = ['.', '·', ':', '+', '*', '×']

/**
 * Lightweight, theme-aware animated ASCII dot-grid background.
 * Uses explicit rgba() colors + ResizeObserver so it always renders reliably.
 */
export function AsciiDotField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 0
    let height = 0
    let rafId = 0
    let paused = false
    const pointer = { x: -9999, y: -9999 }
    const cell = 24

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const rect = parent.getBoundingClientRect()
      width = rect.width || window.innerWidth
      height = rect.height || window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.floor(width * dpr))
      canvas.height = Math.max(1, Math.floor(height * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const onPointerMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      pointer.x = e.clientX - rect.left
      pointer.y = e.clientY - rect.top
    }

    const onPointerLeave = () => {
      pointer.x = -9999
      pointer.y = -9999
    }

    const onVisibility = () => {
      paused = document.hidden
    }

    const draw = (time: number) => {
      if (!paused && width > 0 && height > 0) {
        ctx.clearRect(0, 0, width, height)
        const isDark = document.documentElement.classList.contains('dark')
        const rgb = isDark ? '228, 228, 231' : '24, 24, 27'
        const t = time * 0.0014
        const cols = Math.ceil(width / cell) + 1
        const rows = Math.ceil(height / cell) + 1
        const cx = width * 0.5
        const cy = height * 0.5
        const maxDist = Math.hypot(cx, cy) || 1

        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'

        for (let r = 0; r < rows; r++) {
          const y = r * cell + cell * 0.5
          for (let c = 0; c < cols; c++) {
            const x = c * cell + cell * 0.5

            const radial = Math.hypot(x - cx, y - cy) / maxDist
            const wave =
              Math.sin(c * 0.28 + t * 1.6) * Math.cos(r * 0.28 - t * 1.2) +
              Math.sin(radial * 9.0 - t * 2.4) * 0.65

            const pd = Math.hypot(x - pointer.x, y - pointer.y)
            const cursorBoost = pd < 170 ? Math.pow(1 - pd / 170, 2) : 0

            const norm = Math.max(0, Math.min(1, (wave + 1.65) / 3.3))
            const intensity = Math.max(0, Math.min(1, norm + cursorBoost * 0.85))
            // Softly dim dots right behind the centered content for crisp readability
            const centerFade = Math.min(1, Math.max(0.28, radial * 1.6))
            const edgeFade = Math.max(0.22, 1 - radial * 0.55)
            const alpha = Math.min(
              0.78,
              (0.08 + norm * 0.28) * centerFade * edgeFade + cursorBoost * 0.42,
            )

            const gIdx = Math.min(
              GLYPHS.length - 1,
              Math.floor(intensity * GLYPHS.length),
            )
            const glyph = cursorBoost > 0.35 ? '+' : GLYPHS[gIdx]

            ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`
            ctx.fillText(glyph, x, y)
          }
        }
      }

      rafId = window.requestAnimationFrame(draw)
    }

    resize()
    const ro = typeof ResizeObserver !== 'undefined' && canvas.parentElement
      ? new ResizeObserver(resize)
      : null
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement)

    window.addEventListener('resize', resize)
    window.addEventListener('mousemove', onPointerMove, { passive: true })
    document.addEventListener('mouseleave', onPointerLeave)
    document.addEventListener('visibilitychange', onVisibility)

    rafId = window.requestAnimationFrame(draw)

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      if (ro) ro.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', onPointerMove)
      document.removeEventListener('mouseleave', onPointerLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full"
    />
  )
}
