import { createHash, randomUUID } from "crypto"
import TravelDocument from "../../models/TravelDocument.js"
import Itinerary from "../../models/Itinerary.js"
import {
  normalizeDocumentType,
  documentTypeLabel,
  INTERNATIONAL_REQUIRED_TYPES,
  TRIP_ESSENTIAL_TYPES,
} from "../../constants/documentTypes.js"
import { enforceFileSecurity, auditFileUpload } from "../security/fileSecurity.js"
import { createSignedDownloadToken } from "../../utils/signedUrl.js"
import { runDocumentOcr } from "../documentOCR/documentOCRService.js"
import { getExpiryStatus } from "../documentReminder.js"
import {
  storeDocumentFile,
  storeThumbnail,
  readDocumentFile,
  getSignedDownloadUrl,
  deleteDocumentFiles,
} from "../storage/index.js"
import { canAccessTripData } from "../../utils/itineraryAccess.js"
import { getTenantContext, runWithTenantContext } from "../../utils/tenantScope.js"
import { getRedis, isRedisReady, isRedisConfigured } from "../../config/redis.js"
import { RedisKeys, TTL } from "../redisKeys.js"

function throwStatus(message, statusCode = 400) {
  const err = new Error(message)
  err.statusCode = statusCode
  throw err
}

/**
 * Multer + AsyncLocalStorage can drop tenant context before TravelDocument.save,
 * leaving tenantId null while list/stats always filter by the user's tenant.
 * Stamp/repair explicitly so persisted uploads remain visible after refresh.
 */
export function resolveRequestTenantId(req) {
  if (req?.tenantId) return req.tenantId
  const ctx = getTenantContext()
  if (ctx?.bypass) return null
  return ctx?.tenantId || null
}

function nullTenantDocumentFilter(userId) {
  return { userId, $or: [{ tenantId: null }, { tenantId: { $exists: false } }] }
}

/** Use Redis only when already ready — never open a new connect from list/stats. */
async function optionalReadyRedis() {
  if (!isRedisConfigured() || !isRedisReady()) return null
  try {
    return await getRedis()
  } catch {
    return null
  }
}

async function readNullTenantRepairMarker(userId, tenantId, deps = {}) {
  if (typeof deps.redisGet === "function") {
    return deps.redisGet(RedisKeys.docsNullTenantRepaired(userId, tenantId))
  }
  try {
    const redis = await optionalReadyRedis()
    if (!redis) return null
    return redis.get(RedisKeys.docsNullTenantRepaired(userId, tenantId))
  } catch {
    return null
  }
}

async function writeNullTenantRepairMarker(userId, tenantId, deps = {}) {
  if (typeof deps.redisSet === "function") {
    await deps.redisSet(
      RedisKeys.docsNullTenantRepaired(userId, tenantId),
      "1",
      TTL.DOCS_NULL_TENANT_REPAIR,
    )
    return
  }
  try {
    const redis = await optionalReadyRedis()
    if (!redis) return
    await redis.set(
      RedisKeys.docsNullTenantRepaired(userId, tenantId),
      "1",
      "EX",
      TTL.DOCS_NULL_TENANT_REPAIR,
    )
  } catch {
    /* optional cache */
  }
}

/**
 * Clear the shared "repair already done" marker so the next list/stats pass
 * re-scans. Call when a document is persisted without tenantId while the user
 * has a tenant (so tenant-scoped lists would otherwise hide it).
 */
export async function invalidateNullTenantDocumentRepair(userId, tenantId, deps = {}) {
  if (!userId || !tenantId) return
  if (typeof deps.redisDel === "function") {
    await deps.redisDel(RedisKeys.docsNullTenantRepaired(userId, tenantId))
    return
  }
  try {
    const redis = await optionalReadyRedis()
    if (!redis) return
    await redis.del(RedisKeys.docsNullTenantRepaired(userId, tenantId))
  } catch {
    /* optional cache */
  }
}

/**
 * Backfill TravelDocuments that lost tenantId (multer/ALS races, legacy rows).
 *
 * Hot path: Documents list/stats called this on every request, paying a full
 * updateMany round-trip even when nothing matched. Skip via a Redis marker
 * shared across API instances; if Redis is down, probe with findOne before
 * updateMany so empty repairs avoid a write. Not an in-process memory flag.
 *
 * @returns {{ repaired: number, skipped: boolean }}
 */
