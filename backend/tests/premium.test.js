/**
 * Premium free trial + one-time paid plan tests.
 * Run: node --test tests/premium.test.js
 */
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  getPaymentProduct,
  listPaymentProducts,
  resolvePremiumProductCode,
  PREMIUM_PLAN_ALIASES,
} from "../constants/payments.js"
import {
  PREMIUM_ACCESS_STATES,
  PREMIUM_TRIAL_DAYS,
  addCalendarMonths,
  addTrialDays,
} from "../constants/premium.js"
import { getSubscriptionPlan } from "../constants/subscriptions.js"
import { createSubscription } from "../services/subscriptions/subscriptionService.js"
import AppError from "../utils/AppError.js"

describe("Premium plan catalog amounts", () => {
  it("maps quarterly / half_yearly / annual to exact paise amounts", () => {
    assert.equal(getPaymentProduct("premium_quarterly").amount, 79900)
    assert.equal(getPaymentProduct("premium_half_yearly").amount, 129900)
    assert.equal(getPaymentProduct("premium_annual").amount, 199900)
    assert.equal(getPaymentProduct("premium_quarterly").durationMonths, 3)
    assert.equal(getPaymentProduct("premium_half_yearly").durationMonths, 6)
    assert.equal(getPaymentProduct("premium_annual").durationMonths, 12)
  })

  it("resolves plan aliases used by checkout API", () => {
    assert.equal(resolvePremiumProductCode("quarterly"), "premium_quarterly")
    assert.equal(resolvePremiumProductCode("half_yearly"), "premium_half_yearly")
    assert.equal(resolvePremiumProductCode("annual"), "premium_annual")
    assert.equal(resolvePremiumProductCode("premium_quarterly"), "premium_quarterly")
    assert.equal(resolvePremiumProductCode("test_inr_1"), null)
  })

  it("userFacing catalog excludes legacy one-time and never includes ₹1 or ₹5", () => {
    const facing = listPaymentProducts({ userFacingOnly: true })
    assert.equal(facing.length, 3)
    assert.ok(facing.every((p) => p.amount !== 100 && p.amount !== 500))
    assert.ok(!facing.some((p) => p.code === "premium"))
    assert.deepEqual(
      facing.map((p) => p.amount).sort((a, b) => a - b),
      [79900, 129900, 199900],
    )
  })

  it("does not substitute ₹5 mandate amount for selected plans", () => {
    for (const code of Object.values(PREMIUM_PLAN_ALIASES)) {
      const p = getPaymentProduct(code)
      assert.notEqual(p.amount, 500)
      assert.ok(p.amount >= 79900)
    }
  })
})

describe("Trial duration helpers", () => {
  it("trial is exactly 3 days", () => {
    assert.equal(PREMIUM_TRIAL_DAYS, 3)
    const start = new Date("2026-01-01T00:00:00.000Z")
    const end = addTrialDays(start, PREMIUM_TRIAL_DAYS)
    assert.equal(end.toISOString(), "2026-01-04T00:00:00.000Z")
  })

  it("paid durations use calendar months", () => {
    const start = new Date("2026-01-31T12:00:00.000Z")
    const q = addCalendarMonths(start, 3)
    const h = addCalendarMonths(start, 6)
    const a = addCalendarMonths(start, 12)
    assert.ok(q > start)
    assert.ok(h > q)
    assert.ok(a > h)
  })
})

describe("Premium access state constants", () => {
  it("exposes required UI states", () => {
    for (const key of [
      "FREE_ELIGIBLE_FOR_TRIAL",
      "TRIALING",
      "TRIAL_EXPIRED",
      "PAID_ACTIVE",
      "PAID_EXPIRED",
      "PAYMENT_PENDING",
    ]) {
      assert.equal(PREMIUM_ACCESS_STATES[key], key)
    }
  })
})

describe("Subscription API gate for normal Premium plans", () => {
  it("rejects non-test plans with USE_ONE_TIME_CHECKOUT (no Razorpay call)", async () => {
    await assert.rejects(
      () =>
        createSubscription(
          { _id: "000000000000000000000001", role: "user" },
          { planCode: "quarterly", idempotencyKey: "test-key-abcdefgh" },
        ),
      (err) => {
        assert.ok(err instanceof AppError)
        assert.equal(err.code, "USE_ONE_TIME_CHECKOUT")
        assert.equal(err.statusCode, 400)
        return true
      },
    )
  })

  it("keeps ₹1 test plan marked testOnly for admin path", () => {
    assert.equal(getSubscriptionPlan("test_inr_1").testOnly, true)
    assert.equal(getSubscriptionPlan("test_inr_1").amount, 100)
    assert.equal(getSubscriptionPlan("quarterly").testOnly, false)
  })
})

describe("Entitlement service exports", () => {
  it("exports activation / expiry helpers", async () => {
    const mod = await import("../services/payments/entitlementService.js")
    assert.equal(typeof mod.activateEntitlementFromPayment, "function")
    assert.equal(typeof mod.expireEntitlement, "function")
    assert.equal(typeof mod.isEntitlementCurrentlyActive, "function")
  })
})

