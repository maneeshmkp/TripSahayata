import mongoose from "mongoose"
import { MAX_MEMORY_BYTES, MEMORY_MIME_TYPES } from "../../constants/memories.js"
import { getStorageProvider } from "../storage/index.js"
import { isS3Configured } from "../storage/s3StorageProvider.js"
import { detectImageType } from "./imageType.js"

export const DIRECT_STORAGE_UPLOAD = "DIRECT_STORAGE_UPLOAD"
export const LEGACY_SERVER_UPLOAD = "LEGACY_SERVER_UPLOAD"
export const UPLOAD_URL_TTL_SECONDS = 600
export const UPLOAD_INTENT_TTL_MS = 2 * 60 * 60 * 1000

/** Direct upload only when S3 is the active provider and credentials exist. */
export function memoryUploadMode() {
  if (getStorageProvider() === "s3" && isS3Configured()) return DIRECT_STORAGE_UPLOAD
  return LEGACY_SERVER_UPLOAD
}

export function memoryObjectKey(tripId, memoryId, part) {
  const trip = String(tripId || "")
  const id = String(memoryId || "")
  if (!mongoose.Types.ObjectId.isValid(trip) || !mongoose.Types.ObjectId.isValid(id)) {
    throw new Error("invalid memory object")
  }
  if (part !== "original" && part !== "thumbnail") throw new Error("invalid memory object")
  const name = part === "thumbnail" ? "thumbnail.jpg" : "original"
  return `trip-memories/${trip}/${id}/${name}`
}

export function validateIntentMetadata({ filename, contentType, size, clientRequestId }) {
  if (typeof filename !== "string" || !filename.trim() || filename.length > 180) {
    return { ok: false, message: "Choose a photo to upload." }
  }
  if (/[\\/\0]/.test(filename) || filename.includes("..")) {
    return { ok: false, message: "That file name cannot be used." }
  }
  if (!MEMORY_MIME_TYPES.includes(contentType)) {
    return { ok: false, message: "Use a JPEG, PNG, or WebP photo." }
  }
  const bytes = Number(size)
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > MAX_MEMORY_BYTES) {
    return { ok: false, message: "Photos must be 8 MB or smaller." }
  }
  if (typeof clientRequestId !== "string" || !/^[a-zA-Z0-9_-]{8,80}$/.test(clientRequestId)) {
    return { ok: false, message: "Upload id is not valid" }
  }
  return { ok: true, size: bytes }
}

/**
 * The stored object must match the authorization: size, declared type, and file signature.
 * A missing object is not treated as success.
 */
export function assessUploadedObject({ declaredMime, declaredSize, actualSize, headerMime, prefix }) {
  if (actualSize == null) return { ok: false, category: "missing_object", message: "That photo did not finish uploading. Try again." }
  if (actualSize !== declaredSize || actualSize > MAX_MEMORY_BYTES) {
    return { ok: false, category: "size_mismatch", message: "That photo does not match the file you selected." }
  }
  const detected = detectImageType(prefix)
  if (!detected || detected !== declaredMime) {
    return { ok: false, category: "signature_mismatch", message: "Use a JPEG, PNG, or WebP photo." }
  }
  const storedType = String(headerMime || "").split(";")[0].trim().toLowerCase()
  if (storedType && storedType !== declaredMime && storedType !== "application/octet-stream") {
    return { ok: false, category: "type_mismatch", message: "That file does not match its photo type." }
  }
  return { ok: true, mime: detected }
}

/** Never remove an object that already belongs to a saved memory. */
export function orphanDecision({ status, expiresAt, now, memoryExists }) {
  if (memoryExists) return "keep"
  if (status !== "pending") return "keep"
  const expiry = new Date(expiresAt).getTime()
  if (!Number.isFinite(expiry) || expiry > now) return "keep"
  return "delete"
}