export async function repairNullTenantDocuments(userId, tenantId, deps = {}) {
  if (!userId || !tenantId) return { repaired: 0, skipped: true }

  const marked = await readNullTenantRepairMarker(userId, tenantId, deps)
  if (marked) return { repaired: 0, skipped: true }

  const DocModel = deps.TravelDocument || TravelDocument
  const filter = nullTenantDocumentFilter(userId)

  return runWithTenantContext({ bypass: true }, async () => {
    const needsRepair = await DocModel.findOne(filter).select("_id").lean()
    if (!needsRepair) {
      await writeNullTenantRepairMarker(userId, tenantId, deps)
      return { repaired: 0, skipped: false }
    }

    const result = await DocModel.updateMany(filter, { $set: { tenantId } })
    const repaired = Number(result?.modifiedCount ?? result?.nModified ?? 0)
    // Only mark complete when no null-tenant rows remain (avoids racing a concurrent insert).
    const stillBroken = await DocModel.findOne(filter).select("_id").lean()
    if (!stillBroken) {
      await writeNullTenantRepairMarker(userId, tenantId, deps)
    }
    return { repaired, skipped: false }
  })
}

async function assertTripAccess(userId, tripId) {
  if (!tripId) return null
  const trip = await Itinerary.findById(tripId).select("ownerId title destination country collaborators")
  if (!trip) throwStatus("Trip not found", 404)
  if (!canAccessTripData(trip, userId)) throwStatus("Not authorized for this trip", 403)
  return trip
}

async function assertDocumentOwner(userId, documentId, { includeDeleted = false } = {}) {
  const filter = { _id: documentId, userId }
  if (!includeDeleted) filter.isDeleted = { $ne: true }
  const doc = await TravelDocument.findOne(filter)
  if (!doc) throwStatus("Document not found", 404)
  return doc
}

async function assertTrashedDocumentOwner(userId, documentId) {
  const doc = await TravelDocument.findOne({ _id: documentId, userId, isDeleted: true })
  if (!doc) throwStatus("Deleted document not found", 404)
  return doc
}

const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

function activeDocumentFilter(extra = {}) {
  return { ...extra, isDeleted: { $ne: true } }
}

function daysRemainingUntil(date, now = new Date()) {
  if (!date) return null
  const ms = new Date(date).getTime() - now.getTime()
  if (Number.isNaN(ms)) return null
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)))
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

