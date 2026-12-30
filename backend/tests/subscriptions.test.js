/**
 * Razorpay subscription catalog, RBAC gates, trial, and webhook unit tests.
 * Mocks external Razorpay SDK — no live credentials required.
 * Run: node --test tests/subscriptions.test.js
 */
import { describe, it, beforeEach, afterEach } from "node:test"
import assert from "node:assert/strict"
import crypto from "crypto"
import {
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUSES,
  TRIAL_DAYS,
  getSubscriptionPlan,
  listSubscriptionPlans,
  assertPlanAllowedForCreate,
  isTestSubscriptionEnabled,
  mapRazorpaySubscriptionStatus,
} from "../constants/subscriptions.js"
import {
  canTransitionSubscriptionStatus,
  assertSubscriptionTransition,
} from "../services/subscriptions/subscriptionStateMachine.js"
import { RazorpayPaymentProvider, wrapRazorpayError } from "../services/payments/providers/razorpayProvider.js"
import { getPaymentProvider, resolveProviderName } from "../services/payments/providers/index.js"
import { getSubscriptionCatalog } from "../services/subscriptions/subscriptionService.js"
import { requireRole } from "../middlewares/rbac.js"
import { ROLES, permissionsForRole } from "../constants/rbac.js"
import AppError from "../utils/AppError.js"

const WEBHOOK_SECRET = "test_sub_webhook_secret"

function runMw(mw, req) {
  return new Promise((resolve) => {
    mw(req, {}, (err) => resolve(err || null))
  })
}

describe("Subscription catalog amounts & trial", () => {
  it("production plans use ₹799 / ₹1299 / ₹1999 (paise)", () => {
    assert.equal(SUBSCRIPTION_PLANS.quarterly.amount, 79900)
    assert.equal(SUBSCRIPTION_PLANS.half_yearly.amount, 129900)
    assert.equal(SUBSCRIPTION_PLANS.annual.amount, 199900)
    assert.equal(SUBSCRIPTION_PLANS.test_inr_1.amount, 100)
  })

  it("trial duration is 3 days for all plans", () => {
    assert.equal(TRIAL_DAYS, 3)
    for (const p of Object.values(SUBSCRIPTION_PLANS)) {
      assert.equal(p.trialDays, 3)
    }
  })

  it("listSubscriptionPlans hides test plan by default", () => {
    const prev = process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION
    const nodeEnv = process.env.NODE_ENV
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = "true"
    assert.ok(!listSubscriptionPlans({ includeTest: false }).some((p) => p.testOnly))
    assert.ok(listSubscriptionPlans({ includeTest: true }).some((p) => p.code === "test_inr_1"))
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = prev
    process.env.NODE_ENV = nodeEnv
  })
})

describe("Test subscription env gates", () => {
  const prev = {}
  beforeEach(() => {
    prev.NODE_ENV = process.env.NODE_ENV
    prev.FLAG = process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION
  })
  afterEach(() => {
    process.env.NODE_ENV = prev.NODE_ENV
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = prev.FLAG
  })

  it("rejects ₹1 test plan for normal users", () => {
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = "true"
    assert.throws(() => assertPlanAllowedForCreate("test_inr_1", { isAdmin: false }), (err) => {
      assert.equal(err.statusCode, 403)
      assert.equal(err.code, "AUTHORIZATION_ERROR")
      return true
    })
  })

  it("allows admin to create ₹1 test plan when enabled in development", () => {
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = "true"
    const plan = assertPlanAllowedForCreate("test_inr_1", { isAdmin: true })
    assert.equal(plan.amount, 100)
  })

  it("rejects ₹1 test plan in production", () => {
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = "true"
    assert.equal(isTestSubscriptionEnabled(), false)
    assert.throws(() => assertPlanAllowedForCreate("test_inr_1", { isAdmin: true }), (err) => {
      assert.equal(err.code, "TEST_SUBSCRIPTION_DISABLED")
      return true
    })
  })

  it("rejects ₹1 test plan when PAYMENT_ENABLE_TEST_SUBSCRIPTION=false", () => {
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = "false"
    assert.throws(() => assertPlanAllowedForCreate("test_inr_1", { isAdmin: true }), (err) => {
      assert.equal(err.code, "TEST_SUBSCRIPTION_DISABLED")
      return true
    })
  })
})

