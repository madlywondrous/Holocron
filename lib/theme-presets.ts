export type ThemePresetId =
  | 'holocron'
  | 'cursor'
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
  popover: string
  border: string
  fg: string
  muted: string
  accent: string
}

export interface ThemePreset {
  id: ThemePresetId
  name: string
  description: string
  signature?: boolean
  light: ThemeSwatch
  dark: ThemeSwatch
}

export const DEFAULT_THEME_PRESET: ThemePresetId = 'holocron'
export const THEME_PRESET_STORAGE_KEY = 'holocron-theme-preset'

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'holocron',
    name: 'Holocron',
    description: 'Obsidian carbon & glacial steel',
    signature: true,
    light: {
      bg: '#f7f8fa',
      card: '#eef0f4',
      popover: '#ffffff',
      border: '#dce1e8',
      fg: '#141820',
      muted: '#5c6573',
      accent: '#25638f',
    },
    dark: {
      bg: '#0d0f12',
      card: '#14171c',
      popover: '#1a1e25',
      border: '#242933',
      fg: '#eceff4',
      muted: '#8e96a4',
      accent: '#79b8d8',
    },
  },
  {
    id: 'cursor',
    name: 'Cursor',
    description: 'Neutral matte ink & paper',
    light: {
      bg: '#fcfcfc',
      card: '#f4f4f5',
      popover: '#ffffff',
      border: '#e4e4e7',
      fg: '#141416',
      muted: '#66666e',
      accent: '#18181b',
    },
    dark: {
      bg: '#141414',
      card: '#1b1b1c',
      popover: '#222224',
      border: '#2c2c2f',
      fg: '#ebebed',
      muted: '#94949b',
      accent: '#e4e4e7',
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    description: 'Pure monochrome shell',
    light: {
      bg: '#fafafa',
      card: '#f2f2f2',
      popover: '#ffffff',
      border: '#e0e0e0',
      fg: '#0d0d0d',
      muted: '#626262',
      accent: '#0d0d0d',
    },
    dark: {
      bg: '#0b0b0b',
      card: '#151515',
      popover: '#1c1c1c',
      border: '#2c2c2c',
      fg: '#f0f0f0',
      muted: '#919191',
      accent: '#f5f5f5',
    },
  },
  {
    id: 'claude',
    name: 'Claude',
    description: 'Warm sand & terracotta',
    light: {
      bg: '#faf8f4',
      card: '#f1ede5',
      popover: '#fffdfa',
      border: '#e2dcd0',
      fg: '#26231e',
      muted: '#6b6458',
      accent: '#c45d3a',
    },
    dark: {
      bg: '#191714',
      card: '#221f1b',
      popover: '#2a2621',
      border: '#3a342d',
      fg: '#eee9e1',
      muted: '#a2988c',
      accent: '#df7b59',
    },
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    description: 'Abyssal slate & seafoam',
    light: {
      bg: '#f4f8f9',
      card: '#e7f0f2',
      popover: '#fbfeff',
      border: '#d0dfe3',
      fg: '#0f2024',
      muted: '#4d6a70',
      accent: '#0d8a7e',
    },
    dark: {
      bg: '#0a1215',
      card: '#111c21',
      popover: '#17252b',
      border: '#22353d',
      fg: '#e4f1f4',
      muted: '#85a3aa',
      accent: '#34d1be',
    },
  },
  {
    id: 'warp',
    name: 'Warp',
    description: 'Crisp carbon & azure',
    light: {
      bg: '#f6f8fb',
      card: '#ebeef5',
      popover: '#ffffff',
      border: '#d5dbe6',
      fg: '#121822',
      muted: '#586478',
      accent: '#0969da',
    },
    dark: {
      bg: '#0d1016',
      card: '#141923',
      popover: '#1a212e',
      border: '#252f40',
      fg: '#e7ecf5',
      muted: '#8a96ad',
      accent: '#5aa9ff',
    },
  },
  {
    id: 'linear',
    name: 'Linear',
    description: 'Precision charcoal & indigo',
    light: {
      bg: '#f7f7fa',
      card: '#ececf2',
      popover: '#ffffff',
      border: '#d8d8e2',
      fg: '#16161e',
      muted: '#5f5f70',
      accent: '#5b68d6',
    },
    dark: {
      bg: '#0d0d11',
      card: '#14141a',
      popover: '#1b1b23',
      border: '#272733',
      fg: '#e9e9f1',
      muted: '#8f8fa3',
      accent: '#7c88fa',
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    description: 'Soft anodized matte gray',
    light: {
      bg: '#f9f9fa',
      card: '#efefef',
      popover: '#ffffff',
      border: '#dcdcdc',
      fg: '#161616',
      muted: '#666666',
      accent: '#303030',
    },
    dark: {
      bg: '#101010',
      card: '#181818',
      popover: '#202020',
      border: '#2e2e2e',
      fg: '#ececec',
      muted: '#949494',
      accent: '#e0e0e0',
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    description: 'Warm archival parchment',
    light: {
      bg: '#f6f2e9',
      card: '#ece6d7',
      popover: '#fcfaf4',
      border: '#dad1be',
      fg: '#2a241d',
      muted: '#6b6052',
      accent: '#825d36',
    },
    dark: {
      bg: '#161310',
      card: '#1f1b16',
      popover: '#27221c',
      border: '#362f26',
      fg: '#ede6d9',
      muted: '#a29584',
      accent: '#cfa87a',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    description: 'Arctic frost & slate',
    light: {
      bg: '#f3f6f9',
      card: '#e6ecf3',
      popover: '#fafcfe',
      border: '#d2dce6',
      fg: '#2b3240',
      muted: '#5c687d',
      accent: '#4c719e',
    },
    dark: {
      bg: '#1e232c',
      card: '#262c37',
      popover: '#2e3542',
      border: '#3a4252',
      fg: '#e6eaf2',
      muted: '#98a3b6',
      accent: '#88c0d0',
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    description: 'Deep indigo & twilight blue',
    light: {
      bg: '#f1f4fa',
      card: '#e4e9f5',
      popover: '#fafbff',
      border: '#cfd6e8',
      fg: '#22273b',
      muted: '#58617d',
      accent: '#3b5bb0',
    },
    dark: {
      bg: '#141621',
      card: '#1c1f2e',
      popover: '#23273a',
      border: '#2f344e',
      fg: '#d9dffa',
      muted: '#8d96bd',
      accent: '#7aa2f7',
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    description: 'Velvet mocha & lavender',
    light: {
      bg: '#eff1f5',
      card: '#e4e7ee',
      popover: '#fafbfe',
      border: '#ccd0dc',
      fg: '#424660',
      muted: '#6c708a',
      accent: '#7c3aed',
    },
    dark: {
      bg: '#181825',
      card: '#212233',
      popover: '#292b40',
      border: '#383a54',
      fg: '#d5dcf6',
      muted: '#9aa2c4',
      accent: '#cba6f7',
    },
  },
  {
    id: 'emerald',
    name: 'Forest',
    description: 'Calm pine & moss',
    light: {
      bg: '#f3f7f4',
      card: '#e6eee8',
      popover: '#fbfdfb',
      border: '#cfdcd3',
      fg: '#15251c',
      muted: '#4d6658',
      accent: '#1b7a52',
    },
    dark: {
      bg: '#0c1311',
      card: '#131d1a',
      popover: '#192622',
      border: '#243630',
      fg: '#e0ebe6',
      muted: '#869e94',
      accent: '#38d399',
    },
  },
]

export function isValidThemePreset(value: unknown): value is ThemePresetId {
  return typeof value === 'string' && THEME_PRESETS.some((p) => p.id === value)
}

export function normalizeThemePreset(value: unknown): ThemePresetId {
  if (value === 'default') return 'cursor'
  return isValidThemePreset(value) ? value : DEFAULT_THEME_PRESET
}
