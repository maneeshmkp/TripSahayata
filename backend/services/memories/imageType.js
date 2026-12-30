import { MAX_MEMORY_BYTES, MEMORY_MIME_TYPES } from "../../constants/memories.js"

export function detectImageType(buffer) {
  if (!buffer || buffer.length < 12) return null
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg"
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png"
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp"
  return null
}

export function extensionForMime(mime) {
  if (mime === "image/png") return "png"
  if (mime === "image/webp") return "webp"
  return "jpg"
}

/**
 * Trust the bytes, not the browser-supplied type or the filename.
 * @returns {{ ok: true, mime: string } | { ok: false, message: string }}
 */
export function validateMemoryImage({ buffer, declaredMime, size }) {
  const bytes = Number(size ?? buffer?.length ?? 0)
  if (!buffer || bytes <= 0) return { ok: false, message: "Choose a photo to upload." }
  if (bytes > MAX_MEMORY_BYTES) return { ok: false, message: "Photos must be 8 MB or smaller." }
  const detected = detectImageType(buffer)
  if (!detected || !MEMORY_MIME_TYPES.includes(detected)) {
    return { ok: false, message: "Use a JPEG, PNG, or WebP photo." }
  }
  if (declaredMime && MEMORY_MIME_TYPES.includes(declaredMime) && declaredMime !== detected) {
    return { ok: false, message: "That file does not match its photo type." }
  }
  return { ok: true, mime: detected }
}
