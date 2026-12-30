import { isAuthSessionFailure } from "./isAuthSessionFailure"

/** Read the user object from GET /auth/me. */
export function currentUserFromMeResponse(data) {
  return data?.user ?? data?.data?.user ?? data?.data ?? null
}

/**
 * Clear the stored session only for a confirmed 401 auth failure.
 * Timeouts, network errors, and 5xx responses keep the token.
 * GET /auth/me already runs through the API client, which refreshes once
 * before this decision. A database error labeled 401 INVALID_JWT still
 * looks like an auth failure here; the middleware has to send a non-401
 * for that case before the client can tell them apart.
 */
export function shouldClearSessionAfterCurrentUserError(error) {
  const data = error?.response?.data || {}
  return isAuthSessionFailure({
    status: error?.response?.status,
    code: data.code,
    message: typeof data.message === "string" ? data.message : "",
  })
}