export function serializeDocument(doc, { includeNumber = false } = {}) {
  const d = doc.toObject ? doc.toObject() : doc
  const expiryStatus = getExpiryStatus(d.expiryDate)
  const base = process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`
  const token = createSignedDownloadToken(String(d._id), String(d.userId))
  const thumbUrl =
    d.thumbnailUrl && d.storageProvider === "cloudinary"
      ? d.thumbnailUrl
      : d.thumbnailKey || d.mimeType?.startsWith("image/")
        ? `${base}/api/documents/${d._id}/thumbnail?token=${token}`
        : ""
  return {
    id: String(d._id),
    userId: String(d.userId),
    tripId: d.tripId ? String(d.tripId) : null,
    documentType: d.documentType,
    documentTypeLabel: documentTypeLabel(d.documentType),
    title: d.title,
    description: d.description || "",
    country: d.country || "",
    fileUrl: thumbUrl,
    thumbnail: thumbUrl,
    mimeType: d.mimeType,
    fileSize: d.fileSize,
    documentNumber: includeNumber && doc.getDocumentNumber ? doc.getDocumentNumber() : d.documentNumberEnc ? "••••••" : "",
    hasDocumentNumber: Boolean(d.documentNumberEnc),
    issueDate: d.issueDate || null,
    expiryDate: d.expiryDate || null,
    expiryStatus,
    issuer: d.issuer || "",
    isPersonal: Boolean(d.isPersonal),
    isFavorite: Boolean(d.isFavorite),
    tags: d.tags || [],
    ocrText: d.ocrText ? d.ocrText.slice(0, 500) : "",
    ocrFields: d.ocrFields || {},
    importSource: d.importSource || "uploaded_file",
    extractionStatus: d.extractionStatus || "skipped",
    extractionSource: d.extractionSource || "none",
    bookingVerification: d.bookingVerification || "not_verified",
    fileHash: d.fileHash || "",
    isEncrypted: Boolean(d.isEncrypted),
    originalFileName: d.originalFileName || "",
    storageProvider: d.storageProvider,
    isDeleted: Boolean(d.isDeleted),
    deletedAt: d.deletedAt || null,
    permanentDeleteAt: d.permanentDeleteAt || null,
    daysRemaining: d.isDeleted ? daysRemainingUntil(d.permanentDeleteAt) : null,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  }
}

function buildListFilter(userId, query = {}) {
  const filter = activeDocumentFilter({ userId })
  if (query.tripId) filter.tripId = query.tripId
  if (query.documentType) filter.documentType = normalizeDocumentType(query.documentType)
  if (query.favorites === "true" || query.favorites === true) filter.isFavorite = true
  if (query.personal === "true" || query.personal === true) filter.isPersonal = true

  const now = new Date()
  if (query.expired === "true") {
    filter.expiryDate = { $lt: now }
  } else if (query.expiringSoon === "true") {
    const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
    filter.expiryDate = { $gte: now, $lte: in30 }
  }

  const q = String(query.q || query.search || "").trim()
  if (q) {
    filter.$or = [
      { title: { $regex: q, $options: "i" } },
      { description: { $regex: q, $options: "i" } },
      { country: { $regex: q, $options: "i" } },
      { ocrText: { $regex: q, $options: "i" } },
      { tags: { $regex: q, $options: "i" } },
      { issuer: { $regex: q, $options: "i" } },
    ]
  }

  return filter
}

export async function listDocuments(userId, query = {}, options = {}) {
  const tenantId = options.tenantId || resolveRequestTenantId(options.req)
  await repairNullTenantDocuments(userId, tenantId)

  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 20))
  const filter = buildListFilter(userId, query)
  const sort = query.sort === "oldest" ? { createdAt: 1 } : query.sort === "expiry" ? { expiryDate: 1 } : { createdAt: -1 }

  const [rows, total] = await Promise.all([
    TravelDocument.find(filter).sort(sort).skip((page - 1) * limit).limit(limit),
    TravelDocument.countDocuments(filter),
  ])

  return {
    items: rows.map((d) => serializeDocument(d)),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  }
}

export async function searchDocuments(userId, query = {}, options = {}) {
  return listDocuments(userId, { ...query, q: query.q || query.search }, options)
}

export async function getDocumentById(userId, documentId) {
  const doc = await assertDocumentOwner(userId, documentId)
  return serializeDocument(doc, { includeNumber: true })
}

export async function listTripDocuments(userId, tripId, query = {}, options = {}) {
  await assertTripAccess(userId, tripId)
  return listDocuments(userId, { ...query, tripId }, options)
}

export async function createDocument(userId, { file, body, req = null }) {
  if (!file?.buffer) throwStatus("File is required")

  const security = enforceFileSecurity({
    buffer: file.buffer,
    mimeType: file.mimetype,
    originalName: file.originalname,
    size: file.size,
  })
  if (!security.ok) throwStatus(security.errors?.join("; ") || "Upload blocked", 400)

  const validation = {
    valid: true,
    detectedMime: security.detectedMime,
    size: security.size,
  }

  const tripId = body.tripId || null
  if (tripId) await assertTripAccess(userId, tripId)

  const docId = randomUUID()
  const stored = await storeDocumentFile({
    userId,
    docId,
    buffer: file.buffer,
    mimeType: validation.detectedMime,
    originalName: file.originalname,
  })

  const thumb = await storeThumbnail({
    userId,
    docId,
    buffer: file.buffer,
    mimeType: validation.detectedMime,
  })

  const documentType = normalizeDocumentType(body.documentType)
  const title = String(body.title || file.originalname || documentTypeLabel(documentType)).trim().slice(0, 200)
  if (!title) throwStatus("Title is required")

  const fileHash = createHash("sha256").update(file.buffer).digest("hex")
  const forceDuplicate =
    body.force === true || body.force === "true" || body.confirmDuplicates === true || body.confirmDuplicates === "true"
  if (!forceDuplicate) {
    const existingHash = await TravelDocument.findOne({
      userId,
      fileHash,
      isDeleted: { $ne: true },
    }).select("_id title documentType createdAt")
    if (existingHash) {
      const err = new Error("An identical file is already in your Document Vault. Confirm to save another copy.")
      err.statusCode = 409
      err.code = "DOCUMENT_DUPLICATE"
      err.duplicates = [
        {
          id: String(existingHash._id),
          title: existingHash.title,
          documentType: existingHash.documentType,
          matchReason: "exact_file_hash",
          createdAt: existingHash.createdAt,
        },
      ]
      throw err
    }
  }

  const ocr = await runDocumentOcr({
    buffer: file.buffer,
    mimeType: validation.detectedMime,
    documentType,
    title,
  })

  const tenantId = resolveRequestTenantId(req)
  // Explicit stamp — do not rely on ALS pre-save after multer (enterWith is unreliable).
  await repairNullTenantDocuments(userId, tenantId)

  const doc = new TravelDocument({
    userId,
    tenantId: tenantId || null,
    tripId: tripId || null,
    documentType,
    title,
    description: String(body.description || "").trim().slice(0, 2000),
    country: String(body.country || "").trim().slice(0, 120),
    storageProvider: stored.storageProvider,
    storageKey: stored.storageKey,
    fileUrl: stored.fileUrl,
    thumbnailKey: thumb?.thumbnailKey || "",
    thumbnailUrl: thumb?.thumbnailUrl || "",
    mimeType: validation.detectedMime,
    fileSize: validation.size,
    fileHash,
    issueDate: body.issueDate ? new Date(body.issueDate) : ocr.ocrFields?.issueDate || null,
    expiryDate: body.expiryDate ? new Date(body.expiryDate) : ocr.ocrFields?.expiryDate || null,
    issuer: String(body.issuer || "").trim().slice(0, 200),
    isPersonal: body.isPersonal === true || body.isPersonal === "true" || !tripId,
    isFavorite: false,
    tags: parseTags(body.tags),
    ocrText: ocr.ocrText || "",
    ocrFields: ocr.ocrFields || {},
    importSource: "uploaded_file",
    extractionStatus: ocr.extractionStatus || "skipped",
    extractionSource: ocr.source || "none",
    bookingVerification: "not_verified",
    originalFileName: file.originalname,
    isDeleted: false,
    deletedAt: null,
    permanentDeleteAt: null,
  })

  const docNum = body.documentNumber || ocr.ocrFields?.passportNumber || ocr.ocrFields?.visaNumber || ""
  if (docNum) doc.setDocumentNumber(docNum)

  await doc.save()
  // If a tenant was known but the row still lacks tenantId, force the next list to re-repair.
  if (tenantId && !doc.tenantId) {
    await invalidateNullTenantDocumentRepair(userId, tenantId)
  }
  const serialized = serializeDocument(doc, { includeNumber: true })
  if (req) {
    await auditFileUpload(req, doc).catch(() => {})
  }
  const { publishAsync, DOMAIN_EVENTS } = await import("../../events/index.js")
  publishAsync(
    DOMAIN_EVENTS.DOCUMENT_UPLOADED,
    {
      userId: String(userId),
      tripId: tripId ? String(tripId) : null,
      id: String(doc._id),
      documentType: doc.documentType,
      title: doc.title,
      fileSize: validation.size || doc.fileSize || 0,
      tenantId: doc.tenantId ? String(doc.tenantId) : null,
      skipEventNotification: true,
    },
    { source: "documentService.create", userId: String(userId), dedupeKey: `doc:upload:${doc._id}` },
  )
  return serialized
}

export async function updateDocument(userId, documentId, body) {
  const doc = await assertDocumentOwner(userId, documentId)

  if (body.tripId !== undefined) {
    if (body.tripId) await assertTripAccess(userId, body.tripId)
    doc.tripId = body.tripId || null
  }
  if (body.documentType) doc.documentType = normalizeDocumentType(body.documentType)
  if (body.title) doc.title = String(body.title).trim().slice(0, 200)
  if (body.description !== undefined) doc.description = String(body.description).trim().slice(0, 2000)
  if (body.country !== undefined) doc.country = String(body.country).trim().slice(0, 120)
  if (body.issuer !== undefined) doc.issuer = String(body.issuer).trim().slice(0, 200)
  if (body.issueDate !== undefined) doc.issueDate = body.issueDate ? new Date(body.issueDate) : null
  if (body.expiryDate !== undefined) doc.expiryDate = body.expiryDate ? new Date(body.expiryDate) : null
  if (body.isPersonal !== undefined) doc.isPersonal = body.isPersonal === true || body.isPersonal === "true"
  if (body.isFavorite !== undefined) doc.isFavorite = body.isFavorite === true || body.isFavorite === "true"
  if (body.tags !== undefined) doc.tags = parseTags(body.tags)
  if (body.documentNumber) doc.setDocumentNumber(body.documentNumber)

  await doc.save()
  try {
    const { invalidateDocumentCaches } = await import("../../utils/cacheHelpers.js")
    await invalidateDocumentCaches(userId, doc.tripId)
  } catch {
    /* redis optional */
  }
  return serializeDocument(doc, { includeNumber: true })
}

export async function deleteDocument(userId, documentId) {
  const doc = await assertDocumentOwner(userId, documentId)
  const now = new Date()
  doc.isDeleted = true
  doc.deletedAt = now
  doc.permanentDeleteAt = new Date(now.getTime() + TRASH_RETENTION_MS)
  await doc.save()

  try {
    const { invalidateDocumentCaches } = await import("../../utils/cacheHelpers.js")
    await invalidateDocumentCaches(userId, doc.tripId)
  } catch {
    /* redis optional */
  }

  const { publishAsync, DOMAIN_EVENTS } = await import("../../events/index.js")
  publishAsync(
    DOMAIN_EVENTS.DOCUMENT_DELETED,
    {
      userId: String(userId),
      tripId: doc.tripId ? String(doc.tripId) : null,
      id: String(documentId),
      fileSize: doc.fileSize || 0,
      tenantId: doc.tenantId ? String(doc.tenantId) : null,
      softDeleted: true,
      permanentDeleteAt: doc.permanentDeleteAt,
    },
    { source: "documentService.softDelete", userId: String(userId), dedupeKey: `doc:trash:${documentId}:${now.getTime()}` },
  )

  return serializeDocument(doc)
}

export async function listTrashedDocuments(userId, query = {}, options = {}) {
  const tenantId = options.tenantId || resolveRequestTenantId(options.req)
  await repairNullTenantDocuments(userId, tenantId)

  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 20))
  const filter = { userId, isDeleted: true }

  const [rows, total] = await Promise.all([
    TravelDocument.find(filter).sort({ deletedAt: -1 }).skip((page - 1) * limit).limit(limit),
    TravelDocument.countDocuments(filter),
  ])

  return {
    items: rows.map((d) => serializeDocument(d)),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  }
}

export async function restoreDocument(userId, documentId) {
  const doc = await assertTrashedDocumentOwner(userId, documentId)
  doc.isDeleted = false
  doc.deletedAt = null
  doc.permanentDeleteAt = null
  await doc.save()

  try {
    const { invalidateDocumentCaches } = await import("../../utils/cacheHelpers.js")
    await invalidateDocumentCaches(userId, doc.tripId)
  } catch {
    /* redis optional */
  }

  return serializeDocument(doc, { includeNumber: true })
}

export async function permanentlyDeleteDocument(userId, documentId) {
  const doc = await assertTrashedDocumentOwner(userId, documentId)
  const tripId = doc.tripId
  const meta = {
    id: String(doc._id),
    storageProvider: doc.storageProvider,
    storageKey: doc.storageKey,
    thumbnailKey: doc.thumbnailKey || "",
  }

  try {
    await deleteDocumentFiles(doc, { strict: true })
  } catch (err) {
    const message = err?.message || "Storage deletion failed"
    const missing =
      /NoSuchKey|NotFound|ENOENT|not found|does not exist/i.test(message) ||
      err?.code === "ENOENT" ||
      err?.name === "NotFound" ||
      err?.$metadata?.httpStatusCode === 404
    if (!missing) {
      const e = new Error(`Could not delete document from storage: ${message}`)
      e.statusCode = 502
      throw e
    }
  }

  await doc.deleteOne()

  try {
    const { invalidateDocumentCaches } = await import("../../utils/cacheHelpers.js")
    await invalidateDocumentCaches(userId, tripId)
  } catch {
    /* redis optional */
  }

  return { id: meta.id, permanentlyDeleted: true, storage: meta }
}

/**
 * Purge trash items whose permanentDeleteAt has passed.
 * Idempotent; safe for BullMQ and in-process cron fallback.
 */
export async function purgeExpiredTrashedDocuments({ limit = 100 } = {}) {
  const now = new Date()
  const due = await runWithTenantContext({ bypass: true }, async () =>
    TravelDocument.find({
      isDeleted: true,
      permanentDeleteAt: { $lte: now },
    })
      .sort({ permanentDeleteAt: 1 })
      .limit(limit),
  )

  const stats = { scanned: due.length, purged: 0, failed: 0, errors: [] }

  for (const doc of due) {
    try {
      await runWithTenantContext({ bypass: true }, async () => {
        try {
          await deleteDocumentFiles(doc, { strict: true })
        } catch (err) {
          const message = err?.message || "Storage deletion failed"
          const missing =
            /NoSuchKey|NotFound|ENOENT|not found|does not exist/i.test(message) ||
            err?.code === "ENOENT" ||
            err?.name === "NotFound" ||
            err?.$metadata?.httpStatusCode === 404
          if (!missing) throw err
        }
        await doc.deleteOne()
      })
      stats.purged += 1
    } catch (err) {
      stats.failed += 1
      stats.errors.push({ id: String(doc._id), message: err?.message || String(err) })
    }
  }

  return stats
}

export async function toggleFavorite(userId, documentId) {
  const doc = await assertDocumentOwner(userId, documentId)
  doc.isFavorite = !doc.isFavorite
  await doc.save()
  return serializeDocument(doc)
}

export async function getDownloadInfo(userId, documentId, signedToken) {
  const doc = await assertDocumentOwner(userId, documentId)
  const cloudUrl = await getSignedDownloadUrl(doc)
  const token = createSignedDownloadToken(documentId, userId)
  const base = process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`
  return {
    downloadUrl: cloudUrl || `${base}/api/documents/${documentId}/file?token=${token}`,
    fileName: doc.originalFileName || doc.title,
    mimeType: doc.mimeType,
    expiresIn: 900,
  }
}

