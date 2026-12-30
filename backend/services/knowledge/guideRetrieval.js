/**
 * Retrieval-only search over ingested guide chunks. This does not call a chat model.
 *
 * Filters, applied only when the caller supplies them:
 * - `destination` is an exact match on the indexed payload field `destination`
 *   (trimmed, the same way ingestion stores it). The MongoDB record must match too.
 * - `language` is an exact match on payload `language` after trim and lowercasing.
 *   The MongoDB record must match too.
 * Blank filters are omitted. Qdrant has no publication flag; MongoDB decides eligibility.
 *
 * Result: `{ status, code, results }`.
 * - `status: "ok"` means search completed. `results` may be empty.
 * - `status: "unavailable"` means embeddings, Qdrant, MongoDB, or the score floor could not be used.
 * - `status: "invalid"` means the question or options were rejected before search.
 * Each result is `{ text, sourceTitle, sourceUrl, destination, language, score, chunkId }`.
 * `text` is one chunk from the MongoDB source text for that content hash.
 * Citation fields come from that MongoDB record, not from Qdrant flags.
 *
 * Search reads at most SEARCH_PAGE_SIZE points per call and at most MAX_SEARCH_PAGES calls.
 * Returned results still use the caller limit, default 4 and maximum 8.
 */
import KnowledgeSource from "../../models/KnowledgeSource.js"
import { embedTexts, embeddingSetup } from "./embeddings.js"
import { assertHttpUrl, assertSourceKey, chunkGuide, contentHash, GUIDE_CHUNK_LIMIT, guidePointId, SOURCE_KEY_PATTERN } from "./guideText.js"
import { searchPoints } from "./qdrantStore.js"

export const DEFAULT_SCORE_FLOOR = 0.35
export const DEFAULT_RETRIEVAL_LIMIT = 4
export const MAX_RETRIEVAL_LIMIT = 8
export const MAX_QUESTION_LENGTH = 1000
export const SEARCH_PAGE_SIZE = MAX_RETRIEVAL_LIMIT
export const MAX_SEARCH_PAGES = 3

const SOURCE_FIELDS = "+sourceText sourceUrl sourceKey title destination language contentHash verificationStatus publicationStatus"
const PLACE_STOP = new Set(["and", "the", "of", "india"])

export function chooseGuideDestination(requested, destinations) {
  const tokens = (value) => String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !PLACE_STOP.has(token))
  const wanted = tokens(requested)
  let best = ""
  let bestScore = 0
  let tie = false
  for (const candidate of Array.isArray(destinations) ? destinations : []) {
    const place = String(candidate || "").trim()
    if (!place || place === String(requested || "").trim()) continue
    const indexed = tokens(place)
    const distinctive = indexed.filter((token) => token.length > 2)
    const shared = indexed.filter((token) => wanted.includes(token))
    const covers = distinctive.length > 0 && distinctive.every((token) => wanted.includes(token))
    if (!covers && shared.length < 2) continue
    if (shared.length > bestScore) {
      best = place
      bestScore = shared.length
      tie = false
    } else if (shared.length === bestScore) {
      tie = true
    }
  }
  return best && !tie ? best : ""
}

async function defaultListPublishedDestinations() {
  const records = await KnowledgeSource.find({
    verificationStatus: "verified",
    publicationStatus: "published",
  }).select("destination").lean()
  return [...new Set(records.map((doc) => String(doc?.destination || "").trim()).filter(Boolean))]
}

function publishedDestinationLister(deps) {
  if (Object.hasOwn(deps, "listPublishedDestinations")) return deps.listPublishedDestinations
  if (Object.keys(deps).length > 0) return null
  return defaultListPublishedDestinations
}

function outcome(status, code, results = []) {
  return { status, code, results }
}

function readScoreFloor(raw = process.env.KNOWLEDGE_SCORE_FLOOR) {
  if (raw == null || String(raw).trim() === "") return { ok: true, value: DEFAULT_SCORE_FLOOR }
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0 || value > 1) return { ok: false }
  return { ok: true, value }
}

function parseInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false }
  if (typeof input.question !== "string") return { ok: false }
  const question = input.question.trim()
  if (!question || question.length > MAX_QUESTION_LENGTH) return { ok: false }

  let destination = ""
  if (input.destination != null && input.destination !== "") {
    if (typeof input.destination !== "string") return { ok: false }
    destination = input.destination.trim()
    if (!destination || destination.length > 80) return { ok: false }
  }

  let language = ""
  if (input.language != null && input.language !== "") {
    if (typeof input.language !== "string") return { ok: false }
    language = input.language.trim().toLowerCase()
    if (!language || language.length > 12) return { ok: false }
  }

  const limit = input.limit == null ? DEFAULT_RETRIEVAL_LIMIT : Number(input.limit)
  if (!Number.isInteger(limit) || limit < 1) return { ok: false }
  return { ok: true, question, destination, language, limit: Math.min(limit, MAX_RETRIEVAL_LIMIT) }
}

