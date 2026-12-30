import crypto from "crypto"

const PRIVATE_KEYS = new Set([
  "userid",
  "itineraryid",
  "tripid",
  "expenses",
  "memories",
  "ocrtext",
  "password",
  "refreshtoken",
  "accesstoken",
  "documentfile",
  "passport",
  "passportnumber",
  "passportno",
  "passportid",
  "identitydocument",
  "identitydoc",
  "identitynumber",
  "documentnumber",
  "nationalid",
  "nationalidentitynumber",
  "aadhaar",
  "aadhaarnumber",
  "aadhar",
  "aadharnumber",
  "ssn",
  "socialsecuritynumber",
  "pannumber",
  "dateofbirth",
  "dob",
  "driverslicense",
  "driverslicensenumber",
  "drivinglicence",
  "drivinglicencenumber",
])

function normalizeKey(key) {
  return String(key || "").toLowerCase().replace(/[^a-z0-9]/g, "")
}

function rejectPrivate() {
  const err = new Error("Private trip data cannot be added to the travel guide index")
  err.code = "KNOWLEDGE_PRIVATE_REJECTED"
  throw err
}

function walkPublicGuide(value, seen, depth) {
  if (!value || typeof value !== "object") return
  if (seen.has(value)) return
  if (depth > 20) {
    const err = new Error("Guide metadata is too deeply nested to validate")
    err.code = "KNOWLEDGE_INPUT_INVALID"
    throw err
  }
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) walkPublicGuide(item, seen, depth + 1)
    return
  }
  for (const key of Object.keys(value)) {
    if (PRIVATE_KEYS.has(normalizeKey(key))) rejectPrivate()
    walkPublicGuide(value[key], seen, depth + 1)
  }
}

export function contentHash(text) {
  return crypto.createHash("sha256").update(normalizeGuideText(text)).digest("hex")
}

export function normalizeGuideText(text) {
  return String(text || "")
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function assertHttpUrl(value) {
  let url
  try {
    url = new URL(String(value || "").trim())
  } catch {
    const err = new Error("Guide source URL is invalid")
    err.code = "KNOWLEDGE_URL_INVALID"
    throw err
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    const err = new Error("Guide source URL must be http or https")
    err.code = "KNOWLEDGE_URL_INVALID"
    throw err
  }
  if (url.username || url.password) {
    const err = new Error("Guide source URL must not include credentials")
    err.code = "KNOWLEDGE_URL_INVALID"
    throw err
  }
  url.hash = ""
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "")
  // Query order stays as supplied. Sorting would change repeated keys such as a=1&a=2.
  return url.toString()
}

export const SOURCE_KEY_PATTERN = /^tripsahayata:guide:[a-z0-9-]{8,80}$/

export function assertSourceKey(value) {
  const key = String(value || "").trim()
  if (!SOURCE_KEY_PATTERN.test(key)) {
    const err = new Error("Guide source key is invalid")
    err.code = "KNOWLEDGE_SOURCE_KEY_INVALID"
    throw err
  }
  return key
}

export function resolveGuideIdentity(input) {
  const sourceUrl = String(input?.sourceUrl || "").trim()
  const sourceKey = String(input?.sourceKey || "").trim()
  if (sourceUrl && sourceKey) {
    const err = new Error("A guide source cannot include both a URL and a source key")
    err.code = "KNOWLEDGE_IDENTITY_MIXED"
    throw err
  }
  if (!sourceUrl && !sourceKey) {
    const err = new Error("A guide source needs a URL or a source key")
    err.code = "KNOWLEDGE_IDENTITY_MISSING"
    throw err
  }
  if (sourceUrl) return { sourceUrl: assertHttpUrl(sourceUrl), sourceKey: "" }
  return { sourceUrl: "", sourceKey: assertSourceKey(sourceKey) }
}

export function publishIdentity(value) {
  const raw = String(value || "").trim()
  if (SOURCE_KEY_PATTERN.test(raw)) return { sourceKey: raw }
  return { sourceUrl: assertHttpUrl(raw) }
}

export function assertPublicGuide(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    const err = new Error("A public guide record is required")
    err.code = "KNOWLEDGE_INPUT_INVALID"
    throw err
  }
  walkPublicGuide(input, new WeakSet(), 0)
}

export const GUIDE_CHUNK_LIMIT = 1200

function cutChunk(value, size) {
  if (value.length <= size) return [value.trim(), ""]
  const window = value.slice(0, size)
  const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf(".\n"), window.lastIndexOf("? "), window.lastIndexOf("! "))
  const breakAt = sentence >= Math.floor(size * 0.6) ? sentence + 1 : size
  return [value.slice(0, breakAt).trim(), value.slice(breakAt).trim()]
}

export function chunkGuide(text, { size = 1000, overlap = 120 } = {}) {
  const clean = normalizeGuideText(text)
  if (!clean) return []
  const target = Math.min(GUIDE_CHUNK_LIMIT, Math.max(800, size))
  const parts = clean
    .split(/\n(?=#{1,3} )|\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
  const chunks = []
  let buffer = ""
  const push = (value) => {
    let rest = String(value || "").trim()
    while (rest.length > target) {
      const [head, tail] = cutChunk(rest, target)
      if (head) chunks.push(head.slice(0, GUIDE_CHUNK_LIMIT))
      const carry = head.slice(-overlap).trim()
      rest = `${carry} ${tail}`.trim()
      if (!tail) break
    }
    if (rest) chunks.push(rest.slice(0, GUIDE_CHUNK_LIMIT))
  }
  for (const part of parts) {
    const next = buffer ? `${buffer}\n\n${part}` : part
    if (next.length > target && buffer) {
      push(buffer)
      buffer = part
    } else {
      buffer = next
    }
  }
  push(buffer)
  return chunks.filter(Boolean)
}

export function guidePointId(sourceUrl, hash, index) {
  const hex = crypto.createHash("sha256").update(`${sourceUrl}\n${hash}\n${index}`).digest("hex")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
