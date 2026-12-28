export type ThemePresetId =
  | 'default'
  | 'codex'
  | 'claude'
  | 'windsurf'
  | 'warp'
  | 'linear'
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
    name: 'Cursor',
    description: 'Neutral obsidian & paper',
    light: { bg: '#fcfcfc', card: '#f5f5f5', border: '#e5e5e5', fg: '#141414', accent: '#1a1a1a' },
    dark: { bg: '#141414', card: '#1b1b1b', border: '#2a2a2a', fg: '#e8e8e8', accent: '#ededed' },
  },
  {
    id: 'codex',
    name: 'Codex',
    description: 'Pure monochrome shell',
    light: { bg: '#ffffff', card: '#f4f4f4', border: '#e0e0e0', fg: '#0d0d0d', accent: '#0d0d0d' },
    dark: { bg: '#0d0d0d', card: '#171717', border: '#2f2f2f', fg: '#ececec', accent: '#ffffff' },
  },
  {
    id: 'claude',
    name: 'Claude',
    description: 'Warm sand & terracotta',
    light: { bg: '#faf9f5', card: '#f2f0e8', border: '#e3dfd3', fg: '#262420', accent: '#c96442' },
    dark: { bg: '#1a1816', card: '#23201d', border: '#38332e', fg: '#ece8e1', accent: '#d97757' },
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    description: 'Midnight slate & teal',
    light: { bg: '#f4f8f9', card: '#e8f1f2', border: '#d2e2e4', fg: '#0f1f22', accent: '#0d9488' },
    dark: { bg: '#0b1215', card: '#121d22', border: '#21333a', fg: '#e2f1f3', accent: '#2dd4bf' },
  },
  {
    id: 'warp',
    name: 'Warp',
    description: 'Crisp carbon & sky',
    light: { bg: '#f6f7fa', card: '#ebedf3', border: '#d6dae5', fg: '#141821', accent: '#0969da' },
    dark: { bg: '#0e1015', card: '#151921', border: '#252c3a', fg: '#e6eaf2', accent: '#52a8ff' },
  },
  {
    id: 'linear',
    name: 'Linear',
    description: 'Precision charcoal & indigo',
    light: { bg: '#f7f7f9', card: '#ededf2', border: '#dadbdf', fg: '#18181f', accent: '#5e6ad2' },
    dark: { bg: '#0e0e11', card: '#16161b', border: '#272730', fg: '#e8e8ee', accent: '#7a86f6' },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'Soft matte gray',
    light: { bg: '#fafafa', card: '#f2f2f2', border: '#dedede', fg: '#141414', accent: '#262626' },
    dark: { bg: '#111111', card: '#191919', border: '#2c2c2c', fg: '#ededed', accent: '#fafafa' },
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
