/**
 * Recurring subscription plans (amounts in paise).
 * Production plans always available for catalog; checkout is admin-gated in this phase.
 */
export const SUBSCRIPTION_STATUSES = Object.freeze({
  CREATED: "created",
  TRIALING: "trialing",
  ACTIVE: "active",
  PAST_DUE: "past_due",
  CANCELLED: "cancelled",
  COMPLETED: "completed",
  FAILED: "failed",
})

export const SUBSCRIPTION_STATUS_IDS = Object.freeze(Object.values(SUBSCRIPTION_STATUSES))

export const SUBSCRIPTION_TRANSITIONS = Object.freeze({
  [SUBSCRIPTION_STATUSES.CREATED]: [
    SUBSCRIPTION_STATUSES.TRIALING,
    SUBSCRIPTION_STATUSES.ACTIVE,
    SUBSCRIPTION_STATUSES.CANCELLED,
    SUBSCRIPTION_STATUSES.FAILED,
  ],
  [SUBSCRIPTION_STATUSES.TRIALING]: [
    SUBSCRIPTION_STATUSES.ACTIVE,
    SUBSCRIPTION_STATUSES.CANCELLED,
    SUBSCRIPTION_STATUSES.PAST_DUE,
    SUBSCRIPTION_STATUSES.FAILED,
  ],
  [SUBSCRIPTION_STATUSES.ACTIVE]: [
    SUBSCRIPTION_STATUSES.PAST_DUE,
    SUBSCRIPTION_STATUSES.CANCELLED,
    SUBSCRIPTION_STATUSES.COMPLETED,
    SUBSCRIPTION_STATUSES.FAILED,
  ],
  [SUBSCRIPTION_STATUSES.PAST_DUE]: [
    SUBSCRIPTION_STATUSES.ACTIVE,
    SUBSCRIPTION_STATUSES.CANCELLED,
    SUBSCRIPTION_STATUSES.FAILED,
  ],
  [SUBSCRIPTION_STATUSES.CANCELLED]: [],
  [SUBSCRIPTION_STATUSES.COMPLETED]: [],
  [SUBSCRIPTION_STATUSES.FAILED]: [],
})

export const TRIAL_DAYS = 3

/**
 * Local plan catalog. amount is minor units (paise).
 * razorpayPeriod/interval map to Razorpay Plans API.
 */
export const SUBSCRIPTION_PLANS = Object.freeze({
  quarterly: Object.freeze({
    code: "quarterly",
    name: "TravelPlan Premium — Quarterly",
    description: "3 months Premium with 3-day free trial",
    amount: 79900,
    currency: "INR",
    billingInterval: "month",
    billingIntervalCount: 3,
    trialDays: TRIAL_DAYS,
    totalCount: 40, // ~10 years of quarterly cycles max; cancel anytime
    testOnly: false,
    // Razorpay Plans API accepts: daily | weekly | monthly | yearly (NOT "quarterly")
    razorpayPeriod: "monthly",
    razorpayInterval: 3,
  }),
  half_yearly: Object.freeze({
    code: "half_yearly",
    name: "TravelPlan Premium — Half-Yearly",
    description: "6 months Premium with 3-day free trial",
    amount: 129900,
    currency: "INR",
    billingInterval: "month",
    billingIntervalCount: 6,
    trialDays: TRIAL_DAYS,
    totalCount: 20,
    testOnly: false,
    razorpayPeriod: "monthly",
    razorpayInterval: 6,
  }),
  annual: Object.freeze({
    code: "annual",
    name: "TravelPlan Premium — Annual",
    description: "12 months Premium with 3-day free trial",
    amount: 199900,
    currency: "INR",
    billingInterval: "year",
    billingIntervalCount: 1,
    trialDays: TRIAL_DAYS,
    totalCount: 10,
    testOnly: false,
    razorpayPeriod: "yearly",
    razorpayInterval: 1,
  }),
  test_inr_1: Object.freeze({
    code: "test_inr_1",
    name: "TEST ONLY — ₹1 Subscription",
    description: "Development/test subscription — never available in production",
    amount: 100,
    currency: "INR",
    billingInterval: "month",
    billingIntervalCount: 1,
    trialDays: TRIAL_DAYS,
    totalCount: 12,
    testOnly: true,
    razorpayPeriod: "monthly",
    razorpayInterval: 1,
  }),
})

export function getSubscriptionPlan(code) {
  return SUBSCRIPTION_PLANS[String(code || "").trim()] || null
}

export function isTestSubscriptionEnabled() {
  if (process.env.NODE_ENV === "production") return false
  return String(process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION || "").toLowerCase() === "true"
}

/** Plans visible in catalog for a given actor context. */
export function listSubscriptionPlans({ includeTest = false, testOnly = false } = {}) {
  return Object.values(SUBSCRIPTION_PLANS)
    .filter((p) => {
      if (testOnly) return Boolean(p.testOnly) && includeTest && isTestSubscriptionEnabled()
      if (!p.testOnly) return true
      return includeTest && isTestSubscriptionEnabled()
    })
    .map((p) => ({
      code: p.code,
      name: p.name,
      description: p.description,
      amount: p.amount,
      currency: p.currency,
      billingInterval: p.billingInterval,
      billingIntervalCount: p.billingIntervalCount,
      trialDays: p.trialDays,
      testOnly: p.testOnly,
    }))
}

export function assertPlanAllowedForCreate(planCode, { isAdmin = false } = {}) {
  const plan = getSubscriptionPlan(planCode)
  if (!plan) {
    const err = new Error("Unknown subscription plan")
    err.statusCode = 400
    err.code = "VALIDATION_ERROR"
    throw err
  }
  if (plan.testOnly) {
    if (!isAdmin) {
      const err = new Error("Test subscription requires Admin or Super Admin")
      err.statusCode = 403
      err.code = "AUTHORIZATION_ERROR"
      throw err
    }
    if (!isTestSubscriptionEnabled()) {
      const err = new Error(
        "Test subscription is disabled. Set PAYMENT_ENABLE_TEST_SUBSCRIPTION=true in a non-production environment.",
      )
      err.statusCode = 403
      err.code = "TEST_SUBSCRIPTION_DISABLED"
      throw err
    }
  }
  return plan
}

/** Map Razorpay subscription status → local status */
export function mapRazorpaySubscriptionStatus(rzStatus) {
  const s = String(rzStatus || "").toLowerCase()
  switch (s) {
    case "created":
      return SUBSCRIPTION_STATUSES.CREATED
    case "authenticated":
      return SUBSCRIPTION_STATUSES.TRIALING
    case "active":
      return SUBSCRIPTION_STATUSES.ACTIVE
    case "halted":
    case "pending":
      return SUBSCRIPTION_STATUSES.PAST_DUE
    case "cancelled":
    case "expired":
      return SUBSCRIPTION_STATUSES.CANCELLED
    case "completed":
      return SUBSCRIPTION_STATUSES.COMPLETED
    default:
      return null
  }
}
