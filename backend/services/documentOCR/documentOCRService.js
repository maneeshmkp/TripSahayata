import { logAi } from "../../logger/index.js"

const DATE_PATTERNS = [
  /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/g,
  /\b(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g,
  /\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{2,4})\b/gi,
]

const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
}

const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_OCR_TIMEOUT_MS) || 45000
/** Align with aiService — gemini-2.0-flash returns 404 for many API keys (deprecated / unavailable). */
export const DEFAULT_OCR_GEMINI_MODEL = "gemini-2.5-flash-lite"
const OCR_MODEL_FALLBACKS = ["gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-1.5-flash-8b"]

export function resolveOcrGeminiModel(env = process.env, override) {
  const raw = String(override || env.GEMINI_MODEL || DEFAULT_OCR_GEMINI_MODEL).trim()
  return raw.replace(/^models\//, "") || DEFAULT_OCR_GEMINI_MODEL
}

function ocrModelCandidates(env = process.env, override) {
  const primary = resolveOcrGeminiModel(env, override)
  return [primary, ...OCR_MODEL_FALLBACKS.filter((m) => m !== primary)]
}

const USER_RECOVERY = {
  missing_config:
    "Automatic document reading is not configured. Enter the details manually before saving.",
  auth:
    "Document reading is temporarily unavailable. Enter the details manually before saving.",
  permission:
    "Document reading is temporarily unavailable. Enter the details manually before saving.",
  quota:
    "Document reading is temporarily unavailable due to provider limits. Enter the details manually before saving.",
  rate_limit:
    "Document reading is temporarily busy. Wait a moment, then try again, or enter the details manually.",
  invalid_request:
    "This file could not be read automatically. Enter the details manually before saving.",
  invalid_model:
    "Document reading is temporarily unavailable. Enter the details manually before saving.",
  network:
    "Document reading could not reach the provider. Check your connection or enter the details manually.",
  timeout:
    "Document reading timed out. Try again with a clearer image, or enter the details manually.",
  empty_response:
    "No readable text was found in this file. Enter the details manually before saving.",
  unusable_response:
    "Automatic reading returned nothing usable. Enter the details manually before saving.",
  unexpected:
    "Document reading failed unexpectedly. Enter the details manually before saving.",
}

function isValidCalendarDate(year, monthIndex0, day) {
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex0) || !Number.isInteger(day)) return false
  if (monthIndex0 < 0 || monthIndex0 > 11 || day < 1 || day > 31) return false
  const d = new Date(Date.UTC(year, monthIndex0, day))
  return d.getUTCFullYear() === year && d.getUTCMonth() === monthIndex0 && d.getUTCDate() === day
}

function parseDateMatch(m, patternIdx) {
  try {
    let year
    let monthIndex0
    let day
    if (patternIdx === 2) {
      year = Number(m[3].length === 2 ? `20${m[3]}` : m[3])
      monthIndex0 = MONTHS[m[2].slice(0, 3).toLowerCase()]
      day = Number(m[1])
    } else if (patternIdx === 1) {
      year = Number(m[1])
      monthIndex0 = Number(m[2]) - 1
      day = Number(m[3])
    } else {
      year = Number(m[3].length === 2 ? `20${m[3]}` : m[3])
      monthIndex0 = Number(m[2]) - 1
      day = Number(m[1])
    }
    if (!isValidCalendarDate(year, monthIndex0, day)) return null
    return new Date(Date.UTC(year, monthIndex0, day))
  } catch {
    return null
  }
}

function extractDates(text) {
  const dates = []
  DATE_PATTERNS.forEach((pattern, idx) => {
    const re = new RegExp(pattern.source, pattern.flags)
    let m
    while ((m = re.exec(text)) !== null) {
      const d = parseDateMatch(m, idx)
      if (d) dates.push(d)
    }
  })
  return dates.sort((a, b) => a - b)
}

/**
 * Parse provider/ISO date strings strictly. Rejects Invalid Date and impossible calendar days
 * (e.g. 2024-02-31) instead of letting Date normalize them.
 */
