/**
 * Phase 3A payment foundation tests (no live Mongo / Redis required for core logic).
 * Run: node --test tests/payments.test.js
 */
import { describe, it, beforeEach, mock } from "node:test"
import assert from "node:assert/strict"
import crypto from "crypto"
import {
  PAYMENT_STATUSES,
  PAYMENT_TRANSITIONS,
  getPaymentProduct,
  listPaymentProducts,
  ENTITLEMENT_CAPABILITIES,
} from "../constants/payments.js"
import {
  canTransitionPaymentStatus,
  assertPaymentTransition,
} from "../services/payments/paymentStateMachine.js"
import { StubPaymentProvider } from "../services/payments/providers/stubProvider.js"
import AppError from "../utils/AppError.js"

describe("Payment catalog", () => {
  it("exposes premium product with server-side amount", () => {
    const p = getPaymentProduct("premium")
    assert.ok(p)
    assert.equal(p.amount, 49900)
    assert.equal(p.currency, "INR")
    assert.equal(p.capability, ENTITLEMENT_CAPABILITIES.PREMIUM)
    assert.ok(listPaymentProducts().some((x) => x.code === "premium"))
  })

  it("exposes timed Premium plans at exact catalog amounts", () => {
    assert.equal(getPaymentProduct("premium_quarterly").amount, 79900)
    assert.equal(getPaymentProduct("premium_half_yearly").amount, 129900)
    assert.equal(getPaymentProduct("premium_annual").amount, 199900)
  })
})

describe("Payment state machine", () => {
  it("allows valid transitions", () => {
    assert.equal(canTransitionPaymentStatus("pending", "created"), true)
    assert.equal(canTransitionPaymentStatus("created", "processing"), true)
    assert.equal(canTransitionPaymentStatus("created", "cancelled"), true)
    assert.equal(canTransitionPaymentStatus("processing", "succeeded"), true)
    assert.equal(canTransitionPaymentStatus("processing", "failed"), true)
    assert.equal(canTransitionPaymentStatus("succeeded", "refunded"), true)
  })

  it("rejects invalid transitions such as failed → succeeded", () => {
    assert.equal(canTransitionPaymentStatus("failed", "succeeded"), false)
    assert.throws(() => assertPaymentTransition("failed", "succeeded"), (err) => {
      assert.ok(err instanceof AppError)
      assert.equal(err.code, "INVALID_PAYMENT_TRANSITION")
      return true
    })
  })

  it("defines transitions for every status", () => {
    for (const status of Object.values(PAYMENT_STATUSES)) {
      assert.ok(Array.isArray(PAYMENT_TRANSITIONS[status]))
    }
  })
})

