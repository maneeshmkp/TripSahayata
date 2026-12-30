import { QUEUE_NAMES } from "../queues/definitions.js"
import { enqueue } from "../queues/factory.js"
import KnowledgeSource from "../models/KnowledgeSource.js"
import { ingestGuide, validateGuideInput } from "../services/knowledge/guideKnowledge.js"
import { assertHttpUrl, assertSourceKey, contentHash, resolveGuideIdentity, SOURCE_KEY_PATTERN } from "../services/knowledge/guideText.js"
import crypto from "crypto"

const JOB_FIELDS = [
  "sourceUrl",
  "sourceKey",
  "contentHash",
  "title",
  "destination",
  "language",
  "licenseNote",
  "verificationStatus",
  "extractedAt",
]

export const GUIDE_TEXT_SELECT = "+sourceText verificationStatus contentHash sourceUrl sourceKey"

function canonicalIdentity(value) {
  const raw = String(value || "").trim()
  if (SOURCE_KEY_PATTERN.test(raw)) return assertSourceKey(raw)
  return assertHttpUrl(raw)
}

export function knowledgeJobId(identity, hash) {
  const canonical = canonicalIdentity(identity)
  const digest = crypto.createHash("sha256").update(`${canonical}\n${String(hash || "")}`).digest("hex")
  return `knowledge-${digest.slice(0, 40)}`
}

export function redactKnowledgeJobData(data) {
  const source = data && typeof data === "object" ? data : {}
  const payload = {}
  for (const key of JOB_FIELDS) {
    if (source[key] != null && source[key] !== "") payload[key] = source[key]
  }
  return payload
}

function recordFilter(record) {
  const identity = resolveGuideIdentity(record)
  return identity.sourceKey ? { sourceKey: identity.sourceKey } : { sourceUrl: identity.sourceUrl }
}

async function persistGuideText(record) {
  return KnowledgeSource.findOneAndUpdate(recordFilter(record), record, {
    upsert: true,
    new: true,
    setDefaultsOnInsert: true,
  })
}

function fail(message, code) {
  const err = new Error(message)
  err.code = code
  return err
}

export function readAuthoritativeGuide(doc, identity, hash) {
  if (!doc) throw fail("Guide source is not available for retry", "KNOWLEDGE_RETRY_UNAVAILABLE")
  if (doc.verificationStatus !== "verified") throw fail("Guide source is not verified", "KNOWLEDGE_NOT_VERIFIED")
  let stored = ""
  try {
    const resolved = resolveGuideIdentity(doc)
    stored = resolved.sourceKey || resolved.sourceUrl
  } catch (err) {
    if (!err.code) err.code = "KNOWLEDGE_URL_INVALID"
    throw err
  }
  if (stored !== identity || doc.contentHash !== hash) {
    throw fail("Guide source changed after enqueue", "KNOWLEDGE_SOURCE_CHANGED")
  }
  const text = typeof doc.sourceText === "string" ? doc.sourceText : ""
  if (!text.trim() || contentHash(text) !== hash) {
    throw fail("Guide source changed after enqueue", "KNOWLEDGE_SOURCE_CHANGED")
  }
  return text
}

export async function loadGuideText(identity, hash, deps = {}) {
  const canonical = canonicalIdentity(identity)
  const find = deps.findSource || ((id) => {
    const query = SOURCE_KEY_PATTERN.test(id) ? { sourceKey: id } : { sourceUrl: id }
    return KnowledgeSource.findOne(query).select(GUIDE_TEXT_SELECT).lean()
  })
  const doc = await find(canonical)
  return readAuthoritativeGuide(doc, canonical, hash)
}

export async function enqueueKnowledgeIngest(guide, deps = {}) {
  const validated = validateGuideInput(guide)
  const hash = contentHash(validated.text)
  const payload = redactKnowledgeJobData({
    sourceUrl: validated.sourceUrl,
    sourceKey: validated.sourceKey,
    contentHash: hash,
    title: validated.title,
    destination: validated.destination,
    language: validated.language,
    licenseNote: validated.licenseNote,
    verificationStatus: validated.verificationStatus,
    extractedAt: guide.extractedAt || new Date().toISOString(),
  })
  const save = deps.saveSource === undefined ? persistGuideText : deps.saveSource
  if (save) {
    await save({
      ...payload,
      sourceText: validated.text,
      extractedAt: new Date(payload.extractedAt),
      publicationStatus: "unpublished",
      chunkCount: 0,
    })
  }
  const send = deps.enqueue || enqueue
  return send(QUEUE_NAMES.KNOWLEDGE_INGEST, payload, {
    jobId: knowledgeJobId(payload.sourceKey || payload.sourceUrl, hash),
    name: "knowledge-ingest",
  })
}

export async function processKnowledgeIngestJob(job, deps = {}) {
  const raw = job?.data && typeof job.data === "object" ? job.data : {}
  let payload = redactKnowledgeJobData(raw)
  try {
    const hasUrl = Boolean(payload.sourceUrl)
    const hasKey = Boolean(payload.sourceKey)
    if (hasUrl && hasKey) {
      const err = new Error("A guide source cannot include both a URL and a source key")
      err.code = "KNOWLEDGE_IDENTITY_MIXED"
      throw err
    }
    if (hasKey) payload = { ...payload, sourceKey: assertSourceKey(payload.sourceKey) }
    else if (hasUrl) payload = { ...payload, sourceUrl: assertHttpUrl(payload.sourceUrl) }
    else {
      const err = new Error("A guide source needs a URL or a source key")
      err.code = "KNOWLEDGE_IDENTITY_MISSING"
      throw err
    }
  } catch (err) {
    const safe = { ...payload }
    delete safe.sourceUrl
    delete safe.sourceKey
    if (typeof job?.updateData === "function") await job.updateData(safe)
    throw err
  }
  if (typeof job?.updateData === "function") await job.updateData(payload)
  const identity = payload.sourceKey || payload.sourceUrl
  const load = deps.loadSourceText || ((id, hash) => loadGuideText(id, hash, deps))
  const text = await load(identity, payload.contentHash)
  const save = deps.saveSource === undefined ? persistGuideText : deps.saveSource
  return ingestGuide(
    {
      ...(payload.sourceKey ? { sourceKey: payload.sourceKey } : { sourceUrl: payload.sourceUrl }),
      title: payload.title,
      destination: payload.destination,
      language: payload.language,
      licenseNote: payload.licenseNote,
      verificationStatus: "verified",
      extractedAt: payload.extractedAt,
      text,
    },
    {
      qdrant: deps.qdrant,
      embedTexts: deps.embedTexts,
      saveSource: save || undefined,
    },
  )
}
