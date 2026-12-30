/**
 * Shared HMAC secret for document links, calendar tokens, and agent previews.
 * Production must not fall back to a value that is in source control.
 */
export function resolveSigningSecret(names, devFallback) {
  for (const name of names) {
    const value = String(process.env[name] || "").trim()
    if (value) return value
  }
  if (process.env.NODE_ENV === "production") {
    const err = new Error("A signing secret is required in production")
    err.code = "SIGNING_SECRET_MISSING"
    err.statusCode = 500
    throw err
  }
  return devFallback
}