export function parseStrictDate(value) {
  if (value == null || value === "") return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  const raw = String(value).trim()
  if (!raw || raw.toLowerCase() === "null") return null

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/)
  if (iso) {
    const year = Number(iso[1])
    const monthIndex0 = Number(iso[2]) - 1
    const day = Number(iso[3])
    if (!isValidCalendarDate(year, monthIndex0, day)) return null
    return new Date(Date.UTC(year, monthIndex0, day))
  }

  const fromPatterns = extractDates(raw)
  if (fromPatterns.length === 1) return fromPatterns[0]
  return null
}

function emptyFields() {
  return {
    travelerName: "",
    passportNumber: "",
    visaNumber: "",
    flightNumber: "",
    airline: "",
    origin: "",
    destination: "",
    departureAt: "",
    trainNumber: "",
    trainName: "",
    busOperator: "",
    boardingPoint: "",
    dropPoint: "",
    bookingReference: "",
    hotelName: "",
    city: "",
    checkIn: "",
    checkOut: "",
    issueDate: null,
    expiryDate: null,
  }
}

function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const m = text.match(pattern)
    if (m?.[1]) return String(m[1]).trim()
  }
  return ""
}

/** Collapse runs of whitespace (including newlines) for label/value matching across line breaks. */
function normalizeExtractText(text) {
  return String(text || "").replace(/\u0000/g, " ").replace(/[ \t\f\v]+/g, " ").replace(/\r\n?/g, "\n")
}

const BOOKING_REF_STOPWORDS = new Set([
  "provider",
  "status",
  "summary",
  "details",
  "journey",
  "passenger",
  "synthetic",
  "sample",
  "number",
  "reference",
  "confirmation",
  "booking",
  "ticket",
  "issued",
  "notbooked",
  "currency",
  "payment",
])

function isPlausibleTrainNumber(value) {
  const v = String(value || "").trim()
  if (!/^\d{3,6}$/.test(v) && !/^[A-Z0-9]{2,6}\d{2,6}$/i.test(v)) return false
  // Reject pure years and common fare-looking lengths without a train label context (caller supplies label).
  if (/^(19|20)\d{2}$/.test(v)) return false
  return true
}

function isPlausibleBookingReference(value) {
  const v = String(value || "").trim().toUpperCase()
  if (v.length < 5 || v.length > 20) return false
  if (!/^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$/.test(v) && !/^[A-Z0-9]{5,12}$/.test(v)) return false
  if (!/[A-Z]/.test(v) || !/[0-9]/.test(v)) {
    // Allow pure alpha PNRs of typical length (e.g. ABCDEF) but reject dictionary-like words.
    if (!/^[A-Z]{5,8}$/.test(v)) return false
  }
  if (BOOKING_REF_STOPWORDS.has(v.replace(/-/g, "").toLowerCase())) return false
  if (BOOKING_REF_STOPWORDS.has(v.toLowerCase())) return false
  // Reject bare numeric prices / phone-like strings.
  if (/^\d{5,}$/.test(v)) return false
  if (/^\d{1,3}([,.]\d{2})?$/.test(v)) return false
  return true
}

function isPlausiblePlaceName(value) {
  const v = String(value || "").trim()
  if (v.length < 2 || v.length > 80) return false
  if (/^(station|airport|arrival|departure|from|to|origin|destination)$/i.test(v)) return false
  return true
}

