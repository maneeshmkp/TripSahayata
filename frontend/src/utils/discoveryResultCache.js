export const DISCOVERY_RESULT_FRESH_MS = 3 * 60 * 1000

export function discoveryCacheKey({ query = "", kind = "", page = 1, language = "en" } = {}) {
  return [String(query).trim().toLowerCase(), kind, Number(page) || 1, language || "en"].join("|")
}

export function readDiscoveryCache(store, key, now = Date.now(), freshMs = DISCOVERY_RESULT_FRESH_MS) {
  const row = store?.get?.(key)
  if (!row) return null
  if (now - row.at > freshMs) {
    store.delete(key)
    return null
  }
  return row.data
}

export function writeDiscoveryCache(store, key, data, now = Date.now()) {
  store.set(key, { at: now, data })
  while (store.size > 24) {
    const oldest = [...store.entries()].sort((a, b) => a[1].at - b[1].at)[0]
    if (!oldest) break
    store.delete(oldest[0])
  }
  return data
}