describe("Subscription status machine", () => {
  it("allows created → trialing → active → cancelled", () => {
    assert.equal(canTransitionSubscriptionStatus("created", "trialing"), true)
    assert.equal(canTransitionSubscriptionStatus("trialing", "active"), true)
    assert.equal(canTransitionSubscriptionStatus("active", "cancelled"), true)
  })

  it("rejects cancelled → active", () => {
    assert.throws(() => assertSubscriptionTransition("cancelled", "active"), (err) => {
      assert.ok(err instanceof AppError)
      assert.equal(err.code, "INVALID_SUBSCRIPTION_TRANSITION")
      return true
    })
  })

  it("maps Razorpay statuses", () => {
    assert.equal(mapRazorpaySubscriptionStatus("authenticated"), SUBSCRIPTION_STATUSES.TRIALING)
    assert.equal(mapRazorpaySubscriptionStatus("active"), SUBSCRIPTION_STATUSES.ACTIVE)
    assert.equal(mapRazorpaySubscriptionStatus("cancelled"), SUBSCRIPTION_STATUSES.CANCELLED)
  })
})

describe("Role-based catalog & create plan gates", () => {
  it("user catalog never includes ₹1 test plan", () => {
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = "true"
    const plans = getSubscriptionCatalog({
      user: { role: ROLES.USER },
      audience: "user",
    })
    assert.ok(plans.every((p) => !p.testOnly))
    assert.ok(plans.some((p) => p.code === "quarterly"))
    assert.ok(plans.some((p) => p.code === "half_yearly"))
    assert.ok(plans.some((p) => p.code === "annual"))
  })

  it("admin audience catalog is test-only when enabled", () => {
    process.env.NODE_ENV = "development"
    process.env.PAYMENT_ENABLE_TEST_SUBSCRIPTION = "true"
    const plans = getSubscriptionCatalog({
      user: { role: ROLES.ADMIN, email: "a@example.com" },
      audience: "admin",
    })
    assert.equal(plans.length, 1)
    assert.equal(plans[0].code, "test_inr_1")
  })

  it("normal user catalog assert still allows production plan amounts (checkout is one-time)", () => {
    assert.equal(assertPlanAllowedForCreate("quarterly", { isAdmin: false }).amount, 79900)
    assert.equal(assertPlanAllowedForCreate("half_yearly", { isAdmin: false }).amount, 129900)
    assert.equal(assertPlanAllowedForCreate("annual", { isAdmin: false }).amount, 199900)
  })
})

describe("wrapRazorpayError never becomes session 401", () => {
  it("maps upstream statusCode 401 to PAYMENT_PROVIDER_ERROR 502", () => {
    const err = wrapRazorpayError({ statusCode: 401, error: { description: "Authentication failed" } })
    assert.ok(err instanceof AppError)
    assert.equal(err.statusCode, 502)
    assert.equal(err.code, "PAYMENT_PROVIDER_ERROR")
  })

  it("maps plans.create 401 to RAZORPAY_SUBSCRIPTIONS_NOT_ENABLED", () => {
    const err = wrapRazorpayError(
      { statusCode: 401, error: "Unauthorized" },
      "Failed to create Razorpay plan",
      { operation: "plans.create", localPlanCode: "quarterly" },
    )
    assert.equal(err.code, "RAZORPAY_SUBSCRIPTIONS_NOT_ENABLED")
    assert.equal(err.statusCode, 503)
    assert.notEqual(err.statusCode, 401)
  })

  it("maps invalid period to INVALID_PLAN_CONFIGURATION without auth 401", () => {
    const err = wrapRazorpayError(
      {
        statusCode: 400,
        error: {
          code: "BAD_REQUEST_ERROR",
          description: "Invalid argument for period passed",
          field: "period",
        },
      },
      "Failed to create Razorpay plan",
      { operation: "plans.create", localPlanCode: "quarterly" },
    )
    assert.equal(err.code, "INVALID_PLAN_CONFIGURATION")
    assert.equal(err.statusCode, 400)
  })
})

