export const DEFAULT_WORKBENCH_URL = 'http://127.0.0.1:8765/'
const STORAGE_KEY_WORKBENCH_URL = 'orca.custom.workbench.url'

export function normalizeWorkbenchUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `http://${trimmed}`
  try {
    const parsed = new URL(withScheme)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

export function readSavedWorkbenchUrl(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY_WORKBENCH_URL)
    if (saved) {
      const normalized = normalizeWorkbenchUrl(saved)
      if (normalized) {
        return normalized
      }
    }
  } catch {
    // Ignore storage access errors and fall back to default.
  }
  return DEFAULT_WORKBENCH_URL
}

export function saveWorkbenchUrl(url: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_WORKBENCH_URL, url)
  } catch {
    // Ignore storage write errors.
  }
}
