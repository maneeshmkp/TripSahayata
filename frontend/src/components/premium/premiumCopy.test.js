import { describe, it, expect } from "vitest"
import {
  PREMIUM_BENEFITS,
  FALLBACK_PLANS,
  formatInrFromPaise,
  sortPlansForPricingGrid,
  planShortName,
} from "./premiumCopy.js"
import { isRecommendedPlan, assertCheckoutAmountSafe } from "../../utils/premiumPlanUi.js"

describe("Premium pricing UI helpers", () => {
  it("exposes three fallback plans with catalog amounts", () => {
    expect(FALLBACK_PLANS).toHaveLength(3)
    expect(FALLBACK_PLANS.map((p) => p.amount).sort((a, b) => a - b)).toEqual([
      79900, 129900, 199900,
    ])
  })

  it("marks annual as recommended", () => {
    const annual = FALLBACK_PLANS.find((p) => p.code === "premium_annual")
    expect(isRecommendedPlan(annual)).toBe(true)
    expect(annual.recommended).toBe(true)
  })

  it("formats INR from paise", () => {
    expect(formatInrFromPaise(199900)).toMatch(/1,999/)
    expect(formatInrFromPaise(79900)).toMatch(/799/)
  })

  it("orders pricing grid quarterly → half → annual", () => {
    const sorted = sortPlansForPricingGrid(FALLBACK_PLANS)
    expect(sorted.map((p) => p.planKey)).toEqual(["quarterly", "half_yearly", "annual"])
  })

  it("lists truthful benefit topics", () => {
    const ids = PREMIUM_BENEFITS.map((b) => b.id)
    expect(ids).toContain("plan")
    expect(ids).toContain("docs")
    expect(ids).toContain("expense")
    expect(ids).toContain("ai")
    expect(ids).not.toContain("train-realtime")
  })

  it("plan short names", () => {
    expect(planShortName({ planKey: "annual" })).toBe("Annual")
    expect(planShortName({ code: "premium_quarterly" })).toBe("Quarterly")
  })

  it("allows coupon-discounted checkout amounts under catalog", () => {
    expect(assertCheckoutAmountSafe(179900, { catalogAmount: 199900 })).toBe(true)
    expect(assertCheckoutAmountSafe(500, { catalogAmount: 199900 })).toBe(false)
    expect(assertCheckoutAmountSafe(250000, { catalogAmount: 199900 })).toBe(false)
  })
})
