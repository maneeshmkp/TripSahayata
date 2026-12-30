import crypto from "node:crypto"

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024
export const AVATAR_MIME_MESSAGE = "Please upload a JPG, PNG, or WebP image."
export const AVATAR_SIZE_MESSAGE = "Image must be 5 MB or smaller."
export const AVATAR_STORAGE_MESSAGE = "We couldn't update your profile photo. Please try again."

const CLAIMED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"])

export function detectImageMime(buffer) {
  if (!buffer || buffer.length < 12) return null
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg"
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png"
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp"
  return null
}

export function inspectAvatarFile({ buffer, mimeType, size } = {}) {
  const bytes = size ?? buffer?.length ?? 0
  if (!bytes) return { ok: false, status: 400, message: AVATAR_MIME_MESSAGE }
  if (bytes > AVATAR_MAX_BYTES) return { ok: false, status: 400, message: AVATAR_SIZE_MESSAGE }
  const detected = detectImageMime(buffer)
  const claimed = String(mimeType || "").toLowerCase()
  if (!detected || !CLAIMED_TYPES.has(claimed)) {
    return { ok: false, status: 400, message: AVATAR_MIME_MESSAGE }
  }
  const claimedNormalized = claimed === "image/jpg" ? "image/jpeg" : claimed
  if (claimedNormalized !== detected) {
    return { ok: false, status: 400, message: AVATAR_MIME_MESSAGE }
  }
  return { ok: true, mime: detected }
}

export function avatarObjectKey(userId) {
  const id = String(userId || "").trim()
  if (!/^[a-f0-9]{24}$/i.test(id)) {
    const error = new Error("Invalid user")
    error.status = 400
    throw error
  }
  return `profile-avatars/${id}/${crypto.randomUUID()}.webp`
}

/** True only for this user's generated avatar object, including an optional storage prefix. */
export function isOwnAvatarKey(userId, key) {
  const id = String(userId || "")
  const value = String(key || "")
  if (!/^[a-f0-9]{24}$/i.test(id)) return false
  if (!value || value.includes("..") || value.includes("\\") || value.includes("\0")) return false
  const suffix = `profile-avatars/${id}/`
  const index = value.lastIndexOf(suffix)
  if (index < 0) return false
  const rest = value.slice(index + suffix.length)
  return /^[0-9a-f-]{36}\.webp$/i.test(rest)
}
