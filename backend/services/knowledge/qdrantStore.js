const SEARCH_TIMEOUT_MS = 3000

function qdrantSettings() {
  const url = String(process.env.QDRANT_URL || "").trim().replace(/\/$/, "")
  const collection = String(process.env.QDRANT_COLLECTION || "travel_knowledge").trim() || "travel_knowledge"
  const apiKey = String(process.env.QDRANT_API_KEY || "").trim()
  return { url, collection, apiKey }
}

export function publicQdrantSettings() {
  const settings = qdrantSettings()
  return { url: settings.url, collection: settings.collection, hasApiKey: Boolean(settings.apiKey) }
}

export function isQdrantConfigured() {
  return Boolean(qdrantSettings().url)
}

export function collectionCreateEnabled(raw = process.env.QDRANT_CREATE_COLLECTION) {
  return raw === "true"
}

function fail(message, code) {
  const err = new Error(message)
  err.code = code
  return err
}

function redact(value, apiKey) {
  const text = String(value ?? "")
  if (!apiKey) return text
  return text.split(apiKey).join("[redacted]")
}

function assertEndpoint(settings) {
  if (!settings.url) throw fail("Qdrant is not configured", "QDRANT_UNCONFIGURED")
  let parsed
  try {
    parsed = new URL(settings.url)
  } catch {
    throw fail("Qdrant URL is invalid", "QDRANT_CONFIG_INVALID")
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) {
    throw fail("Qdrant URL must be http or https without credentials", "QDRANT_CONFIG_INVALID")
  }
}

async function qdrantFetch(path, { method = "GET", body, timeoutMs = SEARCH_TIMEOUT_MS, fetchImpl = fetch } = {}) {
  const settings = qdrantSettings()
  assertEndpoint(settings)
  const headers = { "Content-Type": "application/json" }
  if (settings.apiKey) headers["api-key"] = settings.apiKey
  let response
  try {
    response = await fetchImpl(`${settings.url}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    const timeout = err?.name === "TimeoutError" || err?.name === "AbortError" || err?.code === "ABORT_ERR"
    const wrapped = fail(redact(err?.message || "Qdrant request failed", settings.apiKey), timeout ? "QDRANT_TIMEOUT" : "QDRANT_UNAVAILABLE")
    throw wrapped
  }
  const text = await response.text()
  let parsed = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { raw: text.slice(0, 200) }
    }
  }
  if (!response.ok) {
    const err = fail(`Qdrant request failed (${response.status})`, "QDRANT_HTTP")
    err.status = response.status
    throw err
  }
  return parsed
}

export async function ensureCollection(dimensions, deps = {}) {
  const { collection } = qdrantSettings()
  try {
    const existing = await qdrantFetch(`/collections/${encodeURIComponent(collection)}`, deps)
    const size = existing?.result?.config?.params?.vectors?.size
    if (size && Number(size) !== Number(dimensions)) {
      throw fail("Qdrant collection vector size does not match the embedding model", "QDRANT_DIMENSION_MISMATCH")
    }
    return { created: false }
  } catch (err) {
    if (err.code === "QDRANT_DIMENSION_MISMATCH") throw err
    if (err.status !== 404) throw err
  }
  if (!collectionCreateEnabled()) {
    throw fail("Qdrant collection does not exist. Set QDRANT_CREATE_COLLECTION=true to create it.", "QDRANT_COLLECTION_MISSING")
  }
  await qdrantFetch(`/collections/${encodeURIComponent(collection)}`, {
    ...deps,
    method: "PUT",
    body: { vectors: { size: dimensions, distance: "Cosine" } },
  })
  return { created: true }
}

export async function countPoints(filter, deps = {}) {
  const { collection } = qdrantSettings()
  const result = await qdrantFetch(`/collections/${encodeURIComponent(collection)}/points/count`, {
    ...deps,
    method: "POST",
    body: { filter, exact: true },
  })
  return Number(result?.result?.count || 0)
}

export async function deletePoints(filter, deps = {}) {
  const { collection } = qdrantSettings()
  await qdrantFetch(`/collections/${encodeURIComponent(collection)}/points/delete?wait=true`, {
    ...deps,
    method: "POST",
    body: { filter },
  })
}

export async function upsertPoints(points, deps = {}) {
  const { collection } = qdrantSettings()
  await qdrantFetch(`/collections/${encodeURIComponent(collection)}/points?wait=true`, {
    ...deps,
    method: "PUT",
    body: { points },
  })
}

export async function searchPoints({ vector, filter, limit = 4, scoreFloor, offset }, deps = {}) {
  const { collection } = qdrantSettings()
  const body = {
    vector,
    filter,
    limit,
    score_threshold: scoreFloor,
    with_payload: true,
  }
  if (Number.isInteger(offset) && offset > 0) body.offset = offset
  const result = await qdrantFetch(`/collections/${encodeURIComponent(collection)}/points/search`, {
    ...deps,
    method: "POST",
    body,
  })
  return Array.isArray(result?.result) ? result.result : []
}
