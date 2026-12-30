import { createHash, randomUUID } from "crypto"
import DocumentImportIntent from "../../models/DocumentImportIntent.js"
import TravelDocument from "../../models/TravelDocument.js"
import Itinerary from "../../models/Itinerary.js"
import {
  normalizeDocumentType,
  documentTypeLabel,
} from "../../constants/documentTypes.js"
import { enforceFileSecurity, auditFileUpload } from "../security/fileSecurity.js"
import { runDocumentOcr, listMissingFields } from "../documentOCR/documentOCRService.js"
import {
  storeDocumentFile,
  storeThumbnail,
  deleteDocumentFiles,
} from "../storage/index.js"
import { canAccessTripData } from "../../utils/itineraryAccess.js"
import { serializeDocument, repairNullTenantDocuments, resolveRequestTenantId } from "./documentService.js"

const IMPORT_TTL_MS = 60 * 60 * 1000

/**
 * Swappable defaults for isolated HTTP/integration tests.
 * Controllers call the service without a deps bag; tests may replace these
 * entries (OCR, storage, models) without weakening protect/RBAC.
 * Production leaves the defaults pointing at real Gemini/storage/Mongo.
 */
export const documentImportDependencies = {
  runDocumentOcr,
  storeDocumentFile,
  storeThumbnail,
  deleteDocumentFiles,
  DocumentImportIntent,
  TravelDocument,
  findDuplicateCandidates,
  repairNullTenantDocuments,
  /** When set, bypasses `new TravelDocument` + save for in-memory test stores. */
  saveTravelDocument: null,
  skipAudit: false,
}

function resolveImportDeps(deps = {}) {
  const defaults = documentImportDependencies
  return {
    runDocumentOcr: deps.runDocumentOcr || defaults.runDocumentOcr,
    storeDocumentFile: deps.storeDocumentFile || defaults.storeDocumentFile,
    storeThumbnail: deps.storeThumbnail || defaults.storeThumbnail,
    deleteDocumentFiles: deps.deleteDocumentFiles || defaults.deleteDocumentFiles,
    DocumentImportIntent: deps.DocumentImportIntent || defaults.DocumentImportIntent,
    TravelDocument: deps.TravelDocument || defaults.TravelDocument,
    findDuplicateCandidates: deps.findDuplicateCandidates || defaults.findDuplicateCandidates,
    repairNullTenantDocuments: deps.repairNullTenantDocuments || defaults.repairNullTenantDocuments,
    saveTravelDocument: deps.saveTravelDocument || defaults.saveTravelDocument || null,
    skipAudit: deps.skipAudit ?? defaults.skipAudit,
  }
}

function throwStatus(message, statusCode = 400, extras = {}) {
  const err = new Error(message)
  err.statusCode = statusCode
  Object.assign(err, extras)
  throw err
}

async function assertTripAccess(userId, tripId) {
  if (!tripId) return null
  const trip = await Itinerary.findById(tripId).select("ownerId title destination country collaborators")
  if (!trip) throwStatus("Trip not found", 404)
  if (!canAccessTripData(trip, userId)) throwStatus("Not authorized for this trip", 403)
  return trip
}

export function hashDocumentBuffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex")
}

function normalizeReference(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
}

function parseTags(raw) {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
  return String(raw)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20)
}

