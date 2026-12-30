import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { currentUserFromMeResponse, shouldClearSessionAfterCurrentUserError } from "./currentUserSession"

const authContext = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../context/AuthContext.jsx"), "utf8")

describe("current user session", () => {
  it("reads a successful /auth/me user", () => {
    expect(currentUserFromMeResponse({ success: true, user: { id: "1", name: "A" } })).toEqual({ id: "1", name: "A" })
    expect(currentUserFromMeResponse({ data: { user: { id: "2" } } })).toEqual({ id: "2" })
    expect(currentUserFromMeResponse({ data: { id: "3" } })).toEqual({ id: "3" })
    expect(currentUserFromMeResponse({})).toBeNull()
  })

  it("clears the session for a confirmed invalid or expired token", () => {
    expect(
      shouldClearSessionAfterCurrentUserError({
        response: { status: 401, data: { code: "TOKEN_EXPIRED", message: "Access token expired" } },
      }),
    ).toBe(true)
    expect(
      shouldClearSessionAfterCurrentUserError({
        response: { status: 401, data: { code: "INVALID_JWT", message: "invalid signature" } },
      }),
    ).toBe(true)
    expect(
      shouldClearSessionAfterCurrentUserError({
        response: { status: 401, data: { code: "SESSION_REVOKED", message: "Session revoked or expired" } },
      }),
    ).toBe(true)
    expect(
      shouldClearSessionAfterCurrentUserError({
        response: { status: 401, data: { message: "Invalid or expired token" } },
      }),
    ).toBe(true)
  })

  it("keeps the session on a network error or timeout", () => {
    expect(shouldClearSessionAfterCurrentUserError({ code: "ECONNABORTED", message: "timeout of 15000ms exceeded" })).toBe(
      false,
    )
    expect(shouldClearSessionAfterCurrentUserError({ message: "Network Error" })).toBe(false)
    expect(shouldClearSessionAfterCurrentUserError({})).toBe(false)
  })

  it("keeps the session on an HTTP 5xx response", () => {
    expect(
      shouldClearSessionAfterCurrentUserError({
        response: { status: 500, data: { message: "Server error" } },
      }),
    ).toBe(false)
    expect(
      shouldClearSessionAfterCurrentUserError({
        response: { status: 502, data: { message: "Bad gateway" } },
      }),
    ).toBe(false)
    expect(
      shouldClearSessionAfterCurrentUserError({
        response: { status: 503, data: { code: "AUTH_DEPENDENCY_UNAVAILABLE", message: "Authentication could not be checked" } },
      }),
    ).toBe(false)
  })

  it("wires the create-session check into the current-user catch", () => {
    expect(authContext).toContain("shouldClearSessionAfterCurrentUserError(error)")
    expect(authContext).toContain("currentUserFromMeResponse(res.data)")
    expect(authContext).not.toContain(".catch(() => {")
  })
})
