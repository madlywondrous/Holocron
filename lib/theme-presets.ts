export type ThemePresetId =
  | 'default'
  | 'graphite'
  | 'paper'
  | 'nord'
  | 'tokyo-night'
  | 'catppuccin'
  | 'emerald'

export interface ThemeSwatch {
  bg: string
  card: string
  border: string
  fg: string
  accent: string
}

export interface ThemePreset {
  id: ThemePresetId
  name: string
  description: string
  light: ThemeSwatch
  dark: ThemeSwatch
}

export const THEME_PRESET_STORAGE_KEY = 'holocron-theme-preset'

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'default',
    name: 'Zinc',
    description: 'Clean monochrome',
    light: { bg: '#ffffff', card: '#f8f8fa', border: '#e4e4e7', fg: '#18181b', accent: '#18181b' },
    dark: { bg: '#0f0f11', card: '#161618', border: '#27272a', fg: '#e4e4e7', accent: '#f4f4f5' },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'Pure neutral ink',
    light: { bg: '#fafafa', card: '#f2f2f2', border: '#dedede', fg: '#141414', accent: '#262626' },
    dark: { bg: '#0b0b0b', card: '#141414', border: '#262626', fg: '#ededed', accent: '#fafafa' },
  },
  {
    id: 'paper',
    name: 'Paper',
    description: 'Warm archival tone',
    light: { bg: '#f7f3eb', card: '#efe9dc', border: '#ddd4c3', fg: '#2b2620', accent: '#7c5d3b' },
    dark: { bg: '#181512', card: '#211d18', border: '#352e27', fg: '#ebe4d8', accent: '#c9a67c' },
  },
  {
    id: 'nord',
    name: 'Nord',
    description: 'Arctic slate',
    light: { bg: '#f4f6f9', card: '#e8edf3', border: '#d4dce6', fg: '#2e3440', accent: '#5e81ac' },
    dark: { bg: '#222730', card: '#2b313d', border: '#3b4252', fg: '#e5e9f0', accent: '#88c0d0' },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    description: 'Cool indigo slate',
    light: { bg: '#f2f4fa', card: '#e6eaf4', border: '#d3d8e6', fg: '#24283b', accent: '#3d59a1' },
    dark: { bg: '#161722', card: '#1e2030', border: '#2f334d', fg: '#d6dcfa', accent: '#7aa2f7' },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    description: 'Soft pastel contrast',
    light: { bg: '#eff1f5', card: '#e6e9ef', border: '#ccd0da', fg: '#4c4f69', accent: '#8839ef' },
    dark: { bg: '#1a1b26', card: '#232436', border: '#36384f', fg: '#cdd6f4', accent: '#cba6f7' },
  },
  {
    id: 'emerald',
    name: 'Forest',
    description: 'Calm pine & sage',
    light: { bg: '#f4f7f5', card: '#e8efe9', border: '#d2dfd5', fg: '#17261e', accent: '#1f7a53' },
    dark: { bg: '#0d1412', card: '#141f1c', border: '#24352f', fg: '#dde8e3', accent: '#34d399' },
  },
]

export function isValidThemePreset(value: unknown): value is ThemePresetId {
  return typeof value === 'string' && THEME_PRESETS.some((p) => p.id === value)
}
