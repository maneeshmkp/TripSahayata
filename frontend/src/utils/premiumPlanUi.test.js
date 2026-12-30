import { describe, it, expect } from "vitest"
import {
  EXPECTED_PLAN_AMOUNTS,
  planDisplayName,
  isRecommendedPlan,
  assertCheckoutAmountSafe,
  cancellationBannerCopy,
  failureBannerCopy,
  PREMIUM_UI_STATES,
} from "./premiumPlanUi.js"
import { formatPremiumCheckoutError } from "./premiumCheckoutErrors.js"

describe("Premium plan UI helpers", () => {
  it("exposes exact catalog amounts", () => {
    expect(EXPECTED_PLAN_AMOUNTS.premium_quarterly).toBe(79900)
    expect(EXPECTED_PLAN_AMOUNTS.premium_half_yearly).toBe(129900)
    expect(EXPECTED_PLAN_AMOUNTS.premium_annual).toBe(199900)
  })

  it("marks Annual as recommended", () => {
    expect(isRecommendedPlan({ code: "premium_annual", planKey: "annual" })).toBe(true)
    expect(isRecommendedPlan({ code: "premium_quarterly", planKey: "quarterly" })).toBe(false)
  })

  it("formats plan display names", () => {
    expect(planDisplayName({ planKey: "quarterly" })).toBe("Quarterly")
    expect(planDisplayName({ planKey: "half_yearly" })).toBe("Half-Yearly")
    expect(planDisplayName({ planKey: "annual" })).toBe("Annual")
  })

  it("rejects ₹5 / ₹1 mandate amounts for checkout safety", () => {
    expect(assertCheckoutAmountSafe(500)).toBe(false)
    expect(assertCheckoutAmountSafe(100)).toBe(false)
    expect(assertCheckoutAmountSafe(199900)).toBe(true)
  })

  it("builds UPI vs Other Options Razorpay method configs", async () => {
    const { buildRazorpayMethodOptions } = await import("./premiumPlanUi.js")
    const upi = buildRazorpayMethodOptions("upi", "rzp_live_abc")
    expect(upi.method).toBe("upi")
    expect(upi.config.display.sequence[0]).toBe("block.upi")
    const other = buildRazorpayMethodOptions("other", "rzp_live_abc")
    expect(other.method).toBe("card")
    expect(other.config.display.blocks.other.instruments.some((i) => i.method === "netbanking")).toBe(
      true,
    )
  })

  it("uses closed-window cancellation copy", () => {
    expect(cancellationBannerCopy()).toMatch(/closed/i)
    expect(failureBannerCopy()).toMatch(/No Premium access/i)
  })

  it("defines required payment UI states", () => {
    expect(PREMIUM_UI_STATES.PLAN_SELECTED).toBe("PLAN_SELECTED")
    expect(PREMIUM_UI_STATES.CHECKOUT_LOADING).toBe("CHECKOUT_LOADING")
    expect(PREMIUM_UI_STATES.PAYMENT_CANCELLED).toBe("PAYMENT_CANCELLED")
  })
})

describe("formatPremiumCheckoutError for premium UX", () => {
  it("hides checkout closed so UI can show cancelled state", () => {
    expect(formatPremiumCheckoutError({ message: "Checkout closed" })).toBe(null)
  })

  it("maps stale checkout without session-logout wording", () => {
    expect(
      formatPremiumCheckoutError({
        response: { data: { code: "CHECKOUT_SESSION_STALE", message: "stale" } },
      }),
    ).toMatch(/expired|try again/i)
  })

  it("detects Razorpay test keys and builds method configs", async () => {
    const { isRazorpayTestKey, buildRazorpayDisplayConfig, buildRazorpayMethodOptions } =
      await import("./premiumPlanUi.js")
    expect(isRazorpayTestKey("rzp_test_abc")).toBe(true)
    expect(isRazorpayTestKey("rzp_live_abc")).toBe(false)
    expect(buildRazorpayDisplayConfig("rzp_test_abc")?.display).toBeTruthy()
    expect(buildRazorpayMethodOptions("upi", "rzp_test_abc").method).toBe("upi")
  })
})
