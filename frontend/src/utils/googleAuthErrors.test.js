import { describe, it, expect } from "vitest"
import { formatGoogleAuthError } from "../utils/googleAuthErrors.js"

describe("formatGoogleAuthError", () => {
  it("maps cancelled", () => {
    expect(formatGoogleAuthError({ code: "GOOGLE_CANCELLED" })).toMatch(/cancelled/i)
  })

  it("maps not configured", () => {
    expect(
      formatGoogleAuthError({
        response: { data: { code: "GOOGLE_AUTH_NOT_CONFIGURED", message: "x" } },
      }),
    ).toMatch(/not configured/i)
  })

  it("uses safe API message", () => {
    expect(
      formatGoogleAuthError({
        response: { data: { message: "Google sign-in failed. Please try again." } },
      }),
    ).toMatch(/try again/i)
  })

  it("falls back for unknown", () => {
    expect(formatGoogleAuthError({})).toMatch(/Google sign-in failed|Unable to sign in/i)
  })
})