export async function streamDocumentFile(userId, documentId, token) {
  let ownerId = userId
  if (token) {
    const { parseSignedDownloadToken } = await import("../../utils/signedUrl.js")
    const parsed = parseSignedDownloadToken(token, documentId)
    if (!parsed) throwStatus("Invalid or expired download link", 403)
    ownerId = parsed.userId
  } else if (!userId) {
    throwStatus("Download authorization required", 403)
  }

  const doc = await assertDocumentOwner(ownerId, documentId)
  const buffer = await readDocumentFile(doc)
  return { buffer, mimeType: doc.mimeType, fileName: doc.originalFileName || doc.title }
}

export async function streamThumbnail(userId, documentId, token) {
  let ownerId = userId
  if (token) {
    const { parseSignedDownloadToken } = await import("../../utils/signedUrl.js")
    const parsed = parseSignedDownloadToken(token, documentId)
    if (!parsed) throwStatus("Invalid or expired link", 403)
    ownerId = parsed.userId
  } else if (!userId) {
    throwStatus("Authorization required", 403)
  }

  const doc = await assertDocumentOwner(ownerId, documentId)
  if (!doc.thumbnailKey) throwStatus("No thumbnail", 404)
  const { readThumbnailFile } = await import("../storage/index.js")
  const buffer = await readThumbnailFile(doc)
  if (!buffer?.length) throwStatus("No thumbnail", 404)
  return { buffer, mimeType: "image/jpeg" }
}

