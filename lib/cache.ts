import type { ParseResult } from './types'

interface Entry {
  value: ParseResult
  expires: number
}

const store = new Map<string, Entry>()
const MAX_ENTRIES = 200

function ttlMs(): number {
  const seconds = Number(process.env.CACHE_TTL ?? 60)
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000
}

export function getCached(key: string): ParseResult | null {
  const hit = store.get(key)
  if (!hit) return null
  if (hit.expires < Date.now()) {
    store.delete(key)
    return null
  }
  return hit.value
}

export function setCached(key: string, value: ParseResult): void {
  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value
    if (oldest) store.delete(oldest)
  }
  store.set(key, { value, expires: Date.now() + ttlMs() })
}