describe("Plan reuse metadata matching", () => {
  it("rejects cached entries with wrong amount", async () => {
    const { catalogMatchesCachedEntry } = await import("../services/subscriptions/planIdStore.js")
    const plan = SUBSCRIPTION_PLANS.test_inr_1
    assert.equal(
      catalogMatchesCachedEntry(plan, {
        planId: "plan_x",
        amount: 500,
        period: "monthly",
        interval: 1,
      }),
      false,
    )
    assert.equal(
      catalogMatchesCachedEntry(plan, {
        planId: "plan_x",
        amount: 100,
        period: "monthly",
        interval: 1,
        currency: "INR",
      }),
      true,
    )
  })
})

describe("Razorpay plan payload amounts & period", () => {
  it("builds correct payloads for all catalog plans", async () => {
    const { buildRazorpayPlanPayload } = await import(
      "../services/payments/providers/razorpayProvider.js"
    )
    const q = buildRazorpayPlanPayload(SUBSCRIPTION_PLANS.quarterly)
    assert.equal(q.item.amount, 79900)
    assert.equal(q.period, "monthly")
    assert.equal(q.interval, 3)

    const h = buildRazorpayPlanPayload(SUBSCRIPTION_PLANS.half_yearly)
    assert.equal(h.item.amount, 129900)
    assert.equal(h.period, "monthly")
    assert.equal(h.interval, 6)

    const a = buildRazorpayPlanPayload(SUBSCRIPTION_PLANS.annual)
    assert.equal(a.item.amount, 199900)
    assert.equal(a.period, "yearly")
    assert.equal(a.interval, 1)

    const t = buildRazorpayPlanPayload(SUBSCRIPTION_PLANS.test_inr_1)
    assert.equal(t.item.amount, 100)
    assert.equal(t.period, "monthly")
    assert.equal(t.interval, 1)
  })
})

describe("Admin / Super Admin authorization for subscription APIs", () => {
  const gate = requireRole(ROLES.ADMIN, ROLES.SUPER_ADMIN)

  it("normal user cannot access admin subscription APIs", async () => {
    const err = await runMw(gate, {
      user: { role: ROLES.USER, status: "active" },
      auth: { role: ROLES.USER, permissions: permissionsForRole(ROLES.USER) },
    })
    assert.ok(err)
    assert.equal(err.statusCode, 403)
  })

  it("admin can access subscription management APIs", async () => {
    const err = await runMw(gate, {
      user: { role: ROLES.ADMIN, status: "active" },
      auth: { role: ROLES.ADMIN, permissions: permissionsForRole(ROLES.ADMIN) },
    })
    assert.equal(err, null)
  })

  it("super admin can access subscription management APIs", async () => {
    const err = await runMw(gate, {
      user: { role: ROLES.SUPER_ADMIN, status: "active" },
      auth: { role: ROLES.SUPER_ADMIN, permissions: permissionsForRole(ROLES.SUPER_ADMIN) },
    })
    assert.equal(err, null)
  })
})