export async function getExpiryTimeline(userId) {
  const docs = await TravelDocument.find(activeDocumentFilter({ userId, expiryDate: { $ne: null } }))
    .sort({ expiryDate: 1 })
    .limit(50)
  return docs.map((d) => serializeDocument(d))
}

export function buildDocumentChecklist(trip, presentTypes) {
  const present = new Set(presentTypes)
  const dest = String(trip?.destination || trip?.country || "").toLowerCase()
  const isInternational = Boolean(dest) && !dest.includes("india") && !dest.includes("domestic")

  const required = isInternational ? INTERNATIONAL_REQUIRED_TYPES : TRIP_ESSENTIAL_TYPES
  const missing = required.filter((t) => !present.has(t)).map((t) => ({
    documentType: t,
    label: documentTypeLabel(t),
    required: true,
  }))

  const recommended = ["boarding_pass", "vaccination_certificate", "train_ticket"]
    .filter((t) => !present.has(t) && !missing.some((m) => m.documentType === t))
    .map((t) => ({ documentType: t, label: documentTypeLabel(t), required: false }))

  return { isInternational, present: [...present], missing, recommended }
}

export async function getMissingDocuments(userId, tripId) {
  const trip = await assertTripAccess(userId, tripId)
  const docs = await TravelDocument.find(activeDocumentFilter({ userId, tripId })).lean()
  const checklist = buildDocumentChecklist(trip, docs.map((d) => d.documentType))

  return {
    tripId: String(tripId),
    tripTitle: trip.title,
    destination: trip.destination,
    ...checklist,
    checklist: [...checklist.missing, ...checklist.recommended],
  }
}

