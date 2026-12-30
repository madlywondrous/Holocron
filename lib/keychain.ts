const KEYCHAIN_ACCOUNT = 'holocron-api-secrets-v1'

export interface StoredSecretBundle {
  endpoints: Record<string, string>
  legacy: Record<string, string>
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function encodeUtf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function decodeUtf8Base64(b64: string): string {
  const binary = atob(b64.trim())
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

export async function loadSecretBundleFromKeychain(): Promise<StoredSecretBundle | null> {
  if (!isTauriDesktop()) return null
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const raw = await invoke<string | null>('keychain_get', { account: KEYCHAIN_ACCOUNT })
    if (!raw) return null
    const json = decodeUtf8Base64(raw)
    const parsed = JSON.parse(json)
    if (!parsed || typeof parsed !== 'object') return null
    return {
      endpoints:
        parsed.endpoints && typeof parsed.endpoints === 'object' ? parsed.endpoints : {},
      legacy: parsed.legacy && typeof parsed.legacy === 'object' ? parsed.legacy : {},
    }
  } catch {
    return null
  }
}

export async function saveSecretBundleToKeychain(bundle: StoredSecretBundle): Promise<boolean> {
  if (!isTauriDesktop()) return false
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const encoded = encodeUtf8Base64(JSON.stringify(bundle))
    await invoke('keychain_set', { account: KEYCHAIN_ACCOUNT, secret: encoded })
    return true
  } catch {
    return false
  }
}

export async function deleteSecretBundleFromKeychain(): Promise<void> {
  if (!isTauriDesktop()) return
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('keychain_delete', { account: KEYCHAIN_ACCOUNT })
  } catch {
    // Ignore missing entry errors
  }
}
