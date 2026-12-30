/**
 * Decide whether a failed API response should clear the client session.
 * Payment / provider / authorization failures must not look like logout.
 */
export function isAuthSessionFailure({ status, code, message } = {}) {
  if (Number(status) !== 401) return false

  const c = String(code || "")
  const AUTH_SESSION_CODES = new Set([
    "AUTHENTICATION_ERROR",
    "UNAUTHORIZED",
    "TOKEN_EXPIRED",
    "INVALID_JWT",
    "INVALID_TOKEN",
    "INVALID_TOKEN_TYPE",
    "SESSION_REVOKED",
    "NO_TOKEN",
  ])

  if (c) return AUTH_SESSION_CODES.has(c)

  const msg = typeof message === "string" ? message : ""
  return /token|session|unauthorized|unauthenticated|not authenticated|sign in|log ?in|no authentication token/i.test(
    msg,
  )
}