/**
 * Readiness for a trip the caller has already authorized.
 * Loads type, title and expiry only. Never file contents, OCR text, or storage keys.
 */
export async function getTripDocumentReadiness(userId, trip) {
  const docs = await TravelDocument.find(activeDocumentFilter({ userId, tripId: trip._id }))
    .select("documentType title expiryDate")
    .limit(100)
    .lean()
  const checklist = buildDocumentChecklist(trip, docs.map((d) => d.documentType))
  return {
    ...checklist,
    total: docs.length,
    documents: docs.map((d) => ({
      id: String(d._id),
      documentType: d.documentType,
      label: documentTypeLabel(d.documentType),
      title: d.title || documentTypeLabel(d.documentType),
      expiryDate: d.expiryDate || null,
      expiryStatus: getExpiryStatus(d.expiryDate),
    })),
  }
}

export async function getDocumentsForAi(userId, { tripId, query } = {}) {
  const filter = activeDocumentFilter({ userId })
  if (tripId) filter.tripId = tripId
  const q = String(query || "").toLowerCase()
  if (q.includes("passport")) filter.documentType = "passport"
  else if (q.includes("visa")) filter.documentType = "visa"
  else if (q.includes("insurance")) filter.documentType = "travel_insurance"
  else if (q.includes("hotel")) filter.documentType = "hotel_voucher"
  else if (q.includes("flight") || q.includes("ticket")) filter.documentType = { $in: ["flight_ticket", "boarding_pass"] }

  const docs = await TravelDocument.find(filter).sort({ updatedAt: -1 }).limit(30).lean()
  return docs.map((d) => ({
    id: String(d._id),
    type: d.documentType,
    title: d.title,
    country: d.country,
    expiryDate: d.expiryDate,
    issueDate: d.issueDate,
    tripId: d.tripId ? String(d.tripId) : null,
    tags: d.tags,
    ocrSummary: d.ocrText?.slice(0, 300) || "",
    ocrFields: d.ocrFields,
  }))
}

export async function getDocumentStats(userId, options = {}) {
  const tenantId = options.tenantId || resolveRequestTenantId(options.req)
  await repairNullTenantDocuments(userId, tenantId)

  const active = activeDocumentFilter({ userId })
  const [total, favorites, expiring, expired, trash] = await Promise.all([
    TravelDocument.countDocuments(active),
    TravelDocument.countDocuments({ ...active, isFavorite: true }),
    TravelDocument.countDocuments({
      ...active,
      expiryDate: { $gte: new Date(), $lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
    }),
    TravelDocument.countDocuments({ ...active, expiryDate: { $lt: new Date() } }),
    TravelDocument.countDocuments({ userId, isDeleted: true }),
  ])
  return { total, favorites, expiring, expired, trash }
}
