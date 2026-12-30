/**
 * Checks a local guide file before anyone enables ingestion.
 * This module does not connect to MongoDB, Qdrant, or an embedding provider.
 */
import { assertHttpUrl, assertPublicGuide, assertSourceKey, chunkGuide, contentHash, normalizeGuideText } from "./guideText.js"

const PLACEHOLDER = "REPLACE_WITH_"

function issue(index, code, message) {
  return { index, code, message }
}

function placeholder(value) {
  return String(value || "").includes(PLACEHOLDER)
}

function checkText(source, index, errors) {
  const text = normalizeGuideText(source?.text)
  if (!text || placeholder(text)) {
    errors.push(issue(index, "CORPUS_TEXT_REQUIRED", "Approved guide text is required"))
    return ""
  }
  return text
}

export function validateCorpusDocument(parsed) {
  const errors = []
  const reports = []
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.sources)) {
    return { ok: false, errors: [issue(null, "CORPUS_SOURCES_REQUIRED", "sources must be an array")], reports }
  }
  const kinds = parsed.sources.map(sourceKind)
  const hasExternal = kinds.includes("external")
  const hasFirstParty = kinds.includes("first-party")
  if (kinds.includes("mixed") || (hasExternal && hasFirstParty)) {
    errors.push(issue(null, "CORPUS_IDENTITY_MIXED", "A corpus file cannot mix web URLs and first-party source keys"))
  } else if (hasFirstParty && (parsed.sources.length < 1 || parsed.sources.length > 5)) {
    errors.push(issue(null, "CORPUS_SIZE", "Provide 1 to 5 first-party sources"))
  } else if (!hasFirstParty && (parsed.sources.length < 3 || parsed.sources.length > 5)) {
    errors.push(issue(null, "CORPUS_SIZE", "Provide 3 to 5 guide sources"))
  }
  parsed.sources.forEach((source, index) => validateCorpusSource(source, index, errors, reports))
  return { ok: errors.length === 0, errors, reports }
}

function sourceKind(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return "invalid"
  const sourceUrl = String(source.sourceUrl || "").trim()
  const sourceKey = String(source.sourceKey || "").trim()
  if (sourceUrl && sourceKey) return "mixed"
  if (sourceKey) return "first-party"
  if (sourceUrl) return "external"
  return "missing"
}