function emptyOcrFields() {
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

/** Coerce mongoose subdocuments / Maps to plain objects before merging. */
function asPlainOcrFields(fields) {
  if (!fields) return {}
  if (typeof fields.toObject === "function") return fields.toObject()
  if (typeof fields.toJSON === "function") return fields.toJSON()
  return { ...fields }
}

function mergeOcrFields(base = {}, patch = {}) {
  const out = { ...emptyOcrFields(), ...asPlainOcrFields(base) }
  for (const [key, value] of Object.entries(asPlainOcrFields(patch))) {
    if (value === undefined) continue
    if (key === "issueDate" || key === "expiryDate") {
      out[key] = value ? new Date(value) : null
      continue
    }
    out[key] = value == null ? "" : String(value).trim().slice(0, 200)
  }
  return out
}

function sanitizePreviewFields(fields = {}) {
  const safe = mergeOcrFields({}, asPlainOcrFields(fields))
  // Never invent values: blank strings stay blank for the client to label "Not found".
  return {
    ...safe,
    issueDate: safe.issueDate || null,
    expiryDate: safe.expiryDate || null,
  }
}

function serializeDuplicate(doc) {
  return {
    id: String(doc._id),
    title: doc.title,
    documentType: doc.documentType,
    documentTypeLabel: documentTypeLabel(doc.documentType),
    tripId: doc.tripId ? String(doc.tripId) : null,
    createdAt: doc.createdAt,
    bookingReference: doc.ocrFields?.bookingReference || "",
    matchReason: doc._matchReason || "similar",
  }
}

/**
 * Practical duplicate detection: exact hash, booking reference (+ type), or similar route fields.
 * Booking references are not treated as globally unique.
 */
export async function findDuplicateCandidates(userId, { fileHash, documentType, ocrFields = {} } = {}) {
  const candidates = []
  const seen = new Set()

  const push = (doc, reason) => {
    const id = String(doc._id)
    if (seen.has(id)) return
    seen.add(id)
    candidates.push(serializeDuplicate({ ...doc.toObject?.() ? doc.toObject() : doc, _matchReason: reason }))
  }

  if (fileHash) {
    const exact = await TravelDocument.find({
      userId,
      fileHash,
      isDeleted: { $ne: true },
    }).limit(5)
    for (const doc of exact) push(doc, "exact_file_hash")
  }

  const ref = normalizeReference(ocrFields.bookingReference)
  if (ref.length >= 5) {
    const byRef = await TravelDocument.find({
      userId,
      isDeleted: { $ne: true },
      documentType: documentType || { $exists: true },
      "ocrFields.bookingReference": { $regex: `^${ref}$`, $options: "i" },
    }).limit(5)
    for (const doc of byRef) {
      // Same type + same reference is a strong signal; different type still worth surfacing.
      const reason =
        doc.documentType === documentType ? "booking_reference" : "booking_reference_other_type"
      push(doc, reason)
    }
  }

  const traveler = String(ocrFields.travelerName || "").trim().toLowerCase()
  const origin = String(ocrFields.origin || ocrFields.boardingPoint || "").trim().toLowerCase()
  const destination = String(ocrFields.destination || ocrFields.dropPoint || "").trim().toLowerCase()
  const travelDate =
    ocrFields.departureAt ||
    ocrFields.checkIn ||
    (ocrFields.issueDate ? new Date(ocrFields.issueDate).toISOString().slice(0, 10) : "")

  if (documentType && traveler && (origin || destination) && travelDate) {
    const similar = await TravelDocument.find({
      userId,
      isDeleted: { $ne: true },
      documentType,
      "ocrFields.travelerName": { $regex: traveler.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" },
    })
      .limit(20)
      .lean()

    for (const doc of similar) {
      const fields = doc.ocrFields || {}
      const o = String(fields.origin || fields.boardingPoint || "").trim().toLowerCase()
      const d = String(fields.destination || fields.dropPoint || "").trim().toLowerCase()
      const dateHint =
        fields.departureAt ||
        fields.checkIn ||
        (fields.issueDate ? new Date(fields.issueDate).toISOString().slice(0, 10) : "")
      const routeMatch =
        (origin && o && o.includes(origin.slice(0, 3))) ||
        (destination && d && d.includes(destination.slice(0, 3)))
      const dateMatch = dateHint && String(travelDate).slice(0, 10) === String(dateHint).slice(0, 10)
      if (routeMatch && dateMatch) push(doc, "similar_trip_fields")
    }
  }

  return candidates.slice(0, 8)
}

function publishSafe(eventName, payload, meta) {
  import("../../events/index.js")
    .then(({ publishAsync }) => publishAsync(eventName, payload, meta))
    .catch(() => {})
}

export function serializeImportPreview(intent, duplicates = []) {
  const fields = sanitizePreviewFields(intent.ocrFields)
  return {
    importId: String(intent._id),
    status: intent.status,
    documentType: intent.documentType,
    documentTypeLabel: documentTypeLabel(intent.documentType),
    title: intent.title,
    description: intent.description || "",
    country: intent.country || "",
    issuer: intent.issuer || "",
    tripId: intent.tripId ? String(intent.tripId) : null,
    mimeType: intent.mimeType,
    fileSize: intent.fileSize,
    originalFileName: intent.originalFileName || "",
    importSource: intent.importSource || "uploaded_file",
    extractionStatus: intent.extractionStatus,
    extractionSource: intent.extractionSource,
    bookingVerification: intent.bookingVerification || "not_verified",
    ocrFields: fields,
    missingFields: intent.missingFields || listMissingFields(intent.documentType, fields),
    duplicates,
    expiresAt: intent.expiresAt,
    createdAt: intent.createdAt,
  }
}

/**
 * Stage an uploaded file for review. Optional `deps` inject OCR/storage/models for isolated tests.
 * Production callers omit deps (real Gemini/pdf-parse + storage + Mongo).
 */
export async function previewDocumentImport(userId, { file, body = {}, req = null, deps = {} }) {
  if (!file?.buffer) throwStatus("File is required")

  const resolved = resolveImportDeps(deps)
  const runOcr = resolved.runDocumentOcr
  const storeFile = resolved.storeDocumentFile
  const storeThumb = resolved.storeThumbnail
  const IntentModel = resolved.DocumentImportIntent
  const findDupes = resolved.findDuplicateCandidates
  const repairTenants = resolved.repairNullTenantDocuments

  const security = enforceFileSecurity({
    buffer: file.buffer,
    mimeType: file.mimetype,
    originalName: file.originalname,
    size: file.size,
  })
  if (!security.ok) throwStatus(security.errors?.join("; ") || "Upload blocked", 400)

  const tripId = body.tripId || null
  if (tripId) await assertTripAccess(userId, tripId)

  const documentType = normalizeDocumentType(body.documentType)
  const title = String(body.title || file.originalname || documentTypeLabel(documentType)).trim().slice(0, 200)
  const fileHash = hashDocumentBuffer(file.buffer)
  const stagingId = randomUUID()

  const events = await import("../../events/catalog.js")
  const DOMAIN_EVENTS = events.DOMAIN_EVENTS
  publishSafe(
    DOMAIN_EVENTS.DOCUMENT_IMPORT_STARTED,
    {
      userId: String(userId),
      documentType,
      mimeType: security.detectedMime,
      fileSize: security.size,
      // No filename, PNR, or OCR text in analytics payloads.
    },
    { source: "documentImport.preview", userId: String(userId), dedupeKey: `doc:import-start:${stagingId}` },
  )

  const ocr = await runOcr({
    buffer: file.buffer,
    mimeType: security.detectedMime,
    documentType,
    title,
  })

  const extractionStatus =
    ocr.extractionStatus ||
    (ocr.ocrText || (ocr.ocrFields && Object.values(ocr.ocrFields).some((v) => v))
      ? "completed"
      : "failed")
  publishSafe(
    extractionStatus === "failed" || extractionStatus === "skipped"
      ? DOMAIN_EVENTS.DOCUMENT_EXTRACTION_FAILED
      : DOMAIN_EVENTS.DOCUMENT_EXTRACTION_SUCCEEDED,
    {
      userId: String(userId),
      documentType,
      extractionStatus,
      extractionSource: ocr.source || "none",
      // Never include OCR text, filenames, or PII in analytics payloads.
    },
    { source: "documentImport.preview", userId: String(userId), dedupeKey: `doc:extract:${stagingId}` },
  )

  const stored = await storeFile({
    userId,
    docId: `import-${stagingId}`,
    buffer: file.buffer,
    mimeType: security.detectedMime,
    originalName: file.originalname,
  })
  const thumb = await storeThumb({
    userId,
    docId: `import-${stagingId}`,
    buffer: file.buffer,
    mimeType: security.detectedMime,
  })

  const ocrFields = mergeOcrFields(ocr.ocrFields || {})
  const duplicates = await findDupes(userId, {
    fileHash,
    documentType,
    ocrFields,
  })

  if (duplicates.length) {
    publishSafe(
      DOMAIN_EVENTS.DOCUMENT_DUPLICATE_DETECTED,
      {
        userId: String(userId),
        documentType,
        duplicateCount: duplicates.length,
        reasons: [...new Set(duplicates.map((d) => d.matchReason))],
      },
      { source: "documentImport.preview", userId: String(userId), dedupeKey: `doc:dup:${stagingId}` },
    )
  }

  const tenantId = resolveRequestTenantId(req)
  await repairTenants(userId, tenantId)

  const intent = await IntentModel.create({
    userId,
    tenantId: tenantId || null,
    status: "pending",
    documentType,
    title,
    description: String(body.description || "").trim().slice(0, 2000),
    country: String(body.country || "").trim().slice(0, 120),
    issuer: String(body.issuer || "").trim().slice(0, 200),
    tripId: tripId || null,
    storageProvider: stored.storageProvider,
    storageKey: stored.storageKey,
    thumbnailKey: thumb?.thumbnailKey || "",
    mimeType: security.detectedMime,
    fileSize: security.size,
    fileHash,
    originalFileName: file.originalname || "",
    importSource: "uploaded_file",
    extractionStatus,
    extractionSource: ocr.source || "none",
    bookingVerification: "not_verified",
    ocrText: ocr.ocrText || "",
    ocrFields,
    missingFields: listMissingFields(documentType, ocrFields),
    expiresAt: new Date(Date.now() + IMPORT_TTL_MS),
  })

  const preview = serializeImportPreview(intent, duplicates)
  if (ocr.recoveryHint) preview.recoveryHint = ocr.recoveryHint
  return preview
}

const CONFIRM_LEASE_MS = 10 * 60 * 1000

export async function confirmDocumentImport(userId, { importId, body = {}, req = null, deps = {} }) {
  if (!importId) throwStatus("importId is required")

  const resolved = resolveImportDeps(deps)
  const IntentModel = resolved.DocumentImportIntent
  const DocModel = resolved.TravelDocument
  const findDupes = resolved.findDuplicateCandidates
  const repairTenants = resolved.repairNullTenantDocuments
  const saveDocument =
    resolved.saveTravelDocument ||
    (async (fields) => {
      const doc = new DocModel(fields)
      const docNum =
        fields._documentNumber ||
        fields.ocrFields?.passportNumber ||
        fields.ocrFields?.visaNumber ||
        fields.ocrFields?.bookingReference ||
        ""
      if (docNum && typeof doc.setDocumentNumber === "function") doc.setDocumentNumber(docNum)
      await doc.save()
      return doc
    })

  // Atomically extend expiry while confirming so import-purge cannot claim the
  // staging files during TravelDocument creation (race with document-import-purge).
  const now = new Date()
  let intent = await IntentModel.findOneAndUpdate(
    {
      _id: importId,
      userId,
      status: "pending",
      expiresAt: { $gt: now },
    },
    { $set: { expiresAt: new Date(now.getTime() + CONFIRM_LEASE_MS) } },
    { new: true },
  )
  if (!intent) {
    const existing = await IntentModel.findOne({ _id: importId, userId })
    if (!existing || existing.status !== "pending") {
      throwStatus("Import preview not found or already used", 404)
    }
    if (existing.expiresAt && existing.expiresAt.getTime() <= now.getTime()) {
      existing.status = "expired"
      await existing.save()
      throwStatus("Import preview expired. Upload the file again.", 410)
    }
    throwStatus("Import preview not found or already used", 404)
  }

  const documentType = normalizeDocumentType(body.documentType || intent.documentType)
  const title = String(body.title || intent.title || documentTypeLabel(documentType)).trim().slice(0, 200)
  if (!title) throwStatus("Title is required")

  const tripId = body.tripId !== undefined ? body.tripId || null : intent.tripId
  if (tripId) await assertTripAccess(userId, tripId)

  const ocrFields = mergeOcrFields(intent.ocrFields, body.ocrFields || {})
  if (body.bookingReference) ocrFields.bookingReference = String(body.bookingReference).trim().slice(0, 80)
  if (body.travelerName) ocrFields.travelerName = String(body.travelerName).trim().slice(0, 120)

  const duplicates = await findDupes(userId, {
    fileHash: intent.fileHash,
    documentType,
    ocrFields,
  })
  const force = body.force === true || body.force === "true" || body.confirmDuplicates === true || body.confirmDuplicates === "true"
  if (duplicates.length && !force) {
    const err = new Error("Possible duplicate documents found. Confirm to save anyway.")
    err.statusCode = 409
    err.code = "DOCUMENT_DUPLICATE"
    err.duplicates = duplicates
    err.preview = serializeImportPreview(intent, duplicates)
    throw err
  }

  // Re-check hash race: another confirm may have saved the same file.
  const raceQuery = DocModel.findOne({
    userId,
    fileHash: intent.fileHash,
    isDeleted: { $ne: true },
  })
  const race =
    typeof raceQuery?.select === "function"
      ? await raceQuery.select("_id title")
      : await raceQuery
  if (race && !force) {
    const raceObj = typeof race.toObject === "function" ? race.toObject() : race
    throwStatus("An identical file was already saved. Confirm to save another copy.", 409, {
      code: "DOCUMENT_DUPLICATE",
      duplicates: [serializeDuplicate({ ...raceObj, _matchReason: "exact_file_hash" })],
    })
  }

  const tenantId = resolveRequestTenantId(req) || intent.tenantId
  await repairTenants(userId, tenantId)

  const docFields = {
    userId,
    tenantId: tenantId || null,
    tripId: tripId || null,
    documentType,
    title,
    description: String(body.description ?? intent.description ?? "").trim().slice(0, 2000),
    country: String(body.country ?? intent.country ?? "").trim().slice(0, 120),
    storageProvider: intent.storageProvider,
    storageKey: intent.storageKey,
    fileUrl: "",
    thumbnailKey: intent.thumbnailKey || "",
    thumbnailUrl: "",
    mimeType: intent.mimeType,
    fileSize: intent.fileSize,
    fileHash: intent.fileHash,
    issueDate: body.issueDate ? new Date(body.issueDate) : ocrFields.issueDate || null,
    expiryDate: body.expiryDate ? new Date(body.expiryDate) : ocrFields.expiryDate || null,
    issuer: String(body.issuer ?? intent.issuer ?? "").trim().slice(0, 200),
    isPersonal: body.isPersonal === true || body.isPersonal === "true" || !tripId,
    isFavorite: false,
    tags: parseTags(body.tags),
    ocrText: intent.ocrText || "",
    ocrFields,
    importSource: intent.importSource || "uploaded_file",
    extractionStatus: intent.extractionStatus,
    extractionSource: intent.extractionSource,
    bookingVerification: "not_verified",
    originalFileName: intent.originalFileName,
    isDeleted: false,
    deletedAt: null,
    permanentDeleteAt: null,
    _documentNumber:
      body.documentNumber ||
      ocrFields.passportNumber ||
      ocrFields.visaNumber ||
      ocrFields.bookingReference ||
      "",
  }

  const doc = await saveDocument(docFields)

  intent.status = "confirmed"
  await intent.save()

  const serialized = serializeDocument(doc, { includeNumber: true })
  if (req && !resolved.skipAudit) await auditFileUpload(req, doc).catch(() => {})

  const { DOMAIN_EVENTS: EVENTS } = await import("../../events/catalog.js")
  publishSafe(
    EVENTS.DOCUMENT_UPLOADED,
    {
      userId: String(userId),
      tripId: tripId ? String(tripId) : null,
      id: String(doc._id),
      documentType: doc.documentType,
      fileSize: doc.fileSize || 0,
      tenantId: doc.tenantId ? String(doc.tenantId) : null,
      skipEventNotification: true,
    },
    { source: "documentImport.confirm", userId: String(userId), dedupeKey: `doc:upload:${doc._id}` },
  )
  publishSafe(
    EVENTS.DOCUMENT_SAVED,
    {
      userId: String(userId),
      documentType: doc.documentType,
      extractionStatus: doc.extractionStatus,
      bookingVerification: "not_verified",
    },
    { source: "documentImport.confirm", userId: String(userId), dedupeKey: `doc:saved:${doc._id}` },
  )

  return { document: serialized, duplicatesIgnored: force ? duplicates : [] }
}

export async function cancelDocumentImport(userId, importId, deps = {}) {
  const resolved = resolveImportDeps(deps)
  const IntentModel = resolved.DocumentImportIntent
  const deleteFiles = resolved.deleteDocumentFiles
  const intent = await IntentModel.findOne({ _id: importId, userId, status: "pending" })
  if (!intent) throwStatus("Import preview not found", 404)
  intent.status = "cancelled"
  await intent.save()
  await deleteFiles(
    {
      storageProvider: intent.storageProvider,
      storageKey: intent.storageKey,
      thumbnailKey: intent.thumbnailKey,
    },
    { strict: false },
  )
  return { cancelled: true, importId: String(intent._id) }
}

/**
 * Decide whether staging files for an expired import may be deleted.
 * Never deletes when a TravelDocument already references the same storage key
 * (protects confirmed documents if status update raced with purge).
 */
export function stagingPurgeDecision({ status, expiresAt, now = Date.now(), documentReferencesKey = false }) {
  if (status !== "pending") return "keep"
  const exp = expiresAt instanceof Date ? expiresAt.getTime() : Number(expiresAt)
  if (!Number.isFinite(exp) || exp > now) return "keep"
  if (documentReferencesKey) return "skip_in_use"
  return "delete"
}

/**
 * Purge expired pending import staging files.
 * Atomically claims intents as expired before deleting storage.
 * Skips file deletion when a confirmed TravelDocument still references the key.
 * Injectable deps support focused unit tests without a live database.
 */
export async function purgeExpiredDocumentImports({
  limit = 50,
  now = new Date(),
  deps = {},
} = {}) {
  const IntentModel = deps.DocumentImportIntent || DocumentImportIntent
  const DocModel = deps.TravelDocument || TravelDocument
  const deleteFiles = deps.deleteDocumentFiles || deleteDocumentFiles
  const at = now instanceof Date ? now : new Date(now)

  const candidates = await IntentModel.find({
    status: "pending",
    expiresAt: { $lte: at },
  })
    .sort({ expiresAt: 1 })
    .limit(limit)

  const stats = { scanned: candidates.length, purged: 0, skippedInUse: 0, failed: 0, errors: [] }

  for (const intent of candidates) {
    const intentId = String(intent._id)
    try {
      // Claim exclusively so concurrent purge workers do not double-delete.
      const claimed = await IntentModel.findOneAndUpdate(
        { _id: intent._id, status: "pending", expiresAt: { $lte: at } },
        { $set: { status: "expired" } },
        { new: true },
      )
      if (!claimed) continue

      let inUse = false
      if (claimed.storageKey) {
        inUse = Boolean(
          await DocModel.exists({
            storageKey: claimed.storageKey,
          }),
        )
      }

      const decision = stagingPurgeDecision({
        status: "pending",
        expiresAt: claimed.expiresAt,
        now: at.getTime(),
        documentReferencesKey: inUse,
      })

      if (decision === "skip_in_use") {
        stats.skippedInUse += 1
        continue
      }

      try {
        await deleteFiles(
          {
            storageProvider: claimed.storageProvider,
            storageKey: claimed.storageKey,
            thumbnailKey: claimed.thumbnailKey,
          },
          { strict: false },
        )
        stats.purged += 1
      } catch (err) {
        // Revert to pending so the next scheduled run can retry safely.
        await IntentModel.findOneAndUpdate(
          { _id: claimed._id, status: "expired" },
          { $set: { status: "pending" } },
        )
        stats.failed += 1
        stats.errors.push({ id: intentId, message: err?.message || "purge_failed" })
      }
    } catch (err) {
      stats.failed += 1
      // Never log storage keys, filenames, OCR text, or user PII.
      stats.errors.push({ id: intentId, message: err?.message || "purge_failed" })
    }
  }

  return stats
}

// Re-export helpers used by documentService create path.
export { mergeOcrFields, emptyOcrFields, sanitizePreviewFields }