describe("Stub provider isolation", () => {
  const provider = new StubPaymentProvider()

  it("createOrder returns stub order without claiming real charge", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    const order = await provider.createOrder({ amount: 100, currency: "INR" })
    assert.ok(String(order.orderId).startsWith("order_stub_"))
    assert.equal(order.checkout.mode, "stub")
  })

  it("verifyPayment rejects invalid order ids", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    const bad = await provider.verifyPayment({ providerOrderId: "order_real_xyz" })
    assert.equal(bad.ok, false)
  })

  it("verifyPayment accepts stub order", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    process.env.PAYMENT_STUB_SECRET = "test-secret"
    const orderId = "order_stub_abc"
    const signature = crypto.createHmac("sha256", "test-secret").update(orderId).digest("hex")
    const ok = await provider.verifyPayment({ providerOrderId: orderId, signature })
    assert.equal(ok.ok, true)
    assert.ok(String(ok.paymentId).startsWith("pay_stub_"))
  })

  it("verifyPayment rejects unsigned stub orders", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    process.env.PAYMENT_STUB_SECRET = "test-secret"
    const result = await provider.verifyPayment({ providerOrderId: "order_stub_unsigned" })
    assert.equal(result.ok, false)
    assert.equal(result.reason, "missing_signature")
  })

  it("verifyPayment rejects an empty stub secret", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    delete process.env.PAYMENT_STUB_SECRET
    const result = await provider.verifyPayment({
      providerOrderId: "order_stub_missing_secret",
      signature: "not-valid",
    })
    assert.equal(result.ok, false)
    assert.equal(result.reason, "missing_stub_secret")
    process.env.PAYMENT_STUB_SECRET = "test-secret"
  })

  it("verifyWebhook validates HMAC when provided", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    process.env.PAYMENT_STUB_SECRET = "test-secret"
    const body = JSON.stringify({
      eventId: "evt_1",
      orderId: "order_stub_1",
      paymentId: "pay_stub_1",
      status: "succeeded",
    })
    const signature = crypto.createHmac("sha256", "test-secret").update(body).digest("hex")
    const result = await provider.verifyWebhook({
      rawBody: Buffer.from(body),
      signature,
    })
    assert.equal(result.ok, true)
    assert.equal(result.signatureValid, true)
    assert.equal(result.eventId, "evt_1")
  })

  it("verifyWebhook rejects missing signatures", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    process.env.PAYMENT_STUB_SECRET = "test-secret"
    const result = await provider.verifyWebhook({
      rawBody: Buffer.from('{"eventId":"evt_missing_sig"}'),
    })
    assert.equal(result.ok, false)
    assert.equal(result.reason, "invalid_signature")
  })

  it("verifyWebhook rejects an empty webhook secret", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    delete process.env.PAYMENT_STUB_SECRET
    const result = await provider.verifyWebhook({
      rawBody: Buffer.from('{"eventId":"evt_missing_secret"}'),
      signature: "not-valid",
    })
    assert.equal(result.ok, false)
    assert.equal(result.reason, "missing_webhook_secret")
    process.env.PAYMENT_STUB_SECRET = "test-secret"
  })

  it("does not allow stub payments in production", async () => {
    const previous = {
      NODE_ENV: process.env.NODE_ENV,
      PAYMENT_ALLOW_STUB: process.env.PAYMENT_ALLOW_STUB,
    }
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_ALLOW_STUB = "true"
    await assert.rejects(
      () => provider.createOrder({ amount: 100, currency: "INR" }),
      (err) => err.code === "PAYMENT_PROVIDER_DISABLED",
    )
    process.env.NODE_ENV = previous.NODE_ENV
    if (previous.PAYMENT_ALLOW_STUB) process.env.PAYMENT_ALLOW_STUB = previous.PAYMENT_ALLOW_STUB
    else delete process.env.PAYMENT_ALLOW_STUB
  })
})

describe("Idempotency key collision semantics (unit)", () => {
  it("documents compound uniqueness expectation userId+idempotencyKey", () => {
    // Persistence is enforced by Mongo partial unique index on Payment model.
    // This test locks the product rule: same logical key scope is per-user.
    const userA = "userA"
    const userB = "userB"
    const key = "same-browser-retry-key-001"
    assert.notEqual(`${userA}:${key}`, `${userB}:${key}`)
  })
})

describe("Entitlement activation guards (pure)", () => {
  it("failed and cancelled statuses must not be treated as successful", () => {
    assert.notEqual(PAYMENT_STATUSES.FAILED, PAYMENT_STATUSES.SUCCEEDED)
    assert.notEqual(PAYMENT_STATUSES.CANCELLED, PAYMENT_STATUSES.SUCCEEDED)
    assert.equal(canTransitionPaymentStatus("failed", "succeeded"), false)
    assert.equal(canTransitionPaymentStatus("cancelled", "succeeded"), false)
  })
})

describe("Payment service with mocked Mongo models", () => {
  it("createPayment reuses existing row for same user+idempotencyKey", async () => {
    const existing = {
      _id: "p1",
      userId: "u1",
      tenantId: null,
      productCode: "premium",
      tripId: null,
      amount: 49900,
      currency: "INR",
      status: "created",
      provider: "stub",
      providerOrderId: "order_stub_existing",
      providerPaymentId: null,
      description: "TravelPlan Premium",
      failureReason: null,
      paidAt: null,
      refundedAt: null,
      cancelledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      idempotencyKey: "idem-key-abcdef",
      toObject() {
        return { ...this }
      },
    }

    const Payment = (await import("../models/Payment.js")).default
    const findOne = mock.method(Payment, "findOne", async () => existing)
    const create = mock.method(Payment, "create", async () => {
      throw new Error("should not create")
    })

    const { createPayment } = await import("../services/payments/paymentService.js")
    const result = await createPayment(
      { _id: "u1", tenantId: null },
      { productCode: "premium", idempotencyKey: "idem-key-abcdef" },
    )

    assert.equal(result.reused, true)
    assert.equal(result.payment.id, "p1")
    assert.equal(result.checkout.orderId, "order_stub_existing")
    findOne.mock.restore()
    create.mock.restore()
  })

  it("getPaymentForUser rejects cross-user access", async () => {
    const Payment = (await import("../models/Payment.js")).default
    const findOne = mock.method(Payment, "findOne", async (q) => {
      if (String(q.userId) === "owner" && String(q._id) === "pay1") {
        return {
          _id: "pay1",
          userId: "owner",
          productCode: "premium",
          amount: 100,
          currency: "INR",
          status: "created",
          provider: "stub",
          toObject() {
            return { ...this, createdAt: new Date(), updatedAt: new Date() }
          },
        }
      }
      return null
    })

    const { getPaymentForUser } = await import("../services/payments/paymentService.js")
    await assert.rejects(() => getPaymentForUser("intruder", "pay1"), (err) => err.code === "NOT_FOUND")
    const own = await getPaymentForUser("owner", "pay1")
    assert.equal(own.id, "pay1")
    findOne.mock.restore()
  })
})

