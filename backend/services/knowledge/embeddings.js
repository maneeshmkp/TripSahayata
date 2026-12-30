const EMBED_TIMEOUT_MS = 8000

export const EMBEDDING_BATCH_LIMITS = Object.freeze({
  gemini: 100,
  openai: 2048,
})

const SUPPORTED_PROVIDERS = new Set(["gemini", "openai"])

export function embeddingSetup() {
  const provider = String(process.env.EMBEDDING_PROVIDER || "").trim().toLowerCase()
  const geminiKey = String(process.env.GEMINI_API_KEY || "").trim()
  const openaiKey = String(process.env.OPENAI_API_KEY || "").trim()
  const resolved = provider || (geminiKey ? "gemini" : openaiKey ? "openai" : "")
  const model =
    String(process.env.EMBEDDING_MODEL || "").trim() ||
    (resolved === "openai" ? "text-embedding-3-small" : "gemini-embedding-001")
  const rawDimensions = process.env.EMBEDDING_DIMENSIONS
  let dimensions = 768
  let configError = ""
  if (provider && !SUPPORTED_PROVIDERS.has(provider)) configError = "EMBEDDINGS_CONFIG_INVALID"
  if (rawDimensions != null && String(rawDimensions).trim() !== "") {
    const value = Number(rawDimensions)
    if (!Number.isInteger(value) || value < 1) configError = "EMBEDDINGS_CONFIG_INVALID"
    else dimensions = value
  }
  const key = resolved === "openai" ? openaiKey : resolved === "gemini" ? geminiKey : ""
  return {
    provider: resolved,
    model,
    dimensions: configError ? 0 : dimensions,
    configured: Boolean(!configError && resolved && key),
    configError,
  }
}

function fail(message, code) {
  const err = new Error(message)
  err.code = code
  return err
}

function redactSecrets(value) {
  let text = String(value ?? "")
  for (const name of ["GEMINI_API_KEY", "OPENAI_API_KEY", "QDRANT_API_KEY"]) {
    const secret = String(process.env[name] || "").trim()
    if (secret) text = text.split(secret).join("[redacted]")
  }
  return text
}

function tagEmbedError(err) {
  const timeout = err?.name === "TimeoutError" || err?.name === "AbortError" || err?.code === "ABORT_ERR"
  const wrapped = fail(redactSecrets(err?.message || "Embedding request failed"), err?.code || (timeout ? "EMBEDDINGS_TIMEOUT" : "EMBEDDINGS_FAILED"))
  return wrapped
}

function batchSizeFor(provider, override) {
  const limit = EMBEDDING_BATCH_LIMITS[provider] || EMBEDDING_BATCH_LIMITS.gemini
  const requested = Number(override || limit)
  if (!Number.isFinite(requested) || requested < 1) return limit
  return Math.min(limit, Math.floor(requested))
}

async function readJson(response) {
  const text = await response.text()
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    return {}
  }
}

async function embedOpenAi(batch, setup, fetchImpl, timeoutMs) {
  const response = await fetchImpl("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: setup.model, input: batch, dimensions: setup.dimensions }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const body = await readJson(response)
  if (!response.ok) throw fail("Embedding request failed", "EMBEDDINGS_HTTP")
  return (body.data || [])
    .map((row, index) => ({ index: Number.isInteger(row?.index) ? row.index : index, embedding: row?.embedding }))
    .sort((a, b) => a.index - b.index)
    .map((row) => row.embedding)
}

async function embedGemini(batch, setup, fetchImpl, timeoutMs) {
  const requests = batch.map((text) => ({
    model: `models/${setup.model}`,
    content: { parts: [{ text }] },
    outputDimensionality: setup.dimensions,
  }))
  const response = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(setup.model)}:batchEmbedContents?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requests }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  )
  const body = await readJson(response)
  if (!response.ok) throw fail("Embedding request failed", "EMBEDDINGS_HTTP")
  return (body.embeddings || []).map((row) => row.values)
}

export async function embedTexts(texts, deps = {}) {
  const setup = embeddingSetup()
  if (setup.configError) throw fail("Embedding configuration is invalid", setup.configError)
  if (!setup.configured) throw fail("Embeddings are not configured", "EMBEDDINGS_UNCONFIGURED")
  if (!SUPPORTED_PROVIDERS.has(setup.provider)) throw fail("Embedding configuration is invalid", "EMBEDDINGS_CONFIG_INVALID")
  const input = (texts || []).map((text) => String(text ?? ""))
  if (!input.length) return []
  const size = batchSizeFor(setup.provider, deps.batchSize)
  const fetchImpl = deps.fetchImpl || fetch
  const timeoutMs = deps.timeoutMs || EMBED_TIMEOUT_MS
  const embedBatch = setup.provider === "openai" ? embedOpenAi : embedGemini
  const vectors = []
  for (let offset = 0; offset < input.length; offset += size) {
    const batch = input.slice(offset, offset + size)
    let part
    try {
      part = await embedBatch(batch, setup, fetchImpl, timeoutMs)
    } catch (err) {
      throw tagEmbedError(err)
    }
    if (!Array.isArray(part) || part.length !== batch.length) {
      throw fail("Embedding response did not match the guide chunks", "EMBEDDINGS_INVALID")
    }
    vectors.push(...part)
  }
  return vectors
}
