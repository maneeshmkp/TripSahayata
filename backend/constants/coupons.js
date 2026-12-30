/**
 * Server-authoritative Premium coupon catalog.
 * Clients may suggest a code; only the server computes the final payable amount.
 */
export const COUPON_DISCOUNT_TYPES = Object.freeze({
  FLAT: "flat",
  PERCENT: "percent",
})

/**
 * Seed coupons for TravelPlan Premium one-time checkout.
 * Amounts are in paise. percent values are whole percents (20 = 20%).
 */
export const PREMIUM_COUPONS = Object.freeze({
  TRAVEL200: Object.freeze({
    code: "TRAVEL200",
    description: "₹200 off Annual Premium",
    discountType: COUPON_DISCOUNT_TYPES.FLAT,
    discountValue: 20000,
    maxDiscountPaise: 20000,
    applicablePlans: Object.freeze(["premium_annual"]),
    active: true,
    expiresAt: null,
    maxRedemptionsPerUser: 1,
    recommended: true,
    recommendedLabel: "₹200 OFF",
    recommendedBlurb: "Extra ₹200 off when billed annually.",
  }),
  SAVE10: Object.freeze({
    code: "SAVE10",
    description: "10% off any Premium plan",
    discountType: COUPON_DISCOUNT_TYPES.PERCENT,
    discountValue: 10,
    maxDiscountPaise: 50000,
    applicablePlans: Object.freeze([
      "premium_quarterly",
      "premium_half_yearly",
      "premium_annual",
    ]),
    active: true,
    expiresAt: null,
    maxRedemptionsPerUser: 3,
    recommended: false,
    recommendedLabel: null,
    recommendedBlurb: null,
  }),
  GOPREMIUM: Object.freeze({
    code: "GOPREMIUM",
    description: "20% off Annual Premium",
    discountType: COUPON_DISCOUNT_TYPES.PERCENT,
    discountValue: 20,
    maxDiscountPaise: 80000,
    applicablePlans: Object.freeze(["premium_annual"]),
    active: true,
    expiresAt: null,
    maxRedemptionsPerUser: 1,
    recommended: true,
    recommendedLabel: "20% OFF",
    recommendedBlurb: "Extra 20% off when billed annually.",
  }),
})

export function getCouponDefinition(code) {
  const key = String(code || "")
    .trim()
    .toUpperCase()
  return PREMIUM_COUPONS[key] || null
}

export function listRecommendedCoupons(planCode) {
  return Object.values(PREMIUM_COUPONS).filter(
    (c) =>
      c.active &&
      c.recommended &&
      (!planCode || c.applicablePlans.includes(planCode)),
  )
}
