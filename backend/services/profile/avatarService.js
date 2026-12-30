import sharp from "sharp"
import { deleteS3, getS3SignedUrl, isS3Configured, uploadS3 } from "../storage/s3StorageProvider.js"
import {
  AVATAR_MAX_BYTES,
  AVATAR_MIME_MESSAGE,
  AVATAR_SIZE_MESSAGE,
  AVATAR_STORAGE_MESSAGE,
  avatarObjectKey,
  inspectAvatarFile,
  isOwnAvatarKey,
} from "../../utils/avatarFile.js"

export async function encodeAvatarWebp(buffer) {
  return sharp(buffer, { failOn: "error", limitInputPixels: 40_000_000 })
    .rotate()
    .resize(512, 512, { fit: "cover", position: "centre" })
    .webp({ quality: 80 })
    .toBuffer()
}

function externalAvatarUrl(value) {
  try {
    const url = new URL(String(value || ""))
    if (url.protocol !== "https:") return null
    if (url.username || url.password) return null
    if (/X-Amz-Algorithm/i.test(url.search)) return null
    return url.toString()
  } catch {
    return null
  }
}

/** Signed upload first, then an existing https OAuth picture. Never returns the storage key. */
export async function resolveDisplayAvatar(user, { sign = getS3SignedUrl } = {}) {
  const id = user?._id || user?.id
  const key = user?.avatarKey
  const uploaded = Boolean(key && isOwnAvatarKey(id, key))
  if (uploaded) {
    try {
      const signed = await sign(key, 900)
      if (typeof signed === "string" && signed.startsWith("https://")) {
        return { avatarUrl: signed, hasUploadedAvatar: true }
      }
    } catch {
      /* Fall back to the OAuth picture when signing fails. */
    }
  }
  return {
    avatarUrl: externalAvatarUrl(user?.avatarUrl),
    hasUploadedAvatar: uploaded,
  }
}

export async function saveProfileAvatar({
  user,
  buffer,
  mimeType,
  encode = encodeAvatarWebp,
  upload = uploadS3,
  remove = deleteS3,
  configured,
} = {}) {
  const userId = user?._id
  if (!userId) return { ok: false, status: 401, message: "Unauthorized" }
  const inspected = inspectAvatarFile({ buffer, mimeType })
  if (!inspected.ok) return inspected
  if (!(configured ?? isS3Configured())) {
    return { ok: false, status: 503, message: AVATAR_STORAGE_MESSAGE }
  }

  let webp
  try {
    webp = await encode(buffer)
  } catch {
    return { ok: false, status: 400, message: AVATAR_MIME_MESSAGE }
  }
  if (!webp?.length || webp.length > AVATAR_MAX_BYTES) {
    return { ok: false, status: 400, message: AVATAR_SIZE_MESSAGE }
  }

  const logicalKey = avatarObjectKey(userId)
  let stored
  try {
    stored = await upload({ buffer: webp, key: logicalKey, contentType: "image/webp" })
  } catch {
    return { ok: false, status: 503, message: AVATAR_STORAGE_MESSAGE }
  }
  const storageKey = stored?.storageKey
  if (!isOwnAvatarKey(userId, storageKey)) {
    return { ok: false, status: 500, message: AVATAR_STORAGE_MESSAGE }
  }

  const previous = user.avatarKey || null
  user.avatarKey = storageKey
  try {
    await user.save()
  } catch {
    user.avatarKey = previous
    try {
      await remove(storageKey)
    } catch {
      /* The new object is unused if the profile did not save. */
    }
    return { ok: false, status: 503, message: AVATAR_STORAGE_MESSAGE }
  }

  if (previous && previous !== storageKey && isOwnAvatarKey(userId, previous)) {
    try {
      await remove(previous)
    } catch {
      /* The new photo is already saved. An old object can be cleaned up later. */
    }
  }
  return { ok: true }
}

export async function removeProfileAvatar({ user, remove = deleteS3 } = {}) {
  const userId = user?._id
  if (!userId) return { ok: false, status: 401, message: "Unauthorized" }
  const key = user.avatarKey
  if (!key) return { ok: true }
  if (!isOwnAvatarKey(userId, key)) {
    return { ok: false, status: 403, message: "Forbidden" }
  }
  try {
    await remove(key)
  } catch {
    return { ok: false, status: 503, message: AVATAR_STORAGE_MESSAGE }
  }
  user.avatarKey = null
  await user.save()
  return { ok: true }
}