describe("Webhook duplicate ledger semantics", () => {
  it("duplicate provider+eventId is treated as already processed", async () => {
    const PaymentWebhookEvent = (await import("../models/PaymentWebhookEvent.js")).default
    let created = 0
    const create = mock.method(PaymentWebhookEvent, "create", async () => {
      created += 1
      if (created > 1) {
        const err = new Error("duplicate")
        err.code = 11000
        throw err
      }
      return { _id: "w1" }
    })
    const updateOne = mock.method(PaymentWebhookEvent, "updateOne", async () => ({ acknowledged: true }))
    const Payment = (await import("../models/Payment.js")).default
    const findOne = mock.method(Payment, "findOne", async () => null)

    process.env.PAYMENT_ALLOW_STUB = "true"
    process.env.PAYMENT_PROVIDER = "stub"
    process.env.PAYMENT_STUB_SECRET = "test-secret"
    const { processWebhook } = await import("../services/payments/paymentService.js")
    const body = JSON.stringify({
      eventId: "evt_dup_1",
      orderId: "order_stub_missing",
      paymentId: "pay_stub_missing",
      status: "succeeded",
    })
    const first = await processWebhook({
      providerName: "stub",
      rawBody: Buffer.from(body),
      signature: crypto
        .createHmac("sha256", process.env.PAYMENT_STUB_SECRET)
        .update(body)
        .digest("hex"),
    })
    assert.equal(first.duplicate, false)

    const second = await processWebhook({
      providerName: "stub",
      rawBody: Buffer.from(body),
      signature: crypto
        .createHmac("sha256", process.env.PAYMENT_STUB_SECRET)
        .update(body)
        .digest("hex"),
    })
    assert.equal(second.duplicate, true)

    create.mock.restore()
    updateOne.mock.restore()
    findOne.mock.restore()
  })

  it("rejects a webhook provider that differs from configuration", async () => {
    process.env.PAYMENT_PROVIDER = "stub"
    const { processWebhook } = await import("../services/payments/paymentService.js")
    await assert.rejects(
      () =>
        processWebhook({
          providerName: "razorpay",
          rawBody: Buffer.from("{}"),
        }),
      (err) => err.code === "PAYMENT_PROVIDER_MISMATCH",
    )
  })

  it("ignores unsupported payment events without looking up or activating a payment", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    process.env.PAYMENT_PROVIDER = "stub"
    process.env.PAYMENT_STUB_SECRET = "test-secret"
    const PaymentWebhookEvent = (await import("../models/PaymentWebhookEvent.js")).default
    const Payment = (await import("../models/Payment.js")).default
    const create = mock.method(PaymentWebhookEvent, "create", async () => ({ _id: "w_unsupported" }))
    const updateOne = mock.method(PaymentWebhookEvent, "updateOne", async () => ({}))
    let paymentLookups = 0
    const findOne = mock.method(Payment, "findOne", async () => {
      paymentLookups += 1
      return null
    })
    const { processWebhook } = await import("../services/payments/paymentService.js")
    const body = JSON.stringify({
      eventId: "evt_authorized",
      event: "payment.authorized",
      orderId: "order_stub_authorized",
      paymentId: "pay_stub_authorized",
      status: "authorized",
    })
    const signature = crypto.createHmac("sha256", "test-secret").update(body).digest("hex")
    const result = await processWebhook({
      providerName: "stub",
      rawBody: Buffer.from(body),
      signature,
    })
    assert.equal(result.ignored, true)
    assert.equal(result.reason, "unsupported_payment_event")
    assert.equal(paymentLookups, 0)
    assert.equal(create.mock.calls.length, 1)
    assert.equal(updateOne.mock.calls.length, 1)
    create.mock.restore()
    updateOne.mock.restore()
    findOne.mock.restore()
  })

  it("does not activate a payment when webhook identifiers do not match", async () => {
    process.env.PAYMENT_ALLOW_STUB = "true"
    process.env.PAYMENT_PROVIDER = "stub"
    process.env.PAYMENT_STUB_SECRET = "test-secret"
    const PaymentWebhookEvent = (await import("../models/PaymentWebhookEvent.js")).default
    const Payment = (await import("../models/Payment.js")).default
    const create = mock.method(PaymentWebhookEvent, "create", async () => ({ _id: "w_mismatch" }))
    const updateOne = mock.method(PaymentWebhookEvent, "updateOne", async () => ({}))
    const findOne = mock.method(Payment, "findOne", async () => null)
    const { processWebhook } = await import("../services/payments/paymentService.js")
    const body = JSON.stringify({
      eventId: "evt_mismatch",
      event: "payment.captured",
      orderId: "order_stub_wrong",
      paymentId: "pay_stub_wrong",
      status: "succeeded",
    })
    const signature = crypto.createHmac("sha256", "test-secret").update(body).digest("hex")
    const result = await processWebhook({
      providerName: "stub",
      rawBody: Buffer.from(body),
      signature,
    })
    assert.equal(result.ignored, true)
    assert.equal(result.reason, "payment_identifier_mismatch")
    assert.equal(findOne.mock.calls[0].arguments[0].providerOrderId, "order_stub_wrong")
    assert.equal(findOne.mock.calls[0].arguments[0].providerPaymentId, "pay_stub_wrong")
    assert.equal(updateOne.mock.calls.length, 1)
    create.mock.restore()
    updateOne.mock.restore()
    findOne.mock.restore()
  })
})

