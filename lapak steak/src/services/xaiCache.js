const PREFIX = 'lapak-steak:xai:'
export const DEFAULT_TTL_MS = 4 * 60 * 60 * 1000
export const REFRESH_COOLDOWN_MS = 60 * 1000

const memoryCache = new Map()
const scopeRevisions = new Map()
let nextRevision = 0
let sessionRevision = 0
const cacheKey = (scope, key) => `${PREFIX}${scope}:${key || 'default'}`

function getStorage() {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

function removeEntry(fullKey) {
  memoryCache.delete(fullKey)
  try { getStorage()?.removeItem(fullKey) } catch { /* ignore storage errors */ }
}

function removeByPrefix(prefix) {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) memoryCache.delete(key)
  }
  const storage = getStorage()
  if (!storage) return
  try {
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const key = storage.key(i)
      if (key?.startsWith(prefix)) storage.removeItem(key)
    }
  } catch { /* ignore storage errors */ }
}

export function getXaiCacheRevision(scope) {
  return scopeRevisions.get(scope) ?? sessionRevision
}

export function invalidateXaiCache(...scopes) {
  for (const scope of scopes) {
    scopeRevisions.set(scope, ++nextRevision)
    removeByPrefix(`${PREFIX}${scope}:`)
  }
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
      removeEntry(fullKey)
      return null
    }
  }
  if (!entry || typeof entry.savedAt !== 'number') {
    if (entry) removeEntry(fullKey)
    return null
  }
  if (Date.now() - entry.savedAt > ttlMs) {
    removeEntry(fullKey)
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
  sessionRevision = ++nextRevision
  scopeRevisions.clear()
  removeByPrefix(PREFIX)
}

export function markRefreshCooldown(scope, key, seconds = REFRESH_COOLDOWN_MS / 1000) {
  const durationMs = Math.max(1000, Math.ceil(Number(seconds) || 0) * 1000)
  const until = Date.now() + durationMs
  writeXaiCache('cooldown', `${scope}:${key || 'default'}`, { until })
  return Math.ceil(durationMs / 1000)
}

export function getRefreshCooldownSeconds(scope, key) {
  const entry = readXaiCache('cooldown', `${scope}:${key || 'default'}`)
  const until = Number(entry?.value?.until) || 0
  const remaining = until - Date.now()
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0
}
