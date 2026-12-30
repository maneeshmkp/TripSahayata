/** Tiny in-process TTL cache for repeated reads during one page load. */

const store = new Map()

export function hotGet(key) {
  const hit = store.get(key)
  if (!hit) return undefined
  if (hit.exp <= Date.now()) {
    store.delete(key)
    return undefined
  }
  return hit.value
}

export function hotSet(key, value, ttlMs) {
  store.set(key, { value, exp: Date.now() + ttlMs })
  return value
}

export function hotDel(key) {
  store.delete(key)
  inflight.delete(key)
}

const inflight = new Map()

/** Share one database read across the requests that arrive together on a reload. */
export function hotGetOrLoad(key, ttlMs, loader) {
  const cached = hotGet(key)
  if (cached !== undefined) return Promise.resolve(cached)
  const pending = inflight.get(key)
  if (pending) return pending
  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      if (value != null && inflight.get(key) === promise) hotSet(key, value, ttlMs)
      return value
    })
    .finally(() => {
      if (inflight.get(key) === promise) inflight.delete(key)
    })
  inflight.set(key, promise)
  return promise
}