function buildFilter(parsed) {
  const must = []
  if (parsed.destination) must.push({ key: "destination", match: { value: parsed.destination } })
  if (parsed.language) must.push({ key: "language", match: { value: parsed.language } })
  return must.length ? { must } : undefined
}

function isVector(vector) {
  const dimensions = embeddingSetup().dimensions
  return Array.isArray(vector) && vector.length === dimensions && vector.every((value) => typeof value === "number" && Number.isFinite(value))
}

function embedCode(err) {
  const known = new Set(["EMBEDDINGS_TIMEOUT", "EMBEDDINGS_FAILED", "EMBEDDINGS_UNCONFIGURED", "EMBEDDINGS_HTTP", "EMBEDDINGS_INVALID", "EMBEDDINGS_CONFIG_INVALID"])
  if (known.has(err?.code)) return err.code
  if (err?.name === "TimeoutError" || err?.name === "AbortError" || err?.code === "ABORT_ERR") return "EMBEDDINGS_TIMEOUT"
  return "EMBEDDINGS_FAILED"
}

function qdrantCode(err) {
  const known = new Set(["QDRANT_TIMEOUT", "QDRANT_UNAVAILABLE", "QDRANT_UNCONFIGURED", "QDRANT_HTTP", "QDRANT_DIMENSION_MISMATCH", "QDRANT_CONFIG_INVALID", "QDRANT_COLLECTION_MISSING"])
  if (known.has(err?.code)) return err.code
  if (err?.name === "TimeoutError" || err?.name === "AbortError" || err?.code === "ABORT_ERR") return "QDRANT_TIMEOUT"
  return "QDRANT_UNAVAILABLE"
}

function chunkIdFor(point, sourceUrl, hash, chunkIndex) {
  const raw = point?.id
  if (typeof raw === "string" && raw.trim()) return raw.trim()
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw)
  if (Number.isInteger(chunkIndex) && chunkIndex >= 0 && chunkIndex <= 10000) return guidePointId(sourceUrl, hash, chunkIndex)
  return ""
}

function readPoint(point, floor, parsed) {
  const score = point?.score
  if (typeof score !== "number" || !Number.isFinite(score) || score < floor) return null
  const payload = point?.payload
  if (!payload || typeof payload !== "object") return null
  const text = typeof payload.text === "string" ? payload.text.trim() : ""
  if (!text || text.length > GUIDE_CHUNK_LIMIT) return null
  const hash = typeof payload.contentHash === "string" ? payload.contentHash.trim() : ""
  if (!hash) return null
  const rawKey = typeof payload.sourceKey === "string" ? payload.sourceKey.trim() : ""
  const rawUrl = typeof payload.sourceUrl === "string" ? payload.sourceUrl.trim() : ""
  if (rawKey && !SOURCE_KEY_PATTERN.test(rawKey)) return null
  let sourceUrl = ""
  if (rawUrl) {
    try {
      sourceUrl = assertHttpUrl(rawUrl)
    } catch {
      return null
    }
  }
  if ((sourceUrl && rawKey) || (!sourceUrl && !rawKey)) return null
  const sourceKey = rawKey
  const destination = typeof payload.destination === "string" ? payload.destination.trim() : ""
  const language = typeof payload.language === "string" ? payload.language.trim().toLowerCase() : ""
  if (parsed.destination && destination !== parsed.destination) return null
  if (parsed.language && language !== parsed.language) return null
  const chunkIndex = Number.isInteger(payload.chunkIndex) ? payload.chunkIndex : null
  const identity = sourceKey || sourceUrl
  const chunkId = chunkIdFor(point, identity, hash, chunkIndex)
  if (!chunkId) return null
  return { text, sourceUrl, sourceKey, hash, chunkId, score }
}

function dedupe(candidates) {
  const sorted = [...candidates].sort((left, right) => right.score - left.score)
  const seen = new Set()
  const unique = []
  for (const candidate of sorted) {
    if (seen.has(candidate.chunkId)) continue
    seen.add(candidate.chunkId)
    unique.push(candidate)
  }
  return unique
}

function allowedChunks(doc) {
  const text = typeof doc?.sourceText === "string" ? doc.sourceText : ""
  if (!text || contentHash(text) !== doc.contentHash) return null
  return new Set(chunkGuide(text))
}

function cite(candidate, doc, parsed, chunks) {
  if (!doc || doc.verificationStatus !== "verified" || doc.publicationStatus !== "published") return null
  if (doc.contentHash !== candidate.hash) return null
  if (!chunks || !chunks.has(candidate.text)) return null
  const identity = recordIdentity(doc)
  if (!identity) return null
  const candidateIdentity = candidate.sourceKey || candidate.sourceUrl
  if (identity !== candidateIdentity) return null
  const sourceTitle = typeof doc.title === "string" ? doc.title.trim() : ""
  const destination = typeof doc.destination === "string" ? doc.destination.trim() : ""
  const language = typeof doc.language === "string" ? doc.language.trim().toLowerCase() : ""
  if (!sourceTitle || !destination || !language) return null
  if (parsed.destination && destination !== parsed.destination) return null
  if (parsed.language && language !== parsed.language) return null
  return {
    text: candidate.text,
    sourceTitle,
    ...(candidate.sourceKey ? { sourceKey: candidate.sourceKey } : { sourceUrl: candidate.sourceUrl }),
    destination,
    language,
    score: candidate.score,
    chunkId: candidate.chunkId,
  }
}

