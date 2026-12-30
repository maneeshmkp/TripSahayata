import mongoose from "mongoose"
import TripMemory from "../../models/TripMemory.js"
import MemoryUploadIntent from "../../models/MemoryUploadIntent.js"
import { MAX_MEMORY_CAPTION, MEMORY_PAGE_DEFAULT, MEMORY_PAGE_MAX } from "../../constants/memories.js"
import logger from "../../logger/index.js"
import { storeDocumentFile, storeThumbnail, getSignedDownloadUrl, deleteDocumentFiles } from "../storage/index.js"
import { presignMemoryPut, headS3Object, readS3Prefix, deleteS3 } from "../storage/s3StorageProvider.js"
import { enqueue } from "../../queues/factory.js"
import { QUEUE_NAMES } from "../../queues/definitions.js"
import { findItineraryDocument, canViewItineraryInBrowse } from "../../utils/itineraryVisibility.js"
import { getTenantContext } from "../../utils/tenantScope.js"
import { publishAsync, DOMAIN_EVENTS } from "../../events/index.js"
import { canAddMemory, canManageMemory, memoryListFilter } from "./memoryAccess.js"
import { extensionForMime, validateMemoryImage } from "./imageType.js"
import {
  DIRECT_STORAGE_UPLOAD,
  LEGACY_SERVER_UPLOAD,
  UPLOAD_INTENT_TTL_MS,
  UPLOAD_URL_TTL_SECONDS,
  assessUploadedObject,
  memoryObjectKey,
  memoryUploadMode,
  orphanDecision,
  validateIntentMetadata,
} from "./memoryUploadRules.js"
import { renderMemoryThumbnail } from "./memoryThumbnail.js"

const log = logger.child({ domain: "memory" })