describe("requireEntitlement middleware shape", () => {
  it("exports middleware factory", async () => {
    const { requireEntitlement } = await import("../middlewares/requireEntitlement.js")
    assert.equal(typeof requireEntitlement, "function")
    assert.equal(typeof requireEntitlement("premium"), "function")
  })
})

describe("markPaymentSucceeded idempotency", () => {
  it("does not fail when payment already succeeded (duplicate verify)", async () => {
    const already = {
      _id: "pay_ok",
      userId: "u1",
      tenantId: null,
      productCode: "premium",
      status: PAYMENT_STATUSES.SUCCEEDED,
      amount: 100,
      currency: "INR",
    }
    const Payment = (await import("../models/Payment.js")).default
    const PremiumEntitlement = (await import("../models/PremiumEntitlement.js")).default
    const findOneAndUpdate = mock.method(Payment, "findOneAndUpdate", async () => null)
    const findById = mock.method(Payment, "findById", async () => already)
    const entFind = mock.method(PremiumEntitlement, "findOne", async () => ({
      _id: "ent1",
      userId: "u1",
      capability: "premium", 
      status: "active",
      paymentId: "pay_ok",
      expiresAt: null,
      revokedAt: null,
    }))

    const { markPaymentSucceeded } = await import("../services/payments/paymentService.js")
    // First call path: status already succeeded before atomic update
    const r1 = await markPaymentSucceeded(already)
    assert.equal(r1.alreadySucceeded, true)

    findOneAndUpdate.mock.restore()
    findById.mock.restore()
    entFind.mock.restore()
  })
})

describe("Cancel / fail do not imply success", () => {
  it("cancel leaves status cancelled and not succeeded", async () => {
    const payment = {
      _id: "pay_c",
      userId: "u1",
      status: "created",
      productCode: "premium",
      amount: 1,
      currency: "INR",
      provider: "stub",
      providerOrderId: null,
      providerPaymentId: null,
      description: "",
      failureReason: null,
      paidAt: null,
      refundedAt: null,
      cancelledAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      idempotencyKey: null,
      async save() {
        return this
      },
      toObject() {
        return { ...this }
      },
    }
    const Payment = (await import("../models/Payment.js")).default
    const findOne = mock.method(Payment, "findOne", async () => payment)
    const { cancelPaymentForUser } = await import("../services/payments/paymentService.js")
    const out = await cancelPaymentForUser("u1", "pay_c")
    assert.equal(out.status, "cancelled")
    assert.notEqual(out.status, "succeeded")
    findOne.mock.restore()
  })
})