function recordIdentity(doc) {
  const sourceKey = typeof doc?.sourceKey === "string" ? doc.sourceKey.trim() : ""
  const sourceUrl = typeof doc?.sourceUrl === "string" ? doc.sourceUrl.trim() : ""
  if (sourceKey && sourceUrl) return ""
  if (sourceKey) {
    try {
      return assertSourceKey(sourceKey)
    } catch {
      return ""
    }
  }
  try {
    return assertHttpUrl(sourceUrl)
  } catch {
    return ""
  }
}

async function defaultFindSources(identities) {
  const urls = []
  const keys = []
  for (const identity of identities) {
    if (SOURCE_KEY_PATTERN.test(String(identity || "").trim())) keys.push(String(identity).trim())
    else if (String(identity || "").trim()) urls.push(String(identity).trim())
  }
  if (!urls.length && !keys.length) return []
  const query = urls.length && keys.length
    ? { $or: [{ sourceUrl: { $in: urls } }, { sourceKey: { $in: keys } }] }
    : urls.length
      ? { sourceUrl: { $in: urls } }
      : { sourceKey: { $in: keys } }
  return KnowledgeSource.find(query).select(SOURCE_FIELDS).lean()
}

export async function retrieveGuides(input, deps = {}) {
  const parsed = parseInput(input)
  if (!parsed.ok) return outcome("invalid", "KNOWLEDGE_QUERY_INVALID")

  const floor = readScoreFloor()
  if (!floor.ok) return outcome("unavailable", "KNOWLEDGE_CONFIG_INVALID")

  const embed = deps.embedTexts || embedTexts
  const search = deps.searchPoints || searchPoints
  const findSources = deps.findSources || defaultFindSources
  const listPublishedDestinations = publishedDestinationLister(deps)

  let vectors
  try {
    vectors = await embed([parsed.question])
  } catch (err) {
    return outcome("unavailable", embedCode(err))
  }
  if (!isVector(vectors?.[0])) return outcome("unavailable", "EMBEDDINGS_INVALID")

  const vector = vectors[0]

  async function collect(active) {
    const filter = buildFilter(active)
    const results = []
    const seen = new Set()
    const byUrl = new Map()
    const chunkSets = new Map()
    let offset = 0

    for (let page = 0; page < MAX_SEARCH_PAGES && results.length < active.limit; page += 1) {
      let points
      try {
        points = await search({
          vector,
          filter,
          limit: SEARCH_PAGE_SIZE,
          offset,
          scoreFloor: floor.value,
        })
      } catch (err) {
        return { error: qdrantCode(err) }
      }
      if (!Array.isArray(points)) return { error: "QDRANT_UNAVAILABLE" }
      const pagePoints = points.slice(0, SEARCH_PAGE_SIZE)
      if (!pagePoints.length) break

      const candidates = dedupe(pagePoints.map((point) => readPoint(point, floor.value, active)).filter(Boolean)).filter((candidate) => {
        if (seen.has(candidate.chunkId)) return false
        seen.add(candidate.chunkId)
        return true
      })

      if (candidates.length) {
        let records
        try {
          records = await findSources([...new Set(candidates.map((candidate) => candidate.sourceKey || candidate.sourceUrl))])
        } catch {
          return { error: "KNOWLEDGE_SOURCE_UNAVAILABLE" }
        }
        if (!Array.isArray(records)) return { error: "KNOWLEDGE_SOURCE_UNAVAILABLE" }
        for (const doc of records) {
          const identity = recordIdentity(doc)
          if (!identity || byUrl.has(identity)) continue
          byUrl.set(identity, doc)
          chunkSets.set(identity, allowedChunks(doc))
        }
        for (const candidate of candidates) {
          const identity = candidate.sourceKey || candidate.sourceUrl
          const cited = cite(candidate, byUrl.get(identity), active, chunkSets.get(identity))
          if (!cited) continue
          results.push(cited)
          if (results.length >= active.limit) break
        }
      }

      offset += pagePoints.length
      if (pagePoints.length < SEARCH_PAGE_SIZE) break
    }

    return { results }
  }

  const first = await collect(parsed)
  if (first.error) return outcome("unavailable", first.error)
  if (first.results.length || !parsed.destination || typeof listPublishedDestinations !== "function") {
    return outcome("ok", null, first.results)
  }

  let destinations = []
  try {
    destinations = await listPublishedDestinations()
  } catch {
    return outcome("ok", null, first.results)
  }
  const canonical = chooseGuideDestination(parsed.destination, destinations)
  if (!canonical) return outcome("ok", null, first.results)
  const second = await collect({ ...parsed, destination: canonical })
  if (second.error) return outcome("unavailable", second.error)
  return outcome("ok", null, second.results)
}