function validateCorpusSource(source, index, errors, reports) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    errors.push(issue(index, "CORPUS_SOURCE_INVALID", "Each source must be an object"))
    return
  }
  if (Object.hasOwn(source, "publicationStatus")) {
    errors.push(issue(index, "CORPUS_PUBLICATION_FIELD", "The corpus file cannot grant publication"))
  }
  try {
    assertPublicGuide(source)
  } catch (err) {
    errors.push(issue(index, err.code || "KNOWLEDGE_INPUT_INVALID", "Guide source contains private fields"))
    return
  }

  const kind = sourceKind(source)
  let sourceUrl = ""
  let sourceKey = ""
  if (kind === "mixed") {
    errors.push(issue(index, "KNOWLEDGE_IDENTITY_MIXED", "A guide source cannot include both a URL and a source key"))
  } else if (kind === "missing") {
    errors.push(issue(index, "KNOWLEDGE_IDENTITY_MISSING", "A guide source needs a URL or a source key"))
  } else if (kind === "first-party") {
    try {
      sourceKey = assertSourceKey(source.sourceKey)
    } catch (err) {
      errors.push(issue(index, err.code || "KNOWLEDGE_SOURCE_KEY_INVALID", "Guide source key is invalid"))
    }
    if (placeholder(source.sourceKey)) {
      errors.push(issue(index, "CORPUS_PLACEHOLDER", "Replace the source key placeholder"))
    }
  } else {
    try {
      sourceUrl = assertHttpUrl(source.sourceUrl)
    } catch (err) {
      errors.push(issue(index, err.code || "KNOWLEDGE_URL_INVALID", "Guide source URL must be a canonical http(s) URL"))
    }
    if (placeholder(source.sourceUrl)) {
      errors.push(issue(index, "CORPUS_PLACEHOLDER", "Replace the source URL placeholder"))
    }
  }

  const title = String(source.title || "").trim()
  if (!title || placeholder(title) || title.length > 180) {
    errors.push(issue(index, "CORPUS_TITLE_INVALID", "Title is required and must be at most 180 characters"))
  }
  const destination = String(source.destination || "").trim()
  if (!destination || placeholder(destination) || destination.length > 80) {
    errors.push(issue(index, "CORPUS_DESTINATION_INVALID", "Destination is required and must be at most 80 characters"))
  }
  if (typeof source.language !== "string" || !source.language.trim() || placeholder(source.language)) {
    errors.push(issue(index, "CORPUS_LANGUAGE_REQUIRED", "Language is required"))
  }
  const language = String(source.language || "").trim().toLowerCase()
  if (language.length > 12) {
    errors.push(issue(index, "CORPUS_LANGUAGE_INVALID", "Language must be at most 12 characters"))
  }
  const licenseNote = String(source.licenseNote || "").trim()
  if (!licenseNote || placeholder(licenseNote) || licenseNote.length > 500) {
    errors.push(issue(index, "CORPUS_LICENSE_REQUIRED", "A permission note for this use is required"))
  }
  const verificationStatus = String(source.verificationStatus || "").trim()
  if (verificationStatus !== "verified") {
    errors.push(issue(index, "KNOWLEDGE_NOT_VERIFIED", "verificationStatus must be verified before ingestion"))
  }

  const text = checkText(source, index, errors)
  if ((!sourceUrl && !sourceKey) || !text || verificationStatus !== "verified") return
  const hash = contentHash(text)
  const chunks = chunkGuide(text)
  if (!chunks.length) {
    errors.push(issue(index, "KNOWLEDGE_EMPTY", "Guide text is empty"))
    return
  }
  reports.push({
    index,
    ...(sourceKey ? { sourceKey } : { sourceUrl }),
    title,
    destination,
    language,
    verificationStatus,
    contentHash: hash,
    chunkCount: chunks.length,
  })
}

export function compareGuidePoints(record, points) {
  const mismatches = []
  if (!record || typeof record !== "object") {
    return { ok: false, mismatches: [issue(null, "CORPUS_RECORD_REQUIRED", "MongoDB guide record is required")] }
  }
  const text = typeof record.sourceText === "string" ? record.sourceText : ""
  const hash = contentHash(text)
  if (!text || hash !== record.contentHash) {
    mismatches.push(issue(null, "CORPUS_HASH_MISMATCH", "Stored content hash does not match the source text"))
  }
  const allowed = new Set(chunkGuide(text))
  const rows = Array.isArray(points) ? points : []
  if (record.chunkCount != null && rows.length !== Number(record.chunkCount)) {
    mismatches.push(issue(null, "CORPUS_CHUNK_COUNT", "Point count does not match the MongoDB chunk count"))
  }
  rows.forEach((point, index) => {
    const payload = point?.payload || {}
    if (record.sourceKey) {
      if (payload.sourceKey !== record.sourceKey || payload.sourceUrl) {
        mismatches.push(issue(index, "CORPUS_URL_MISMATCH", "Point source key does not match the MongoDB record"))
      }
    } else if (payload.sourceUrl !== record.sourceUrl) {
      mismatches.push(issue(index, "CORPUS_URL_MISMATCH", "Point source URL does not match the MongoDB record"))
    }
    if (payload.contentHash !== record.contentHash) {
      mismatches.push(issue(index, "CORPUS_HASH_MISMATCH", "Point content hash does not match the MongoDB record"))
    }
    if (!allowed.has(payload.text)) {
      mismatches.push(issue(index, "CORPUS_TEXT_MISMATCH", "Point text is not a chunk of the MongoDB source text"))
    }
  })
  return {
    ok: mismatches.length === 0,
    mismatches,
    retrievalReady: record.verificationStatus === "verified" && record.publicationStatus === "published",
  }
}