function extractBookingReference(text) {
  const patterns = [
    /\bPNR\s*(?:no\.?|number|#)?\s*[:.#\-]?\s*([A-Z0-9]{5,12})\b/i,
    /\bbooking\s*(?:reference|ref\.?|id|number|no\.?)\s*[:.#\-]?\s*([A-Z0-9][A-Z0-9-]{4,19})\b/i,
    /\b(?:confirmation|reservation)\s*(?:(?:no\.?|number|code|id|#)\s*)?[:.#\-]?\s*([A-Z0-9][A-Z0-9-]{4,19})\b/i,
    /\bsample\s+booking\s+reference\s*[:.#\-]?\s*([A-Z0-9][A-Z0-9-]{4,19})\b/i,
  ]
  for (const pattern of patterns) {
    const m = text.match(pattern)
    if (m?.[1] && isPlausibleBookingReference(m[1])) return m[1].toUpperCase()
  }
  // Label on one line, value on the next (common in PDF layouts).
  const multiline = text.match(
    /\b(?:PNR|booking\s*(?:reference|ref\.?|id|number)|confirmation\s*(?:no\.?|number|code|id)?)\s*[:.#\-]*\s*\n\s*([A-Z0-9][A-Z0-9-]{4,19})\b/i,
  )
  if (multiline?.[1] && isPlausibleBookingReference(multiline[1])) return multiline[1].toUpperCase()
  return ""
}

function extractTrainNumber(text) {
  const patterns = [
    // "TRAIN NUMBER / NAME 00000" or "Train Number: 12345"
    /\btrain\s*(?:no\.?|number|num|#)(?:\s*\/\s*name)?\s*[:.#\-/\s·•]*([0-9]{3,6})\b/i,
    /\btrain\s*(?:no\.?|number|#)\s*[:.#\-]?\s*([A-Z0-9]{2,6}\d{2,6})\b/i,
  ]
  for (const pattern of patterns) {
    const m = text.match(pattern)
    if (m?.[1] && isPlausibleTrainNumber(m[1])) return m[1]
  }
  return ""
}

function extractFlightNumber(text) {
  const labeled =
    text.match(/\bflight\s*(?:no\.?|number|#)?\s*[:.#\-]?\s*([A-Z]{2}\s?\d{2,4})\b/i) ||
    text.match(/\bflight\s*(?:no\.?|number|#)?\s*[:.#\-]?\s*([A-Z0-9]{3,8})\b/i)
  if (labeled?.[1]) {
    const cleaned = labeled[1].replace(/\s/g, "").toUpperCase()
    if (/^[A-Z]{2}\d{2,4}$/.test(cleaned)) return cleaned
  }
  // Unlabeled IATA-style only when clearly spaced like "AI 302" (not random two-letter words).
  const spaced = text.match(/\b([A-Z]{2})\s(\d{2,4})\b/)
  if (spaced) return `${spaced[1]}${spaced[2]}`
  return ""
}

function extractRoute(text) {
  // Prefer station/airport codes in parentheses: "FROM New Delhi (NDLS) TO Jammu Tawi (JAT)"
  // Rail codes are often 3–4 letters; flight IATA codes are 3.
  const codeFromTo = text.match(
    /\bFROM\b[^(]{0,60}\(([A-Z]{3,4})\)\s+\bTO\b[^(]{0,60}\(([A-Z]{3,4})\)/i,
  )
  if (codeFromTo) {
    return { origin: codeFromTo[1].toUpperCase(), destination: codeFromTo[2].toUpperCase() }
  }

  const fromTo = text.match(
    /\bFROM\s+([A-Za-z][A-Za-z\s.'-]{1,50}?)\s+\bTO\s+([A-Za-z][A-Za-z\s.'-]{1,50}?)(?=\s*(?:\(|\n|$))/i,
  )
  if (fromTo) {
    const origin = fromTo[1].replace(/\s*\([^)]*\)\s*$/, "").trim()
    const destination = fromTo[2].replace(/\s*\([^)]*\)\s*$/, "").trim()
    if (isPlausiblePlaceName(origin) && isPlausiblePlaceName(destination)) {
      return { origin: origin.slice(0, 80), destination: destination.slice(0, 80) }
    }
  }

  const labeled = text.match(
    /\b(?:from|origin)\s*[:\-]\s*([A-Z]{3,4}\b|[A-Za-z][A-Za-z\s-]{2,40}?)\s+(?:to|destination)\s*[:\-]?\s*([A-Z]{3,4}\b|[A-Za-z][A-Za-z\s-]{2,40})/i,
  )
  if (labeled) {
    const origin = labeled[1].trim()
    const destination = labeled[2].trim()
    if (isPlausiblePlaceName(origin) && isPlausiblePlaceName(destination)) {
      return { origin: origin.slice(0, 80), destination: destination.slice(0, 80) }
    }
  }

  const arrow = text.match(/\b([A-Z]{3,4})\s*[-–→>]\s*([A-Z]{3,4})\b/)
  if (arrow) return { origin: arrow[1], destination: arrow[2] }

  let origin = firstMatch(text, [
    /\b(?:from|origin)\s*[:\-]\s*([A-Z]{3,4}\b|[A-Za-z][A-Za-z\s-]{2,40})/i,
    /\bdeparture\s+airport\s*[:\-]?\s*([A-Z]{3,4}\b|[A-Za-z][A-Za-z\s-]{2,40})/i,
  ])
  let destination = firstMatch(text, [
    /\b(?:to|destination)\s*[:\-]\s*([A-Z]{3,4}\b|[A-Za-z][A-Za-z\s-]{2,40})/i,
    /\barrival\s+airport\s*[:\-]?\s*([A-Z]{3,4}\b|[A-Za-z][A-Za-z\s-]{2,40})/i,
  ])
  if (!isPlausiblePlaceName(origin)) origin = ""
  if (!isPlausiblePlaceName(destination)) destination = ""
  return { origin: origin.slice(0, 80), destination: destination.slice(0, 80) }
}

export function extractFieldsFromText(text, documentType) {
  const t = normalizeExtractText(text)
  const fields = emptyFields()
  const type = String(documentType || "other")

  const passportMatch = t.match(/\bpassport\s*(?:no\.?|number|#)?\s*[:.#\-]?\s*([A-Z0-9]{6,12})\b/i)
  if (passportMatch) fields.passportNumber = passportMatch[1].replace(/\s/g, "").toUpperCase()
  // Bare passport-like tokens only when the document is explicitly a passport.
  if (!fields.passportNumber && type === "passport") {
    const bare = t.match(/\b([A-Z]{1,2}\d{6,9})\b/)
    if (bare) fields.passportNumber = bare[1]
  }

  const visaMatch = t.match(/\bvisa\s*(?:no\.?|number|#)?\s*[:.#\-]?\s*([A-Z0-9]{6,15})\b/i)
  if (visaMatch) fields.visaNumber = visaMatch[1].toUpperCase()

  fields.flightNumber = extractFlightNumber(t)

  fields.airline = firstMatch(t, [
    /\bairline\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\s&.-]{1,40}?)(?=\n|$|passenger|flight|pnr|from)/i,
    /\boperated\s+by\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\s&.-]{1,40}?)(?=\n|$|passenger|flight|pnr)/i,
  ])

  const route = extractRoute(t)
  fields.origin = route.origin
  fields.destination = route.destination

  fields.departureAt = firstMatch(t, [
    /\b(?:departure|depart|dep\.?)\s*(?:date|time|at)?\s*[:\-]?\s*([0-9]{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}(?:\s+\d{1,2}:\d{2})?)/i,
    /\b(?:departure|depart|dep\.?)\s*(?:date|time|at)?\s*[:\-]?\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}(?:\s+\d{1,2}:\d{2})?)/i,
  ])

  fields.trainNumber = extractTrainNumber(t)
  fields.trainName = firstMatch(t, [
    /\btrain\s*name\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\s-]{2,60}?)(?=\n|$|train\s*no|class|coach)/i,
    /\btrain\s*(?:no\.?|number)(?:\s*\/\s*name)?\s*[:.#\-/\s·•]*[0-9]{3,6}\s*[·•\-]\s*([A-Za-z][A-Za-z0-9\s-]{2,60}?)(?=\n|$|\()/i,
  ])

  fields.busOperator = firstMatch(t, [
    /\bbus\s*(?:operator|company)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\s&.-]{1,60}?)(?=\n|$)/i,
  ])
  fields.boardingPoint = firstMatch(t, [
    /\b(?:boarding(?:\s*point)?|pickup)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\s,.-]{2,80}?)(?=\n|$)/i,
  ])
  fields.dropPoint = firstMatch(t, [
    /\b(?:drop(?:ping)?\s*(?:point|off))\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\s,.-]{2,80}?)(?=\n|$)/i,
  ])

  fields.bookingReference = extractBookingReference(t)

  const hotelMatch = t.match(/\b(?:hotel|property|resort)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\s&'.-]{2,60}?)(?=\n|$|check)/i)
  if (hotelMatch) fields.hotelName = hotelMatch[1].trim().slice(0, 120)

  fields.city = firstMatch(t, [/\bcity\s*[:\-]\s*([A-Za-z][A-Za-z\s-]{1,60}?)(?=\n|$)/i])
  fields.checkIn = firstMatch(t, [
    /\bcheck[-\s]?in\s*[:\-]?\s*([0-9]{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|[0-9]{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i,
  ])
  fields.checkOut = firstMatch(t, [
    /\bcheck[-\s]?out\s*[:\-]?\s*([0-9]{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|[0-9]{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i,
  ])

  const nameMatch = t.match(
    /\b(?:passenger\s*name|guest\s*name|traveller\s*name|traveler\s*name|passenger|guest|traveller|traveler)\s*[:\-]?\s*([A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,3})(?=\s*(?:\n|$|age|gender|train|flight|pnr|from|to|coach))/i,
  )
  if (nameMatch) fields.travelerName = nameMatch[1].replace(/\s+/g, " ").trim()

  const dates = extractDates(t)
  if (type === "hotel_voucher") {
    if (fields.checkIn && !fields.issueDate) {
      const d = extractDates(fields.checkIn)[0]
      if (d) fields.issueDate = d
    }
    if (fields.checkOut && !fields.expiryDate) {
      const d = extractDates(fields.checkOut)[0]
      if (d) fields.expiryDate = d
    }
  }

  if (dates.length >= 2) {
    if (!fields.issueDate) fields.issueDate = dates[0]
    if (!fields.expiryDate) fields.expiryDate = dates[dates.length - 1]
  } else if (dates.length === 1) {
    if (type === "passport" || type === "visa" || type === "travel_insurance") {
      if (!fields.expiryDate) fields.expiryDate = dates[0]
    } else if (!fields.issueDate) {
      fields.issueDate = dates[0]
    }
  }

  const expiryLabel = t.match(/expir(?:y|es|ation)\s*[:\-]?\s*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/i)
  if (expiryLabel) {
    const d = extractDates(expiryLabel[1])[0]
    if (d) fields.expiryDate = d
  }

  return fields
}

/** Expected field keys by document family — used only to label missing values, never to invent them. */
export function expectedFieldsForType(documentType) {
  switch (normalizeType(documentType)) {
    case "flight_ticket":
    case "boarding_pass":
      return ["airline", "travelerName", "origin", "destination", "departureAt", "flightNumber", "bookingReference"]
    case "train_ticket":
      return ["trainNumber", "origin", "destination", "departureAt", "travelerName", "bookingReference"]
    case "bus_ticket":
      return ["busOperator", "boardingPoint", "dropPoint", "departureAt", "travelerName", "bookingReference"]
    case "hotel_voucher":
      return ["hotelName", "city", "checkIn", "checkOut", "travelerName", "bookingReference"]
    case "visa":
      return ["travelerName", "visaNumber", "expiryDate"]
    case "passport":
    case "aadhaar":
    case "driving_license":
      return ["travelerName", "passportNumber", "expiryDate"]
    case "travel_insurance":
      return ["travelerName", "bookingReference", "expiryDate"]
    default:
      return ["travelerName", "bookingReference"]
  }
}

function normalizeType(value) {
  return String(value || "other").toLowerCase().trim().replace(/\s+/g, "_")
}

export function listMissingFields(documentType, fields = {}) {
  return expectedFieldsForType(documentType).filter((key) => {
    const value = fields[key]
    if (value == null) return true
    if (value instanceof Date) return Number.isNaN(value.getTime())
    return String(value).trim() === ""
  })
}

export function fieldHasValue(fields) {
  return Object.entries(fields || {}).some(([key, value]) => {
    if (key === "issueDate" || key === "expiryDate") {
      return value instanceof Date ? !Number.isNaN(value.getTime()) : Boolean(value)
    }
    return String(value || "").trim() !== ""
  })
}

/** True when OCR produced usable full text and/or structured fields. */
export function hasUsableOcrResult(result) {
  if (!result || typeof result !== "object") return false
  return fieldHasValue(result.ocrFields) || Boolean(String(result.ocrText || "").trim())
}

export function classifyGeminiHttpError(status, bodyText = "") {
  const snippet = String(bodyText || "").slice(0, 200).toLowerCase()
  if (status === 401) return "auth"
  if (status === 403) return "permission"
  if (status === 429) {
    if (snippet.includes("quota") || snippet.includes("resource_exhausted")) return "quota"
    return "rate_limit"
  }
  if (status === 400) {
    if (snippet.includes("model") || snippet.includes("not found") || snippet.includes("not supported")) {
      return "invalid_model"
    }
    return "invalid_request"
  }
  if (status === 404) return "invalid_model"
  if (status >= 500) return "unexpected"
  return "unexpected"
}

export function classifyGeminiNetworkError(err) {
  if (!err) return "unexpected"
  if (err.name === "AbortError" || err.code === "ABORT_ERR") return "timeout"
  const msg = String(err.message || "").toLowerCase()
  if (msg.includes("timeout") || msg.includes("timed out")) return "timeout"
  if (
    msg.includes("fetch failed") ||
    msg.includes("network") ||
    msg.includes("econnreset") ||
    msg.includes("enotfound") ||
    msg.includes("econnrefused")
  ) {
    return "network"
  }
  return "unexpected"
}

function recoveryHintFor(category) {
  return USER_RECOVERY[category] || USER_RECOVERY.unexpected
}

function logOcrFailure(category, details = {}) {
  try {
    logAi.warn("document_ocr_failed", {
      category,
      status: details.status || null,
      model: details.model ? String(details.model).slice(0, 80) : undefined,
      modelConfigured: Boolean(process.env.GEMINI_MODEL || process.env.GEMINI_API_KEY),
      mimeType: details.mimeType ? String(details.mimeType).slice(0, 80) : undefined,
      // Never log keys, URLs with secrets, OCR text, or PII.
    })
  } catch {
    /* logger optional in tests */
  }
}

function failedOcrResult(category, extras = {}) {
  logOcrFailure(category, extras)
  return {
    ocrText: "",
    ocrFields: emptyFields(),
    source: "none",
    extractionStatus: "failed",
    recoveryHint: recoveryHintFor(category),
    providerError: {
      category,
      status: extras.status || null,
    },
  }
}

function fieldsFromGeminiJson(parsed) {
  return {
    ...emptyFields(),
    travelerName: String(parsed.travelerName || "").trim(),
    passportNumber: String(parsed.passportNumber || "").trim(),
    visaNumber: String(parsed.visaNumber || "").trim(),
    flightNumber: String(parsed.flightNumber || "").trim(),
    airline: String(parsed.airline || "").trim(),
    origin: String(parsed.origin || "").trim(),
    destination: String(parsed.destination || "").trim(),
    departureAt: String(parsed.departureAt || "").trim(),
    trainNumber: String(parsed.trainNumber || "").trim(),
    trainName: String(parsed.trainName || "").trim(),
    busOperator: String(parsed.busOperator || "").trim(),
    boardingPoint: String(parsed.boardingPoint || "").trim(),
    dropPoint: String(parsed.dropPoint || "").trim(),
    bookingReference: String(parsed.bookingReference || "").trim(),
    hotelName: String(parsed.hotelName || "").trim(),
    city: String(parsed.city || "").trim(),
    checkIn: String(parsed.checkIn || "").trim(),
    checkOut: String(parsed.checkOut || "").trim(),
    issueDate: parseStrictDate(parsed.issueDate),
    expiryDate: parseStrictDate(parsed.expiryDate),
  }
}

function buildAbortSignal(timeoutMs) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(timeoutMs)
  }
  const controller = new AbortController()
  setTimeout(() => controller.abort(), timeoutMs).unref?.()
  return controller.signal
}

async function geminiVisionOcrOnce(buffer, mimeType, { fetchImpl, apiKey, model }) {
  const base64 = buffer.toString("base64")
  // Key is passed as query param by the Gemini REST API; never log this URL.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`

  const prompt = `Extract travel document text. Return JSON only with keys that are present in the document. Use empty string or null when not found. Never invent values.
{"fullText":"...","travelerName":"","passportNumber":"","visaNumber":"","flightNumber":"","airline":"","origin":"","destination":"","departureAt":"","trainNumber":"","trainName":"","busOperator":"","boardingPoint":"","dropPoint":"","bookingReference":"","hotelName":"","city":"","checkIn":"","checkOut":"","issueDate":"YYYY-MM-DD or null","expiryDate":"YYYY-MM-DD or null"}`

  let res
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64 } },
          ],
        }],
        generationConfig: { responseMimeType: "application/json" },
      }),
      signal: buildAbortSignal(GEMINI_TIMEOUT_MS),
    })
  } catch (err) {
    const category = classifyGeminiNetworkError(err)
    return failedOcrResult(category, { mimeType, model })
  }

  if (!res.ok) {
    let bodyText = ""
    try {
      bodyText = await res.text()
    } catch {
      bodyText = ""
    }
    const category = classifyGeminiHttpError(res.status, bodyText)
    return failedOcrResult(category, { status: res.status, mimeType, model })
  }

  let data
  try {
    data = await res.json()
  } catch {
    return failedOcrResult("unusable_response", { status: res.status, mimeType, model })
  }

  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text
  if (!text || !String(text).trim()) {
    if (!data?.candidates?.length) {
      return failedOcrResult("empty_response", { status: res.status, mimeType, model })
    }
    return failedOcrResult("unusable_response", { status: res.status, mimeType, model })
  }

  try {
    const parsed = JSON.parse(text)
    const ocrFields = fieldsFromGeminiJson(parsed)
    const fullText = String(parsed.fullText || "").trim()
    const usable = fieldHasValue(ocrFields) || Boolean(fullText)
    if (!usable) {
      return failedOcrResult("unusable_response", { status: res.status, mimeType, model })
    }
    return {
      ocrText: fullText.slice(0, 50000),
      ocrFields,
      source: "gemini",
      extractionStatus: "completed",
      recoveryHint: null,
      model,
    }
  } catch {
    const ocrFields = extractFieldsFromText(text)
    if (fieldHasValue(ocrFields)) {
      return {
        ocrText: String(text).slice(0, 50000),
        ocrFields,
        source: "gemini",
        extractionStatus: "completed",
        recoveryHint: null,
        model,
      }
    }
    return failedOcrResult("unusable_response", { status: res.status, mimeType, model })
  }
}

