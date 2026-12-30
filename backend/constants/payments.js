/**
 * Payment domain constants — statuses, products, providers.
 * Amounts are authoritative on the server (minor units, e.g. paise for INR).
 */
export const PAYMENT_STATUSES = Object.freeze({
  PENDING: "pending",
  CREATED: "created",
  PROCESSING: "processing",
  SUCCEEDED: "succeeded",
  FAILED: "failed",
  CANCELLED: "cancelled",
  REFUNDED: "refunded",
})

export const PAYMENT_STATUS_IDS = Object.freeze(Object.values(PAYMENT_STATUSES))

/**
 * Allowed status transitions. Invalid transitions must be rejected.
 * Retries after failure create a new Payment — never mutate failed → succeeded.
 */
export const PAYMENT_TRANSITIONS = Object.freeze({
  [PAYMENT_STATUSES.PENDING]: [
    PAYMENT_STATUSES.CREATED,
    PAYMENT_STATUSES.CANCELLED,
    PAYMENT_STATUSES.FAILED,
  ],
  [PAYMENT_STATUSES.CREATED]: [
    PAYMENT_STATUSES.PROCESSING,
    PAYMENT_STATUSES.CANCELLED,
    PAYMENT_STATUSES.FAILED,
    PAYMENT_STATUSES.SUCCEEDED,
  ],
  [PAYMENT_STATUSES.PROCESSING]: [
    PAYMENT_STATUSES.SUCCEEDED,
    PAYMENT_STATUSES.FAILED,
    PAYMENT_STATUSES.CANCELLED,
  ],
  [PAYMENT_STATUSES.SUCCEEDED]: [PAYMENT_STATUSES.REFUNDED],
  [PAYMENT_STATUSES.FAILED]: [],
  [PAYMENT_STATUSES.CANCELLED]: [],
  [PAYMENT_STATUSES.REFUNDED]: [],
})

export const PAYMENT_PROVIDERS = Object.freeze({
  STUB: "stub",
  RAZORPAY: "razorpay",
})

export const PAYMENT_PROVIDER_IDS = Object.freeze(Object.values(PAYMENT_PROVIDERS))

/** Capability / product codes for entitlements (not the same as Tenant.plan enum). */
export const ENTITLEMENT_CAPABILITIES = Object.freeze({
  PREMIUM: "premium",
})

export const ENTITLEMENT_STATUSES = Object.freeze({
  ACTIVE: "active",
  CANCELLED: "cancelled",
  EXPIRED: "expired",
  REVOKED: "revoked",
})

/**
 * Server-side product catalog. Clients must not invent amounts.
 * mapsToTenantPlan: on success, Tenant.plan may be upgraded (never downgraded).
 * durationMonths: when set, entitlement expires after calendar months from activation/extension.
 */
export const PAYMENT_PRODUCTS = Object.freeze({
  /** Legacy one-time (kept for backward compatibility) */
  premium: Object.freeze({
    code: "premium",
    name: "TravelPlan Premium",
    description: "Premium entitlement for advanced travel planning capabilities",
    amount: 49900,
    currency: "INR",
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    mapsToTenantPlan: "pro",
    durationMonths: null,
    userFacing: false,
  }),
  premium_quarterly: Object.freeze({
    code: "premium_quarterly",
    name: "TravelPlan Premium — Quarterly",
    description: "3 months of TravelPlan Premium",
    amount: 79900,
    currency: "INR",
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    mapsToTenantPlan: "pro",
    durationMonths: 3,
    userFacing: true,
    billingLabel: "every 3 months",
  }),
  premium_half_yearly: Object.freeze({
    code: "premium_half_yearly",
    name: "TravelPlan Premium — Half-Yearly",
    description: "6 months of TravelPlan Premium",
    amount: 129900,
    currency: "INR",
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    mapsToTenantPlan: "pro",
    durationMonths: 6,
    userFacing: true,
    billingLabel: "every 6 months",
  }),
  premium_annual: Object.freeze({
    code: "premium_annual",
    name: "TravelPlan Premium — Annual",
    description: "12 months of TravelPlan Premium",
    amount: 199900,
    currency: "INR",
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    mapsToTenantPlan: "pro",
    durationMonths: 12,
    userFacing: true,
    billingLabel: "every year",
  }),
})

export function getPaymentProduct(code) {
  return PAYMENT_PRODUCTS[String(code || "").toLowerCase()] || null
}

export function listPaymentProducts({ userFacingOnly = false } = {}) {
  return Object.values(PAYMENT_PRODUCTS)
    .filter((p) => (userFacingOnly ? p.userFacing : true))
    .map((p) => ({
      code: p.code,
      name: p.name,
      description: p.description,
      amount: p.amount,
      currency: p.currency,
      capability: p.capability,
      durationMonths: p.durationMonths ?? null,
      billingLabel: p.billingLabel || null,
      userFacing: Boolean(p.userFacing),
    }))
}

/** Map short plan keys used by UI → payment product codes */
export const PREMIUM_PLAN_ALIASES = Object.freeze({
  quarterly: "premium_quarterly",
  half_yearly: "premium_half_yearly",
  annual: "premium_annual",
  premium_quarterly: "premium_quarterly",
  premium_half_yearly: "premium_half_yearly",
  premium_annual: "premium_annual",
})

export function resolvePremiumProductCode(planKey) {
  const key = String(planKey || "").trim().toLowerCase()
  return PREMIUM_PLAN_ALIASES[key] || null
}
