import { cn } from '@/lib/utils'

interface HolocronLogoProps {
  className?: string
}

/**
 * Exact traced transparent SVG mark for Holocron.
 * Uses `currentColor` so it adapts natively to light and dark themes with zero background box.
 */
export function HolocronLogo({ className }: HolocronLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="16.65 16.15 116.71 116.71"
      fill="none"
      aria-hidden="true"
      className={cn('block shrink-0', className)}
    >
      <path fill="currentColor" d="M 58.00 24.48 Q 55.00 26.31 38.98 45.66 Q 22.96 65.00 21.96 66.50 Q 20.96 68.00 20.80 70.00 Q 20.65 72.00 26.32 78.02 Q 32.00 84.04 38.50 89.04 Q 45.00 94.04 46.50 93.54 Q 48.00 93.04 50.02 91.02 Q 52.04 89.00 59.52 80.18 Q 67.00 71.35 70.00 69.85 Q 73.00 68.35 76.32 68.68 Q 79.65 69.00 80.98 71.00 Q 82.31 73.00 81.40 76.00 Q 80.48 79.00 65.22 98.00 Q 49.96 117.00 47.96 120.50 Q 45.96 124.00 46.98 125.02 Q 48.00 126.04 49.50 126.20 Q 51.00 126.35 68.50 125.85 Q 86.00 125.35 88.50 123.70 Q 91.00 122.04 93.52 119.02 Q 96.04 116.00 111.54 95.00 Q 127.04 74.00 128.04 72.50 Q 129.04 71.00 129.20 68.50 Q 129.35 66.00 128.18 64.48 Q 127.00 62.96 124.00 61.72 Q 121.00 60.48 97.02 61.24 Q 73.04 62.00 72.70 61.00 Q 72.35 60.00 73.18 58.52 Q 74.00 57.04 85.02 43.52 Q 96.04 30.00 97.28 27.50 Q 98.52 25.00 96.76 23.82 Q 95.00 22.65 78.00 22.65 Q 61.00 22.65 58.00 24.48 Z" />
    </svg>
  )
}