/**
 * Call Gemini vision OCR. Returns a normalized OCR result (success or failed).
 * Never throws for expected provider failures — callers get a failed result instead.
 * On model 404, tries the same fallbacks used by the working AI itinerary path.
 */
export async function geminiVisionOcr(buffer, mimeType, { fetchImpl = fetch, apiKey, model, env = process.env } = {}) {
  const key = apiKey ?? env.GEMINI_API_KEY
  if (!key) return failedOcrResult("missing_config", { mimeType })

  const models = ocrModelCandidates(env, model)
  let lastFailure = null

  for (const candidate of models) {
    const result = await geminiVisionOcrOnce(buffer, mimeType, {
      fetchImpl,
      apiKey: key,
      model: candidate,
    })
    if (result.extractionStatus === "completed") return result

    lastFailure = result
    const category = result.providerError?.category
    const status = result.providerError?.status
    const tryNext =
      (category === "invalid_model" || status === 404) && candidate !== models[models.length - 1]
    if (!tryNext) break
  }

  return lastFailure || failedOcrResult("unexpected", { mimeType })
}

const MAX_OCR_TEXT_CHARS = 50000
const MIN_LOCAL_PDF_TEXT_CHARS = 40

/** True when local PDF text is worth keeping without Gemini (travel fields optional). */
export function isMeaningfulLocalPdfText(text) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim()
  if (cleaned.length < MIN_LOCAL_PDF_TEXT_CHARS) return false
  return /[A-Za-z]{3,}/.test(cleaned)
}

