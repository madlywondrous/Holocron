import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { idbStorage } from '@/lib/idb-storage'

export type ShortcutActionId =
  | 'search'
  | 'sessions'
  | 'newTab'
  | 'toggleSidebar'
  | 'settings'
  | 'copyLastReply'
  | 'stopStreaming'

export interface ShortcutBinding {
  key: string
  mod?: boolean
  shift?: boolean
  alt?: boolean
}

export interface ShortcutDefinition {
  id: ShortcutActionId
  label: string
  description: string
  defaultBinding: ShortcutBinding
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  {
    id: 'search',
    label: 'Search chats',
    description: 'Open full-text search spotlight',
    defaultBinding: { key: 'k', mod: true },
  },
  {
    id: 'sessions',
    label: 'Sessions',
    description: 'Open the sessions switcher',
    defaultBinding: { key: '/', mod: true },
  },
  {
    id: 'newTab',
    label: 'New tab',
    description: 'Open a new chat tab in the current session',
    defaultBinding: { key: 'n', mod: true },
  },
  {
    id: 'toggleSidebar',
    label: 'Toggle sidebar',
    description: 'Show or hide the left sidebar',
    defaultBinding: { key: 'b', mod: true },
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Open or close Settings',
    defaultBinding: { key: ',', mod: true },
  },
  {
    id: 'copyLastReply',
    label: 'Copy last reply',
    description: 'Copy the latest assistant response',
    defaultBinding: { key: 'c', mod: true, shift: true },
  },
  {
    id: 'stopStreaming',
    label: 'Stop streaming',
    description: 'Stop active response generation',
    defaultBinding: { key: 'escape' },
  },
]

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, ShortcutBinding> =
  SHORTCUT_DEFINITIONS.reduce(
    (acc, def) => {
      acc[def.id] = { ...def.defaultBinding }
      return acc
    },
    {} as Record<ShortcutActionId, ShortcutBinding>,
  )

export function formatShortcut(binding?: ShortcutBinding): string {
  if (!binding) return ''
  const parts: string[] = []
  if (binding.mod) parts.push('⌘')
  if (binding.alt) parts.push('⌥')
  if (binding.shift) parts.push('⇧')

  const k = binding.key.toLowerCase()
  const keyLabel =
    k === 'escape'
      ? 'Esc'
      : k === ' '
        ? 'Space'
        : k === 'enter'
          ? '↵'
          : k === 'arrowup'
            ? '↑'
            : k === 'arrowdown'
              ? '↓'
              : k === 'arrowleft'
                ? '←'
                : k === 'arrowright'
                  ? '→'
                  : k.length === 1
                    ? k.toUpperCase()
                    : k.charAt(0).toUpperCase() + k.slice(1)

  parts.push(keyLabel)
  return parts.join('')
}

export function shortcutSignature(binding: ShortcutBinding): string {
  return [
    binding.mod ? 'mod' : '',
    binding.alt ? 'alt' : '',
    binding.shift ? 'shift' : '',
    binding.key.toLowerCase(),
  ]
    .filter(Boolean)
    .join('+')
}

export function matchesShortcut(event: KeyboardEvent, binding?: ShortcutBinding): boolean {
  if (!binding) return false
  const isMod = event.metaKey || event.ctrlKey
  const wantsMod = Boolean(binding.mod)
  const wantsShift = Boolean(binding.shift)
  const wantsAlt = Boolean(binding.alt)
  if (isMod !== wantsMod) return false
  if (event.shiftKey !== wantsShift) return false
  if (event.altKey !== wantsAlt) return false
  return event.key.toLowerCase() === binding.key.toLowerCase()
}

export function eventToShortcutBinding(event: KeyboardEvent): ShortcutBinding | null {
  const rawKey = event.key
  if (['Meta', 'Control', 'Shift', 'Alt', 'CapsLock'].includes(rawKey)) {
    return null
  }
  const key = rawKey.toLowerCase()
  const isMod = event.metaKey || event.ctrlKey
  const hasModifier = isMod || event.altKey || event.shiftKey

  // Prevent accidentally binding a single bare letter/number that would hijack typing
  if (!hasModifier && key !== 'escape' && !key.startsWith('f')) {
    return null
  }

  return {
    key,
    ...(isMod ? { mod: true } : {}),
    ...(event.shiftKey ? { shift: true } : {}),
    ...(event.altKey ? { alt: true } : {}),
  }
}

interface ShortcutsStore {
  bindings: Record<ShortcutActionId, ShortcutBinding>
  setBinding: (id: ShortcutActionId, binding: ShortcutBinding) => void
  resetBinding: (id: ShortcutActionId) => void
  resetAll: () => void
}

export const useShortcutsStore = create<ShortcutsStore>()(
  persist(
    (set) => ({
      bindings: { ...DEFAULT_SHORTCUTS },

      setBinding: (id, binding) => {
        set((state) => ({
          bindings: {
            ...state.bindings,
            [id]: { ...binding },
          },
        }))
      },

      resetBinding: (id) => {
        set((state) => ({
          bindings: {
            ...state.bindings,
            [id]: { ...DEFAULT_SHORTCUTS[id] },
          },
        }))
      },

      resetAll: () => {
        set({ bindings: { ...DEFAULT_SHORTCUTS } })
      },
    }),
    {
      name: 'holocron-shortcuts-store',
      storage: createJSONStorage(() => idbStorage),
      merge: (persisted, current) => {
        const persistedBindings = (persisted as { bindings?: Partial<Record<ShortcutActionId, ShortcutBinding>> } | undefined)?.bindings
        return {
          ...current,
          bindings: {
            ...DEFAULT_SHORTCUTS,
            ...(persistedBindings || {}),
          },
        }
      },
    },
  ),
)
