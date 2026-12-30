import { describe, it, expect } from "vitest"
import { formatSubscriptionCheckoutError } from "./subscriptionCheckoutErrors.js"

describe("formatSubscriptionCheckoutError", () => {
  it("does not treat checkout dismiss as an error", () => {
    expect(formatSubscriptionCheckoutError({ message: "Checkout closed" })).toBe(null)
  })

  it("maps provider errors safely", () => {
    expect(
      formatSubscriptionCheckoutError({
        response: { data: { code: "PAYMENT_PROVIDER_ERROR", message: "Invalid argument for period passed" } },
      }),
    ).toBe("Unable to initialize Razorpay subscription. Please try again.")
  })

  it("exposes provider detail in development", () => {
    expect(
      formatSubscriptionCheckoutError(
        {
          response: {
            data: { code: "PAYMENT_PROVIDER_ERROR", message: "Invalid argument for period passed" },
          },
        },
        { isDev: true },
      ),
    ).toContain("Invalid argument for period passed")
  })

  it("maps INVALID_PLAN_CONFIGURATION", () => {
    expect(
      formatSubscriptionCheckoutError({
        response: { data: { code: "INVALID_PLAN_CONFIGURATION", message: "bad period" } },
      }),
    ).toMatch(/plan configuration is invalid/i)
  })
})
