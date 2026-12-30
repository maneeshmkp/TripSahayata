import { describe, it, expect } from "vitest"
import { formatPremiumCheckoutError } from "./premiumCheckoutErrors.js"
import { isAuthSessionFailure } from "./isAuthSessionFailure.js"

describe("formatPremiumCheckoutError", () => {
  it("hides checkout closed", () => {
    expect(formatPremiumCheckoutError({ message: "Checkout closed" })).toBe(null)
  })

  it("maps trial already used", () => {
    expect(
      formatPremiumCheckoutError({
        response: { data: { code: "TRIAL_ALREADY_USED", message: "used" } },
      }),
    ).toMatch(/free trial/i)
  })

  it("keeps provider errors actionable without session language", () => {
    const text = formatPremiumCheckoutError({
      response: { data: { code: "PAYMENT_PROVIDER_ERROR", message: "upstream boom" } },
    })
    expect(text).toMatch(/payment|try again/i)
    expect(isAuthSessionFailure({ status: 502, code: "PAYMENT_PROVIDER_ERROR" })).toBe(false)
  })
})
