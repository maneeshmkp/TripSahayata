import { embeddingSetup, embedTexts } from "./embeddings.js"
import {
  assertPublicGuide,
  chunkGuide,
  contentHash,
  guidePointId,
  normalizeGuideText,
  resolveGuideIdentity,
} from "./guideText.js"
import { countPoints, deletePoints, ensureCollection, upsertPoints } from "./qdrantStore.js"

function sourceFilter(guide, hash, { excludeHash = false } = {}) {
  const keyName = guide.sourceKey ? "sourceKey" : "sourceUrl"
  const keyValue = guide.sourceKey || guide.sourceUrl
  const must = [{ key: keyName, match: { value: keyValue } }]
  if (hash && !excludeHash) must.push({ key: "contentHash", match: { value: hash } })
  const filter = { must }
  if (excludeHash && hash) filter.must_not = [{ key: "contentHash", match: { value: hash } }]
  return filter
}

function fail(message, code) {
  const err = new Error(message)
  err.code = code
  return err
}

function isTimeout(err) {
  return err?.name === "TimeoutError" || err?.name === "AbortError" || err?.code === "ABORT_ERR"
}

export function validateGuideInput(input) {
  assertPublicGuide(input)
  const identity = resolveGuideIdentity(input)
  const title = String(input.title || "").trim()
  const destination = String(input.destination || "").trim()
  const language = String(input.language || "en").trim().toLowerCase()
  const licenseNote = String(input.licenseNote || "").trim()
  const text = normalizeGuideText(input.text)
  const verificationStatus = String(input.verificationStatus || "").trim()
  if (!title || !destination || !licenseNote) {
    throw fail("Guide title, destination, and license note are required", "KNOWLEDGE_INPUT_INVALID")
  }
  if (!text) throw fail("Guide text is empty", "KNOWLEDGE_EMPTY")
  if (verificationStatus !== "verified") {
    throw fail("Only verified guides can be indexed", "KNOWLEDGE_NOT_VERIFIED")
  }
  return { ...identity, title, destination, language, licenseNote, text, verificationStatus }
}

export async function ingestGuide(input, deps = {}) {
  const guide = validateGuideInput(input)
  if (process.env.KNOWLEDGE_INGEST_ENABLED !== "true") {
    throw fail("Guide ingest is disabled", "KNOWLEDGE_INGEST_DISABLED")
  }
  const hash = contentHash(guide.text)
  const chunks = chunkGuide(guide.text)
  if (!chunks.length) throw fail("Guide text is empty", "KNOWLEDGE_EMPTY")
  const store = deps.qdrant || { ensureCollection, countPoints, deletePoints, upsertPoints }
  let existingCount = 0
  let staleCount = 0
  try {
    existingCount = await store.countPoints(sourceFilter(guide, hash))
    staleCount = await store.countPoints(sourceFilter(guide, hash, { excludeHash: true }))
  } catch (err) {
    if (!err.code) err.code = isTimeout(err) ? "QDRANT_TIMEOUT" : "QDRANT_UNAVAILABLE"
    throw err
  }
  if (existingCount === chunks.length && staleCount === 0) {
    return { status: "unchanged", contentHash: hash, chunkCount: existingCount, deleted: false }
  }
  const extractedAt = input.extractedAt ? new Date(input.extractedAt).toISOString() : new Date().toISOString()
  const identityValue = guide.sourceKey || guide.sourceUrl
  const pointIds = chunks.map((_, index) => guidePointId(identityValue, hash, index))
  if (existingCount === chunks.length && staleCount > 0) {
    await removeStalePoints(store, guide, hash)
    await rememberUnpublished(deps, guide, hash, extractedAt, existingCount)
    return { status: "reconciled", contentHash: hash, chunkCount: existingCount, pointIds, deleted: true, publicationStatus: "unpublished" }
  }

  const embed = deps.embedTexts || embedTexts
  let vectors
  try {
    vectors = await embed(chunks)
  } catch (err) {
    if (!err.code) err.code = isTimeout(err) ? "EMBEDDINGS_TIMEOUT" : "EMBEDDINGS_FAILED"
    throw err
  }
  const dimensions = vectors[0]?.length || embeddingSetup().dimensions
  if (!vectors.length || vectors.length !== chunks.length || vectors.some((vector) => vector?.length !== dimensions)) {
    throw fail("Embedding response did not match the guide chunks", "EMBEDDINGS_INVALID")
  }

  let sourceId = identityValue
  if (deps.saveSource) {
    const saved = await deps.saveSource(sourceRecord(guide, hash, extractedAt, chunks.length, "unpublished"))
    if (saved?._id) sourceId = String(saved._id)
  }

  const points = chunks.map((chunk, index) => ({
    id: guidePointId(identityValue, hash, index),
    vector: vectors[index],
    payload: {
      text: chunk,
      ...(guide.sourceKey ? { sourceKey: guide.sourceKey } : { sourceUrl: guide.sourceUrl }),
      sourceId,
      title: guide.title,
      destination: guide.destination,
      language: guide.language,
      chunkIndex: index,
      contentHash: hash,
      extractedAt,
      verificationStatus: "verified",
    },
  }))

  try {
    await store.ensureCollection(dimensions)
    await store.upsertPoints(points)
  } catch (err) {
    if (!err.code) err.code = isTimeout(err) ? "QDRANT_TIMEOUT" : "QDRANT_UNAVAILABLE"
    throw err
  }

  await removeStalePoints(store, guide, hash)
  return { status: "ingested", contentHash: hash, chunkCount: points.length, pointIds, deleted: true, publicationStatus: "unpublished" }
}

function sourceRecord(guide, hash, extractedAt, chunkCount, publicationStatus) {
  return {
    ...(guide.sourceKey ? { sourceKey: guide.sourceKey } : { sourceUrl: guide.sourceUrl }),
    title: guide.title,
    destination: guide.destination,
    language: guide.language,
    licenseNote: guide.licenseNote,
    extractedAt: new Date(extractedAt),
    contentHash: hash,
    sourceText: guide.text,
    verificationStatus: "verified",
    publicationStatus,
    chunkCount,
  }
}

async function rememberUnpublished(deps, guide, hash, extractedAt, chunkCount) {
  if (!deps.saveSource) return null
  const saved = await deps.saveSource(sourceRecord(guide, hash, extractedAt, chunkCount, "unpublished"))
  return saved?._id ? String(saved._id) : null
}

async function removeStalePoints(store, guide, hash) {
  try {
    await store.deletePoints(sourceFilter(guide, hash, { excludeHash: true }))
  } catch (err) {
    if (!err.code) err.code = isTimeout(err) ? "QDRANT_TIMEOUT" : "QDRANT_UNAVAILABLE"
    throw err
  }
}
