export function readStorage(key, fallback, storage = localStorage) {
  let saved
  try { saved = storage.getItem('lapak-steak:' + key) } catch { return fallback }
  if (!saved) return fallback
  try { return JSON.parse(saved) } catch { return fallback }
}

export function writeStorage(key, value, storage = localStorage) {
  storage.setItem('lapak-steak:' + key, JSON.stringify(value))
  return value
}