describe("Free trial start (mocked, no Razorpay)", () => {
  it("creates 3-day trial entitlement without contacting Razorpay", async () => {
    const { mock } = await import("node:test")
    const User = (await import("../models/User.js")).default
    const PremiumEntitlement = (await import("../models/PremiumEntitlement.js")).default

    const userDoc = {
      _id: "u_trial",
      tenantId: null,
      premiumTrialConsumed: false,
      premiumTrialConsumedAt: null,
      async save() {
        return this
      },
    }

    const findById = mock.method(User, "findById", async () => userDoc)
    const findOne = mock.method(PremiumEntitlement, "findOne", async () => null)
    const create = mock.method(PremiumEntitlement, "create", async (payload) => {
      assert.equal(payload.source, "trial")
      assert.equal(payload.plan, "trial")
      assert.ok(payload.trialEndAt)
      const ms = payload.trialEndAt - payload.trialStartAt
      assert.ok(Math.abs(ms - 3 * 24 * 60 * 60 * 1000) < 2000)
      return { ...payload, _id: "ent_trial" }
    })

    const { startPremiumTrial } = await import("../services/premium/premiumService.js")
    const result = await startPremiumTrial({ _id: "u_trial" })

    assert.equal(result.reused, false)
    assert.equal(result.status.state, "TRIALING")
    assert.equal(userDoc.premiumTrialConsumed, true)
    assert.equal(create.mock.callCount(), 1)

    findById.mock.restore()
    findOne.mock.restore()
    create.mock.restore()
  })

  it("rejects second trial when already consumed", async () => {
    const { mock } = await import("node:test")
    const User = (await import("../models/User.js")).default
    const PremiumEntitlement = (await import("../models/PremiumEntitlement.js")).default

    const findById = mock.method(User, "findById", async () => ({
      _id: "u2",
      premiumTrialConsumed: true,
      async save() {},
    }))
    const findOne = mock.method(PremiumEntitlement, "findOne", async () => null)

    const { startPremiumTrial } = await import("../services/premium/premiumService.js")
    await assert.rejects(() => startPremiumTrial({ _id: "u2" }), (err) => {
      assert.equal(err.code, "TRIAL_ALREADY_USED")
      return true
    })

    findById.mock.restore()
    findOne.mock.restore()
  })

  it("idempotent when active trial already exists", async () => {
    const { mock } = await import("node:test")
    const User = (await import("../models/User.js")).default
    const PremiumEntitlement = (await import("../models/PremiumEntitlement.js")).default

    const trial = {
      _id: "ent_active",
      userId: "u3",
      capability: "premium",
      status: "active",
      source: "trial",
      plan: "trial",
      expiresAt: new Date(Date.now() + 86400000),
      trialEndAt: new Date(Date.now() + 86400000),
      revokedAt: null,
    }

    const findById = mock.method(User, "findById", async () => ({
      _id: "u3",
      premiumTrialConsumed: true,
      async save() {},
    }))
    const findOne = mock.method(PremiumEntitlement, "findOne", async () => trial)
    const create = mock.method(PremiumEntitlement, "create", async () => {
      throw new Error("must not create")
    })

    const { startPremiumTrial } = await import("../services/premium/premiumService.js")
    const result = await startPremiumTrial({ _id: "u3" })
    assert.equal(result.reused, true)
    assert.equal(result.status.state, "TRIALING")
    assert.equal(create.mock.callCount(), 0)

    findById.mock.restore()
    findOne.mock.restore()
    create.mock.restore()
  })
})

describe("Paid checkout product resolution", () => {
  it("quarterly / half_yearly / annual resolve to exact checkout amounts", () => {
    assert.equal(getPaymentProduct(resolvePremiumProductCode("quarterly")).amount, 79900)
    assert.equal(getPaymentProduct(resolvePremiumProductCode("half_yearly")).amount, 129900)
    assert.equal(getPaymentProduct(resolvePremiumProductCode("annual")).amount, 199900)
  })

  it("rejects unknown plan codes for premium checkout", async () => {
    const { createPremiumCheckout } = await import("../services/premium/premiumService.js")
    await assert.rejects(
      () => createPremiumCheckout({ _id: "u1" }, { planId: "not_a_plan", idempotencyKey: "abc12345" }),
      (err) => err.code === "VALIDATION_ERROR",
    )
  })
})

describe("createPayment refuses stale mismatched reuse", () => {
  it("does not reuse a pending payment with wrong amount", async () => {
    const { mock } = await import("node:test")
    const Payment = (await import("../models/Payment.js")).default
    const stale = {
      _id: "p_stale",
      userId: "u1",
      productCode: "premium_annual",
      amount: 500,
      currency: "INR",
      status: "created",
      providerOrderId: "order_old",
      createdAt: new Date(),
      async save() {
        return this
      },
      toObject() {
        return { ...this }
      },
    }
    const findOne = mock.method(Payment, "findOne", async () => stale)
    const { createPayment } = await import("../services/payments/paymentService.js")
    await assert.rejects(
      () =>
        createPayment(
          { _id: "u1" },
          { productCode: "premium_annual", idempotencyKey: "stale-key-abcdef" },
        ),
      (err) => err.code === "CHECKOUT_SESSION_STALE",
    )
    findOne.mock.restore()
  })
})
