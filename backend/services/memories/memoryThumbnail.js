import sharp from "sharp"
import TripMemory from "../../models/TripMemory.js"
import logger from "../../logger/index.js"
import { downloadS3, uploadS3 } from "../storage/s3StorageProvider.js"
import { publishAsync, DOMAIN_EVENTS } from "../../events/index.js"
import { memoryObjectKey } from "./memoryUploadRules.js"

const log = logger.child({ domain: "memory" })

/** Longest side of a gallery thumbnail. The stored original is never resized. */
export const MEMORY_THUMB_MAX = 640

/**
 * Builds a separate JPEG thumbnail. The input buffer is not modified.
 * @param {Buffer} original
 */
export async function renderThumbnailBuffer(original) {
  return sharp(original)
    .rotate()
    .resize(MEMORY_THUMB_MAX, MEMORY_THUMB_MAX, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer()
}

async function markThumbnail(memoryId, status) {
  const memory = await TripMemory.findById(memoryId)
  if (!memory || memory.processingStatus === "ready") return null
  memory.processingStatus = status
  await memory.save()
  publishAsync(
    DOMAIN_EVENTS.TRIP_UPDATED,
    {
      userId: String(memory.ownerId),
      tripId: String(memory.tripId),
      id: String(memory.tripId),
      memoryId: String(memory._id),
      change: status === "ready" ? "memory_ready" : "memory_thumbnail_failed",
      skipEventNotification: true,
    },
    { source: "memoryThumbnail", userId: String(memory.ownerId), dedupeKey: `memory:thumb:${memory._id}:${status}` },
  )
  return memory
}

/** Worker path. Downloads the private original, writes a small thumbnail, and does not log object locations. */
export async function renderMemoryThumbnail(memoryId) {
  const started = Date.now()
  const memory = await TripMemory.findById(memoryId)
  if (!memory) return { result: "missing" }
  if (memory.thumbnailKey && memory.processingStatus === "ready") return { result: "ready" }
  if (memory.storageProvider !== "s3") return { result: "skipped" }

  const original = await downloadS3(memory.storageKey)
  const thumb = await sharp(original).rotate().resize(640, 640, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()
  const logicalKey = memoryObjectKey(memory.tripId, memory._id, "thumbnail")
  const stored = await uploadS3({ buffer: thumb, key: logicalKey, contentType: "image/jpeg", quiet: true })
  memory.thumbnailKey = stored.storageKey
  memory.processingStatus = "ready"
  await memory.save()
  publishAsync(
    DOMAIN_EVENTS.TRIP_UPDATED,
    {
      userId: String(memory.ownerId),
      tripId: String(memory.tripId),
      id: String(memory.tripId),
      memoryId: String(memory._id),
      change: "memory_ready",
      skipEventNotification: true,
    },
    { source: "memoryThumbnail", userId: String(memory.ownerId), dedupeKey: `memory:thumb:${memory._id}:ready` },
  )
  log.info("memory thumbnail success", { result: "ready", ms: Date.now() - started })
  return { result: "ready" }
}

export async function processMemoryThumbnailJob(job) {
  const memoryId = job?.data?.memoryId
  if (!memoryId) return { result: "ignored" }
  try {
    return await renderMemoryThumbnail(memoryId)
  } catch (err) {
    const attempts = job?.opts?.attempts ?? 5
    const made = job?.attemptsMade ?? 1
    log.warn("memory thumbnail failure", { result: "failed", category: "processing", attempt: made, ms: 0 })
    if (made >= attempts) await markThumbnail(memoryId, "thumbnail_failed")
    throw err
  }
}
