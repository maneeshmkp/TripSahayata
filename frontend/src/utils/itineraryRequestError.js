const UNSAFE =
  /mongodb(\+srv)?:\/\/|mongodb\.net|getaddrinfo|\b(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ESOCKETTIMEDOUT)\b|bearer\s+[a-z0-9._~+/-]{8,}|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}|password\s*[:=]|secret\s*[:=]|api[_-]?key\s*[:=]|\bat\s+\S+\s+\(/i

/** A short user-facing sentence. Empty when the text could leak internals. */
export function publicErrorText(value, max = 240) {
  if (typeof value !== "string") return ""
  const text = value.replace(/\s+/g, " ").trim()
  if (!text || text.length > max) return ""
  if (text.startsWith("{") || text.startsWith("[")) return ""
  if (UNSAFE.test(text)) return ""
  return text
}

function dayPrefix(path) {
  const match = String(path || "").match(/days\[(\d+)\]|days\.(\d+)/)
  if (!match) return ""
  const index = Number(match[1] ?? match[2])
  if (!Number.isInteger(index) || index < 0 || index > 30) return ""
  return `Day ${index + 1}: `
}

function firstDetail(details) {
  if (!Array.isArray(details)) return ""
  for (const item of details) {
    const msg = publicErrorText(item?.msg || item?.message)
    if (!msg) continue
    const prefix = dayPrefix(item?.path || item?.param)
    return prefix && !/^day\s+\d+/i.test(msg) ? `${prefix}${msg}` : msg
  }
  return ""
}

/**
 * Message for a failed itinerary create or quick edit.
 * Prefers a validation field detail, then `message`, then `error`.
 * Never returns a stack, token, or connection string.
 */
export function itineraryRequestErrorMessage(error, fallback) {
  const safeFallback = publicErrorText(fallback, 180) || "Could not save changes"
  if (!error || typeof error !== "object") return safeFallback

  if (!error.response) {
    if (error.code === "ECONNABORTED" || /timeout/i.test(String(error.message || ""))) {
      return "Request timed out. Please check your connection and try again."
    }
    return "Network error. Please check your connection."
  }

  const status = Number(error.response.status)
  const data = error.response.data && typeof error.response.data === "object" ? error.response.data : {}

  if (status >= 500) {
    const serverText = publicErrorText(data.message) || publicErrorText(data.error)
    if (serverText && !/server error/i.test(serverText)) return serverText
    return "Server error. Please try again later."
  }

  const detail = firstDetail(data.details)
  if (detail) return detail
  const message = publicErrorText(data.message)
  if (message) return message
  const errText = publicErrorText(data.error)
  if (errText) return errText
  return safeFallback
}
