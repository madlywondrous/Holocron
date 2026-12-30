'use client'

import * as React from 'react'
import { ThemeProvider as NextThemesProvider } from 'next-themes'
import {
  DEFAULT_THEME_PRESET,
  normalizeThemePreset,
  THEME_PRESET_STORAGE_KEY,
  type ThemePresetId,
} from '@/lib/theme-presets'

interface ThemePresetContextValue {
  preset: ThemePresetId
  setPreset: (preset: ThemePresetId) => void
}

const ThemePresetContext = React.createContext<ThemePresetContextValue>({
  preset: DEFAULT_THEME_PRESET,
  setPreset: () => {},
})

export function useThemePreset() {
  return React.useContext(ThemePresetContext)
}

function applyPresetToDom(preset: ThemePresetId) {
  if (typeof document === 'undefined') return
  if (preset === DEFAULT_THEME_PRESET) {
    document.documentElement.removeAttribute('data-theme')
  } else {
    document.documentElement.setAttribute('data-theme', preset)
  }
}

export function ThemeProvider({ children, ...props }: React.ComponentProps<typeof NextThemesProvider>) {
  const [preset, setPresetState] = React.useState<ThemePresetId>(DEFAULT_THEME_PRESET)

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_PRESET_STORAGE_KEY)
      const resolved = normalizeThemePreset(saved)
      setPresetState(resolved)
      applyPresetToDom(resolved)
      if (saved === 'default') {
        window.localStorage.setItem(THEME_PRESET_STORAGE_KEY, resolved)
      }
    } catch {
      // Ignore storage errors
    }
  }, [])

  const setPreset = React.useCallback((next: ThemePresetId) => {
    setPresetState(next)
    applyPresetToDom(next)
    try {
      window.localStorage.setItem(THEME_PRESET_STORAGE_KEY, next)
    } catch {
      // Ignore storage errors
    }
  }, [])

  const value = React.useMemo(() => ({ preset, setPreset }), [preset, setPreset])

  return (
    <ThemePresetContext.Provider value={value}>
      <NextThemesProvider {...props}>{children}</NextThemesProvider>
    </ThemePresetContext.Provider>
  )
}
