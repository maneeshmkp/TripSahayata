export const AVATAR_MAX_BYTES = 5 * 1024 * 1024

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"])

export function validateAvatarFile(file) {
  if (!file || !ALLOWED.has(String(file.type || "").toLowerCase())) {
    return "Please upload a JPG, PNG, or WebP image."
  }
  if (file.size > AVATAR_MAX_BYTES) return "Image must be 5 MB or smaller."
  return ""
}