async function defaultParsePdfBuffer(buffer) {
  const { CanvasFactory } = await import("pdf-parse/worker")
  const { PDFParse } = await import("pdf-parse")
  const parser = new PDFParse({ data: buffer, CanvasFactory })
  try {
    const result = await parser.getText()
    return String(result?.text || "")
  } finally {
    await parser.destroy?.().catch?.(() => {})
  }
}

/**
 * Extract selectable text from a PDF buffer using pdf-parse.
 * Never logs document text. Safe on malformed/encrypted/unsupported files.
 */
export async function extractPdfTextLocal(buffer, { parsePdf } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) {
    return { ok: false, text: "", reason: "invalid_buffer" }
  }
  const header = buffer.subarray(0, 8).toString("latin1")
  if (!header.startsWith("%PDF")) {
    return { ok: false, text: "", reason: "not_pdf" }
  }

  try {
    const parse = typeof parsePdf === "function" ? parsePdf : defaultParsePdfBuffer
    const raw = await parse(buffer)
    const text = String(raw || "")
      .replace(/\u0000/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .trim()
      .slice(0, MAX_OCR_TEXT_CHARS)
    return { ok: true, text, reason: text ? null : "empty_text" }
  } catch (err) {
    const msg = String(err?.message || err || "").toLowerCase()
    let reason = "parse_failed"
    if (msg.includes("password") || msg.includes("encrypt")) reason = "encrypted"
    try {
      logAi.warn("document_ocr_local_pdf_failed", {
        reason,
        // Never log PDF text, filenames with PII, or stack contents.
      })
    } catch {
      /* ignore */
    }
    return { ok: false, text: "", reason }
  }
}