function statusError(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function userIdOf(user) {
  return user?._id || user?.id || null
}

async function loadReadableTrip(tripId, user) {
  const found = await findItineraryDocument(tripId, (query) =>
    query.populate({ path: "days", populate: { path: "activities" } }),
  )
  if (found.status === "invalid") throw statusError("Invalid trip id", 400)
  if (found.status !== "found") throw statusError("Trip not found", 404)
  const tenantId = getTenantContext()?.tenantId ?? null
  if (!canViewItineraryInBrowse(found.itinerary, user, tenantId)) {
    throw statusError("Trip not found", 404)
  }
  return found.itinerary
}

function dayById(itinerary, dayId) {
  if (!dayId) return null
  return (itinerary.days || []).find((day) => String(day._id) === String(dayId)) || null
}

function activityOnTrip(itinerary, activityId) {
  if (!activityId) return null
  for (const day of itinerary.days || []) {
    const activity = (day.activities || []).find((item) => String(item?._id || item) === String(activityId))
    if (activity && typeof activity === "object") return { day, activity }
  }
  return null
}

export function cleanCaption(value) {
  if (value == null || value === "") return ""
  if (typeof value !== "string") throw statusError("Caption must be text", 400)
  const text = value.replace(/\0/g, "").trim()
  if (text.length > MAX_MEMORY_CAPTION) throw statusError("Caption must be 280 characters or fewer", 400)
  return text
}

function cleanDate(value) {
  if (value == null || value === "") return null
  if (typeof value !== "string") throw statusError("Date must be text", 400)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw statusError("That date is not valid", 400)
  return date
}

function cleanId(value, label) {
  if (value == null || value === "" || value === "none") return null
  if (typeof value !== "string" || !mongoose.Types.ObjectId.isValid(value)) {
    throw statusError(`${label} is not valid`, 400)
  }
  return value
}

function resolveAssociation(itinerary, { dayId, activityId }) {
  const activityRef = cleanId(activityId, "Place")
  const requestedDay = cleanId(dayId, "Day")
  const found = activityRef ? activityOnTrip(itinerary, activityRef) : null
  if (activityRef && !found) throw statusError("That place is not on this trip", 400)
  const day = found?.day || (requestedDay ? dayById(itinerary, requestedDay) : null)
  if (requestedDay && !dayById(itinerary, requestedDay)) throw statusError("That day is not on this trip", 400)
  if (found && requestedDay && String(found.day._id) !== String(requestedDay)) {
    throw statusError("That place is not on the selected day", 400)
  }
  return {
    dayId: day?._id || null,
    activityId: found?.activity?._id || null,
    dayNumber: day?.dayNumber || null,
    dayLabel: typeof day?.dayLabel === "string" ? day.dayLabel : "",
    placeName: found?.activity?.name || "",
  }
}

function localFileUrl(key) {
  const base = process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`
  return `${base}/uploads/documents/${String(key).replace(/\\/g, "/")}`
}

async function displayUrl(memory, which) {
  const provider = memory.storageProvider || "local"
  const key = which === "thumb" ? memory.thumbnailKey : memory.storageKey
  const stored = which === "thumb" ? memory.thumbnailUrl : memory.fileUrl
  if (provider === "s3" || provider === "azure") {
    if (!key) return ""
    return (await getSignedDownloadUrl({ storageProvider: provider, storageKey: key })) || ""
  }
  if (stored) return stored
  if (provider === "local" && key) return localFileUrl(key)
  return ""
}

function describeMemory(itinerary, memory) {
  const found = memory.activityId ? activityOnTrip(itinerary, memory.activityId) : null
  const day = found?.day || dayById(itinerary, memory.dayId)
  return {
    dayNumber: day?.dayNumber || null,
    dayLabel: typeof day?.dayLabel === "string" ? day.dayLabel : "",
    placeName: found?.activity?.name || "",
  }
}

export async function toPublicMemory(memory, itinerary) {
  const association = describeMemory(itinerary, memory)
  const [imageUrl, thumbnailUrl] = await Promise.all([displayUrl(memory, "full"), displayUrl(memory, "thumb")])
  return {
    id: String(memory._id),
    tripId: String(memory.tripId),
    dayId: memory.dayId ? String(memory.dayId) : null,
    activityId: memory.activityId ? String(memory.activityId) : null,
    dayNumber: association.dayNumber,
    dayLabel: association.dayLabel,
    placeName: association.placeName,
    caption: memory.caption || "",
    takenAt: memory.takenAt || null,
    contentType: memory.contentType,
    byteSize: memory.byteSize,
    processing: memory.processingStatus === "processing",
    includeInStory: memory.includeInStory !== false,
    imageUrl,
    thumbnailUrl: thumbnailUrl || "",
    createdAt: memory.createdAt,
    updatedAt: memory.updatedAt,
  }
}

function notify(userId, tripId, memoryId, action) {
  publishAsync(
    DOMAIN_EVENTS.TRIP_UPDATED,
    {
      userId: String(userId),
      tripId: String(tripId),
      id: String(tripId),
      memoryId: String(memoryId),
      change: action,
      skipEventNotification: true,
    },
    { source: "memoryService", userId: String(userId), dedupeKey: `memory:${action}:${memoryId}` },
  )
}

export async function createMemory(user, tripId, { file, caption, dayId, activityId, takenAt, clientToken }) {
  if (memoryUploadMode() === DIRECT_STORAGE_UPLOAD) {
    throw statusError("This photo must be uploaded directly to storage.", 409)
  }
  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  if (!canAddMemory(itinerary, user, getTenantContext()?.tenantId ?? null)) {
    throw statusError("You don't have permission to add memories to this trip.", 403)
  }

  const token = typeof clientToken === "string" ? clientToken.trim().slice(0, 80) : ""
  if (token && !/^[a-zA-Z0-9_-]+$/.test(token)) throw statusError("Upload id is not valid", 400)
  if (token) {
    const existing = await TripMemory.findOne({ tripId: itinerary._id, ownerId: userId, clientToken: token })
    if (existing) return toPublicMemory(existing, itinerary)
  }

  const check = validateMemoryImage({
    buffer: file?.buffer,
    declaredMime: file?.mimetype,
    size: file?.size,
  })
  if (!check.ok) throw statusError(check.message, 400)

  const association = resolveAssociation(itinerary, { dayId, activityId })
  const memoryId = new mongoose.Types.ObjectId()
  log.info("memory upload started", { tripId: String(itinerary._id), memoryId: String(memoryId) })

  let stored
  let thumb = null
  try {
    stored = await storeDocumentFile({
      userId,
      docId: memoryId,
      buffer: file.buffer,
      mimeType: check.mime,
      originalName: `photo.${extensionForMime(check.mime)}`,
    })
    thumb = await storeThumbnail({ userId, docId: memoryId, buffer: file.buffer, mimeType: check.mime })
  } catch (err) {
    log.warn("memory upload failure", { tripId: String(itinerary._id), memoryId: String(memoryId) })
    throw statusError("Your photos are safe. Check your connection and try again.", 502)
  }

  try {
    const memory = await TripMemory.create({
      _id: memoryId,
      tripId: itinerary._id,
      ownerId: userId,
      dayId: association.dayId,
      activityId: association.activityId,
      caption: cleanCaption(caption),
      takenAt: cleanDate(takenAt),
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      thumbnailKey: thumb?.thumbnailKey || "",
      fileUrl: stored.fileUrl || "",
      thumbnailUrl: thumb?.thumbnailUrl || "",
      contentType: check.mime,
      byteSize: file.size,
      processingStatus: "ready",
      clientToken: token,
    })
    log.info("memory upload success", { tripId: String(itinerary._id), memoryId: String(memoryId) })
    notify(userId, itinerary._id, memory._id, "memory_created")
    return toPublicMemory(memory, itinerary)
  } catch (err) {
    if (err?.code === 11000 && token) {
      const existing = await TripMemory.findOne({ tripId: itinerary._id, ownerId: userId, clientToken: token })
      if (existing) return toPublicMemory(existing, itinerary)
    }
    await deleteDocumentFiles(
      { storageProvider: stored.storageProvider, storageKey: stored.storageKey, thumbnailKey: thumb?.thumbnailKey || "" },
      { strict: false },
    )
    log.warn("memory upload failure", { tripId: String(itinerary._id), memoryId: String(memoryId) })
    if (err.statusCode) throw err
    throw statusError("That photo could not be saved.", 500)
  }
}

export async function listMemories(user, tripId, { limit, cursor } = {}) {
  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  const page = Math.min(MEMORY_PAGE_MAX, Math.max(1, Number(limit) || MEMORY_PAGE_DEFAULT))
  const filter = { tripId: itinerary._id, ...memoryListFilter(itinerary, userId) }
  if (cursor) {
    const date = new Date(cursor)
    if (Number.isNaN(date.getTime())) throw statusError("Page cursor is not valid", 400)
    filter.createdAt = { $lt: date }
  }
  const [rows, total] = await Promise.all([
    TripMemory.find(filter).sort({ createdAt: -1 }).limit(page + 1),
    cursor ? Promise.resolve(null) : TripMemory.countDocuments({ tripId: itinerary._id, ...memoryListFilter(itinerary, userId) }),
  ])
  const hasMore = rows.length > page
  const pageRows = hasMore ? rows.slice(0, page) : rows
  const items = await Promise.all(pageRows.map((row) => toPublicMemory(row, itinerary)))
  const last = pageRows[pageRows.length - 1]
  return {
    items,
    nextCursor: hasMore && last?.createdAt ? new Date(last.createdAt).toISOString() : null,
    total,
  }
}

async function loadManagedMemory(user, tripId, memoryId) {
  if (!mongoose.Types.ObjectId.isValid(String(memoryId || ""))) throw statusError("Memory not found", 404)
  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  const memory = await TripMemory.findOne({ _id: memoryId, tripId: itinerary._id })
  if (!memory || !canManageMemory(memory, itinerary, userId)) throw statusError("Memory not found", 404)
  return { itinerary, memory, userId }
}

export async function updateMemory(user, tripId, memoryId, body = {}) {
  const { itinerary, memory, userId } = await loadManagedMemory(user, tripId, memoryId)
  if ("caption" in body) memory.caption = cleanCaption(body.caption)
  if ("includeInStory" in body) {
    if (typeof body.includeInStory !== "boolean") throw statusError("includeInStory must be true or false", 400)
    memory.includeInStory = body.includeInStory
  }
  if ("takenAt" in body) memory.takenAt = cleanDate(body.takenAt)
  if ("dayId" in body || "activityId" in body) {
    const association = resolveAssociation(itinerary, {
      dayId: "dayId" in body ? body.dayId : memory.dayId ? String(memory.dayId) : "",
      activityId: "activityId" in body ? body.activityId : memory.activityId ? String(memory.activityId) : "",
    })
    memory.dayId = association.dayId
    memory.activityId = association.activityId
    log.info(association.activityId ? "memory_assigned_to_place" : association.dayId ? "memory_assigned_to_day" : "memory_unassigned", {
      tripId: String(itinerary._id),
      result: "ok",
    })
  }
  await memory.save()
  notify(userId, itinerary._id, memory._id, "memory_updated")
  return toPublicMemory(memory, itinerary)
}

export async function deleteMemory(user, tripId, memoryId) {
  const { itinerary, memory, userId } = await loadManagedMemory(user, tripId, memoryId)
  const stored = {
    storageProvider: memory.storageProvider,
    storageKey: memory.storageKey,
    thumbnailKey: memory.thumbnailKey,
  }
  await memory.deleteOne()
  try {
    await deleteDocumentFiles(stored, { strict: false })
  } catch {
    log.warn("memory storage cleanup failed", { memoryId: String(memory._id) })
  }
  log.info("memory delete", { tripId: String(itinerary._id), memoryId: String(memory._id) })
  notify(userId, itinerary._id, memory._id, "memory_deleted")
}

/** Journey attachment. Does not throw; a storage hiccup must not blank the journey. */
export async function memoriesForJourney(userId, itinerary) {
  try {
    const rows = await TripMemory.find({ tripId: itinerary._id, ...memoryListFilter(itinerary, userId) })
      .sort({ createdAt: -1 })
      .limit(60)
    return Promise.all(rows.map((row) => toPublicMemory(row, itinerary)))
  } catch (err) {
    log.warn("memory journey read failed", { result: "failed", category: "read" })
    return []
  }
}

async function authorizePut(key, contentType, size) {
  try {
    return await presignMemoryPut({
      key,
      contentType,
      contentLength: size,
      expiresIn: UPLOAD_URL_TTL_SECONDS,
    })
  } catch {
    throw statusError("Photo storage is unavailable right now.", 503)
  }
}

function scheduleThumbnail(memoryId) {
  enqueue(
    QUEUE_NAMES.CLEANUP_UPLOADS,
    { memoryId: String(memoryId) },
    { name: "memory-thumbnail", jobId: `memory-thumb:${memoryId}`, attempts: 5 },
  )
    .then((job) => {
      if (job) return null
      return renderMemoryThumbnail(memoryId)
    })
    .catch(() => TripMemory.updateOne({ _id: memoryId, processingStatus: "processing" }, { processingStatus: "thumbnail_failed" }))
}

export async function createUploadIntent(user, tripId, body = {}) {
  const started = Date.now()
  if (memoryUploadMode() !== DIRECT_STORAGE_UPLOAD) {
    log.info("memory upload intent", { result: "legacy", ms: Date.now() - started })
    return { mode: LEGACY_SERVER_UPLOAD }
  }
  const meta = validateIntentMetadata(body)
  if (!meta.ok) throw statusError(meta.message, 400)

  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  if (!canAddMemory(itinerary, user, getTenantContext()?.tenantId ?? null)) {
    log.info("memory upload intent", { result: "denied", ms: Date.now() - started })
    throw statusError("You don't have permission to add memories to this trip.", 403)
  }

  const association = resolveAssociation(itinerary, { dayId: body.dayId, activityId: body.activityId })
  const existingMemory = await TripMemory.findOne({ tripId: itinerary._id, ownerId: userId, clientToken: body.clientRequestId })
  if (existingMemory) {
    return { mode: DIRECT_STORAGE_UPLOAD, memory: await toPublicMemory(existingMemory, itinerary) }
  }

  let intent = await MemoryUploadIntent.findOne({ tripId: itinerary._id, ownerId: userId, clientToken: body.clientRequestId })
  if (intent?.status === "completed") {
    const memory = await TripMemory.findById(intent.memoryId)
    if (memory) return { mode: DIRECT_STORAGE_UPLOAD, memory: await toPublicMemory(memory, itinerary) }
  }
  if (!intent || intent.status === "rejected" || intent.status === "expired") {
    const memoryId = intent?.memoryId || new mongoose.Types.ObjectId()
    const logicalKey = memoryObjectKey(itinerary._id, memoryId, "original")
    const signed = await authorizePut(logicalKey, body.contentType, meta.size)
    const fields = {
      tripId: itinerary._id,
      ownerId: userId,
      memoryId,
      clientToken: body.clientRequestId,
      storageKey: signed.storageKey,
      contentType: body.contentType,
      byteSize: meta.size,
      caption: cleanCaption(body.caption),
      dayId: association.dayId,
      activityId: association.activityId,
      takenAt: cleanDate(body.takenAt),
      status: "pending",
      expiresAt: new Date(Date.now() + UPLOAD_INTENT_TTL_MS),
    }
    if (!intent) intent = await MemoryUploadIntent.create(fields)
    else {
      Object.assign(intent, fields)
      await intent.save()
    }
    log.info("memory upload intent", { result: "authorized", ms: Date.now() - started })
    return {
      mode: DIRECT_STORAGE_UPLOAD,
      uploadId: String(intent._id),
      uploadUrl: signed.uploadUrl,
      headers: signed.headers,
      expiresIn: signed.expiresIn,
    }
  }

  if (new Date(intent.expiresAt).getTime() <= Date.now()) {
    intent.status = "expired"
    await intent.save()
    log.info("memory upload intent", { result: "expired", ms: Date.now() - started })
    throw statusError("That upload expired. Choose the photo again.", 409)
  }

  intent.caption = cleanCaption(body.caption)
  intent.dayId = association.dayId
  intent.activityId = association.activityId
  intent.takenAt = cleanDate(body.takenAt)
  await intent.save()
  const logicalKey = memoryObjectKey(itinerary._id, intent.memoryId, "original")
  const signed = await authorizePut(logicalKey, intent.contentType, intent.byteSize)
  log.info("memory upload intent", { result: "renewed", ms: Date.now() - started })
  return {
    mode: DIRECT_STORAGE_UPLOAD,
    uploadId: String(intent._id),
    uploadUrl: signed.uploadUrl,
    headers: signed.headers,
    expiresIn: signed.expiresIn,
  }
}

export async function completeUpload(user, tripId, body = {}) {
  const started = Date.now()
  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  if (!canAddMemory(itinerary, user, getTenantContext()?.tenantId ?? null)) {
    throw statusError("You don't have permission to add memories to this trip.", 403)
  }
  if (!mongoose.Types.ObjectId.isValid(String(body.uploadId || ""))) throw statusError("That upload could not be confirmed.", 400)

  const intent = await MemoryUploadIntent.findOne({ _id: body.uploadId, tripId: itinerary._id, ownerId: userId })
  if (!intent) throw statusError("That upload could not be confirmed.", 404)
  if (intent.status === "completed") {
    const memory = await TripMemory.findById(intent.memoryId)
    if (memory) return toPublicMemory(memory, itinerary)
  }
  if (intent.status !== "pending" || new Date(intent.expiresAt).getTime() <= Date.now()) {
    throw statusError("That upload expired. Choose the photo again.", 409)
  }

  let head
  let prefix
  try {
    head = await headS3Object(intent.storageKey)
    prefix = head.found ? await readS3Prefix(intent.storageKey) : null
  } catch {
    log.warn("memory upload confirm", { result: "failed", category: "storage", ms: Date.now() - started })
    throw statusError("Photo storage is unavailable right now.", 503)
  }

  const verdict = assessUploadedObject({
    declaredMime: intent.contentType,
    declaredSize: intent.byteSize,
    actualSize: head.found ? head.size : null,
    headerMime: head.contentType,
    prefix,
  })
  if (!verdict.ok) {
    intent.status = "rejected"
    await intent.save()
    if (head.found) await deleteS3(intent.storageKey, { strict: false, quiet: true })
    log.warn("memory upload confirm", { result: "rejected", category: verdict.category, ms: Date.now() - started })
    throw statusError(verdict.message, 400)
  }

  try {
    const memory = await TripMemory.create({
      _id: intent.memoryId,
      tripId: itinerary._id,
      ownerId: userId,
      dayId: intent.dayId,
      activityId: intent.activityId,
      caption: intent.caption || "",
      takenAt: intent.takenAt,
      storageProvider: "s3",
      storageKey: intent.storageKey,
      thumbnailKey: "",
      contentType: verdict.mime,
      byteSize: head.size,
      processingStatus: "processing",
      clientToken: intent.clientToken,
    })
    intent.status = "completed"
    await intent.save()
    log.info("memory upload confirm", { result: "accepted", ms: Date.now() - started })
    notify(userId, itinerary._id, memory._id, "memory_created")
    scheduleThumbnail(memory._id)
    return toPublicMemory(memory, itinerary)
  } catch (err) {
    if (err?.code === 11000) {
      const memory = await TripMemory.findOne({ tripId: itinerary._id, ownerId: userId, clientToken: intent.clientToken })
      if (memory) {
        intent.status = "completed"
        await intent.save()
        return toPublicMemory(memory, itinerary)
      }
    }
    log.warn("memory upload confirm", { result: "failed", category: "save", ms: Date.now() - started })
    throw statusError("That photo could not be saved.", 500)
  }
}

export async function sweepExpiredMemoryUploads(now = Date.now()) {
  const pending = await MemoryUploadIntent.find({ status: "pending", expiresAt: { $lte: new Date(now) } }).limit(40)
  let removed = 0
  let kept = 0
  for (const intent of pending) {
    const memoryExists = await TripMemory.exists({ storageKey: intent.storageKey })
    if (orphanDecision({ status: intent.status, expiresAt: intent.expiresAt, now, memoryExists: Boolean(memoryExists) }) !== "delete") {
      kept += 1
      continue
    }
    await deleteS3(intent.storageKey, { strict: false, quiet: true })
    intent.status = "expired"
    await intent.save()
    removed += 1
  }
  if (removed || kept) log.info("memory orphan cleanup", { result: "done", removed, kept })
  return { removed, kept }
}