describe("Razorpay subscription provider (mocked SDK)", () => {
  it("createSubscription uses start_at for 3-day trial and returns public key only", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = "secret"
    const before = Math.floor(Date.now() / 1000)
    const provider = new RazorpayPaymentProvider(() => ({
      plans: {
        async create(input) {
          assert.equal(input.period, "monthly")
          assert.equal(input.interval, 3)
          assert.equal(input.item.amount, 79900)
          return {
            id: "plan_mock",
            item: { amount: input.item.amount },
            period: input.period,
            interval: input.interval,
          }
        },
      },
      subscriptions: {
        async create(input) {
          assert.equal(input.plan_id, "plan_mock")
          assert.ok(input.start_at >= before + 3 * 24 * 60 * 60 - 5)
          assert.ok(input.start_at <= before + 3 * 24 * 60 * 60 + 5)
          return {
            id: "sub_mock_1",
            plan_id: input.plan_id,
            status: "created",
            start_at: input.start_at,
          }
        },
      },
    }))
    const plan = getSubscriptionPlan("quarterly")
    const { planId } = await provider.createOrGetPlan(plan)
    const sub = await provider.createSubscription({
      planId,
      totalCount: plan.totalCount,
      trialDays: 3,
    })
    assert.equal(sub.subscriptionId, "sub_mock_1")
    assert.equal(sub.checkout.keyId, "rzp_test_public")
    assert.equal(sub.checkout.subscriptionId, "sub_mock_1")
    assert.ok(!JSON.stringify(sub).includes("secret"))
  })

  it("cancelSubscription calls provider cancel", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = "secret"
    let called = false
    const provider = new RazorpayPaymentProvider(() => ({
      subscriptions: {
        async cancel(id, atCycleEnd) {
          called = true
          assert.equal(id, "sub_x")
          assert.equal(atCycleEnd, true)
          return { id, status: "cancelled" }
        },
      },
    }))
    const result = await provider.cancelSubscription({
      providerSubscriptionId: "sub_x",
      cancelAtCycleEnd: true,
    })
    assert.ok(called)
    assert.equal(result.status, "cancelled")
  })

  it("verifyWebhook rejects invalid subscription webhook signature", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = "secret"
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET
    const provider = new RazorpayPaymentProvider()
    const body = JSON.stringify({
      event: "subscription.activated",
      payload: { subscription: { entity: { id: "sub_1", status: "active" } } },
    })
    const result = await provider.verifyWebhook({
      rawBody: Buffer.from(body),
      signature: "bad",
      headers: {},
    })
    assert.equal(result.ok, false)
    assert.equal(result.signatureValid, false)
  })

  it("verifyWebhook accepts valid subscription.activated and maps domain", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = "secret"
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET
    const provider = new RazorpayPaymentProvider()
    const body = JSON.stringify({
      event: "subscription.activated",
      created_at: 1,
      payload: {
        subscription: {
          entity: {
            id: "sub_1",
            status: "active",
            current_start: 1000,
            current_end: 2000,
            plan_id: "plan_1",
          },
        },
      },
    })
    const signature = crypto.createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex")
    const result = await provider.verifyWebhook({
      rawBody: Buffer.from(body),
      signature,
      headers: { "x-razorpay-event-id": "evt_sub_1" },
    })
    assert.equal(result.ok, true)
    assert.equal(result.domain, "subscription")
    assert.equal(result.subscriptionId, "sub_1")
    assert.equal(result.status, "succeeded")
    assert.equal(result.eventId, "evt_sub_1")
  })
})

describe("Provider configuration — no silent stub fallback", () => {
  it("missing Razorpay configuration fails clearly when provider=razorpay", () => {
    const prev = {
      PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
      RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    }
    process.env.PAYMENT_PROVIDER = "razorpay"
    delete process.env.RAZORPAY_KEY_ID
    delete process.env.RAZORPAY_KEY_SECRET
    assert.throws(() => resolveProviderName(), (err) => {
      assert.ok(err instanceof AppError)
      assert.equal(err.code, "PAYMENT_PROVIDER_NOT_CONFIGURED")
      return true
    })
    assert.equal(getPaymentProvider("razorpay").name, "razorpay")
    process.env.PAYMENT_PROVIDER = prev.PAYMENT_PROVIDER
    process.env.RAZORPAY_KEY_ID = prev.RAZORPAY_KEY_ID
    process.env.RAZORPAY_KEY_SECRET = prev.RAZORPAY_KEY_SECRET
  })

  it("stub createSubscription fails clearly (no fake subscription ids)", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    const stub = getPaymentProvider("stub")
    await assert.rejects(() => stub.createSubscription({}), (err) => {
      assert.equal(err.code, "PAYMENT_PROVIDER_UNAVAILABLE")
      return true
    })
  })
})

describe("Webhook eventId stability for idempotency", () => {
  it("uses header event id so duplicate deliveries share the same key", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = "secret"
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET
    const provider = new RazorpayPaymentProvider()
    const body = JSON.stringify({
      event: "subscription.charged",
      created_at: 99,
      payload: { subscription: { entity: { id: "sub_dup", status: "active" } } },
    })
    const signature = crypto.createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex")
    const a = await provider.verifyWebhook({
      rawBody: Buffer.from(body),
      signature,
      headers: { "x-razorpay-event-id": "evt_same" },
    })
    const b = await provider.verifyWebhook({
      rawBody: Buffer.from(body),
      signature,
      headers: { "x-razorpay-event-id": "evt_same" },
    })
    assert.equal(a.eventId, b.eventId)
    assert.equal(a.eventId, "evt_same")
  })
})
