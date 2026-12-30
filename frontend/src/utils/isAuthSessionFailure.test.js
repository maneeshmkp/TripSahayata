import { describe, it, expect } from "vitest"
import { isAuthSessionFailure } from "./isAuthSessionFailure.js"

describe("isAuthSessionFailure", () => {
  it("does not clear auth for non-401 responses", () => {
    expect(isAuthSessionFailure({ status: 503, code: "PAYMENT_PROVIDER_NOT_CONFIGURED" })).toBe(
      false,
    )
    expect(isAuthSessionFailure({ status: 403, code: "AUTHORIZATION_ERROR" })).toBe(false)
    expect(isAuthSessionFailure({ status: 400, code: "VALIDATION_ERROR" })).toBe(false)
    expect(isAuthSessionFailure({ status: 502, code: "PAYMENT_PROVIDER_ERROR" })).toBe(false)
  })

  it("does not clear auth for provider 401-shaped payment errors", () => {
    expect(
      isAuthSessionFailure({
        status: 401,
        code: "PAYMENT_PROVIDER_ERROR",
        message: "Authentication failed",
      }),
    ).toBe(false)
  })

  it("clears auth only for genuine auth codes", () => {
    expect(isAuthSessionFailure({ status: 401, code: "TOKEN_EXPIRED" })).toBe(true)
    expect(isAuthSessionFailure({ status: 401, code: "NO_TOKEN" })).toBe(true)
    expect(isAuthSessionFailure({ status: 401, code: "AUTHENTICATION_ERROR" })).toBe(true)
    expect(
      isAuthSessionFailure({ status: 401, message: "No authentication token found" }),
    ).toBe(true)
  })
})