function localPdfSuccess(text, documentType) {
  const ocrFields = extractFieldsFromText(text, documentType)
  return {
    ocrText: text,
    ocrFields,
    source: "pdf-text",
    extractionStatus: "completed",
    recoveryHint: null,
  }
}

function completedGeminiResult(gemini) {
  return {
    ocrText: gemini.ocrText || "",
    ocrFields: gemini.ocrFields || emptyFields(),
    source: gemini.source || "gemini",
    extractionStatus: "completed",
    recoveryHint: null,
  }
}

/**
 * Run OCR / text extraction.
 * PDFs: local selectable-text first; Gemini only when local text is unusable.
 * Images: Gemini when configured.
 * Booking verification is never set here; callers keep not_verified.
 */
export async function runDocumentOcr({
  buffer,
  mimeType,
  documentType,
  title,
  fetchImpl,
  parsePdf,
}) {
  if (mimeType === "application/pdf") {
    const local = await extractPdfTextLocal(buffer, { parsePdf })
    const localText = local.ok ? local.text : ""
    const localMeaningful = isMeaningfulLocalPdfText(localText)

    if (localMeaningful) {
      return localPdfSuccess(localText, documentType)
    }

    const gemini = await geminiVisionOcr(buffer, mimeType, { fetchImpl })
    if (gemini && hasUsableOcrResult(gemini) && gemini.extractionStatus === "completed") {
      return completedGeminiResult(gemini)
    }

    // Gemini quota/unavailable after a partial local extract: keep local text.
    if (localText.trim()) {
      return localPdfSuccess(localText, documentType)
    }

    if (gemini?.extractionStatus === "failed") {
      const category =
        local.reason === "encrypted"
          ? "invalid_request"
          : gemini.providerError?.category || "unexpected"
      return {
        ocrText: "",
        ocrFields: emptyFields(),
        source: "none",
        extractionStatus: "failed",
        recoveryHint:
          local.reason === "encrypted"
            ? "This PDF appears to be password-protected. Enter the details manually before saving."
            : gemini.recoveryHint || recoveryHintFor(category),
        providerError: gemini.providerError,
      }
    }

    if (local.reason === "encrypted") {
      return {
        ...failedOcrResult("invalid_request", { mimeType }),
        recoveryHint:
          "This PDF appears to be password-protected. Enter the details manually before saving.",
      }
    }

    return failedOcrResult("empty_response", { mimeType })
  }

  if (mimeType?.startsWith("image/")) {
    const gemini = await geminiVisionOcr(buffer, mimeType, { fetchImpl })

    if (gemini && hasUsableOcrResult(gemini) && gemini.extractionStatus === "completed") {
      return completedGeminiResult(gemini)
    }

    if (gemini?.extractionStatus === "failed") {
      return {
        ocrText: "",
        ocrFields: emptyFields(),
        source: "none",
        extractionStatus: "failed",
        recoveryHint: gemini.recoveryHint || recoveryHintFor(gemini.providerError?.category || "unexpected"),
        providerError: gemini.providerError,
      }
    }

    return failedOcrResult("unusable_response", { mimeType })
  }

  const fallbackText = String(title || "")
  const ocrFields = extractFieldsFromText(fallbackText, documentType)
  const found = fieldHasValue(ocrFields)
  return {
    ocrText: fallbackText,
    ocrFields,
    source: found ? "regex" : "none",
    extractionStatus: found ? "completed" : "skipped",
    recoveryHint: found
      ? null
      : "No structured fields were found. Review and enter details before saving.",
  }
}
