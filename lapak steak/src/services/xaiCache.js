// ponytail: per-tab sessionStorage cache with in-memory fallback; upgrade to BroadcastChannel or GET cache endpoint if multi-tab sync is needed.
const PREFIX = 'lapak-steak:xai:'
export const DEFAULT_TTL_MS = 4 * 60 * 60 * 1000
export const REFRESH_COOLDOWN_MS = 60 * 1000

const memoryCache = new Map()
const cacheKey = (scope, key) => `${PREFIX}${scope}:${key || 'default'}`

function getStorage() {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

export function invalidateXaiCache(scope, key) {
  const fullKey = cacheKey(scope, key)
  memoryCache.delete(fullKey)
  try { getStorage()?.removeItem(fullKey) } catch { /* ignore storage errors */ }
}

export function readXaiCache(scope, key, ttlMs = DEFAULT_TTL_MS) {
  const fullKey = cacheKey(scope, key)
  let entry = memoryCache.get(fullKey) ?? null
  if (!entry) {
    try {
      const raw = getStorage()?.getItem(fullKey)
      if (raw) {
        entry = JSON.parse(raw)
        if (entry && typeof entry.savedAt === 'number') memoryCache.set(fullKey, entry)
      }
    } catch {
      invalidateXaiCache(scope, key)
      return null
    }
  }
  if (!entry || typeof entry.savedAt !== 'number') {
    if (entry) invalidateXaiCache(scope, key)
    return null
  }
  if (Date.now() - entry.savedAt > ttlMs) {
    invalidateXaiCache(scope, key)
    return null
  }
  return entry
}

export function getXaiCache(scope, key, ttlMs = DEFAULT_TTL_MS) {
  return readXaiCache(scope, key, ttlMs)?.value ?? null
}

export function writeXaiCache(scope, key, value) {
  const fullKey = cacheKey(scope, key)
  const entry = { value, savedAt: Date.now() }
  memoryCache.set(fullKey, entry)
  try { getStorage()?.setItem(fullKey, JSON.stringify(entry)) } catch { /* ignore storage errors */ }
  return entry
}

export function clearXaiCache() {
  memoryCache.clear()
  const storage = getStorage()
  if (!storage) return
  try {
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const k = storage.key(i)
      if (k?.startsWith(PREFIX)) storage.removeItem(k)
    }
  } catch { /* ignore storage errors */ }
}

export function getRefreshCooldownSeconds(scope, key, cooldownMs = REFRESH_COOLDOWN_MS) {
  const entry = readXaiCache(scope, key)
  if (!entry) return 0
  const elapsed = Date.now() - entry.savedAt
  return elapsed >= cooldownMs ? 0 : Math.ceil((cooldownMs - elapsed) / 1000)
}
