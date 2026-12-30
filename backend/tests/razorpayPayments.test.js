/**
 * Phase 3B Razorpay-focused tests (no live Razorpay network calls).
 * Run: node --test tests/razorpayPayments.test.js
 */
import { describe, it, mock } from "node:test"
import assert from "node:assert/strict"
import crypto from "crypto"
import {
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
  RazorpayPaymentProvider,
} from "../services/payments/providers/razorpayProvider.js"
import { PAYMENT_STATUSES } from "../constants/payments.js"
import AppError from "../utils/AppError.js"

const KEY_SECRET = "test_razorpay_key_secret"
const WEBHOOK_SECRET = "test_razorpay_webhook_secret"

describe("Razorpay checkout signature", () => {
  it("accepts a valid HMAC SHA256 signature", () => {
    const orderId = "order_ABC"
    const paymentId = "pay_XYZ"
    const signature = crypto
      .createHmac("sha256", KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest("hex")
    const result = verifyRazorpayCheckoutSignature({
      orderId,
      paymentId,
      signature,
      secret: KEY_SECRET,
    })
    assert.equal(result.ok, true)
  })

  it("rejects an invalid signature", () => {
    const result = verifyRazorpayCheckoutSignature({
      orderId: "order_ABC",
      paymentId: "pay_XYZ",
      signature: "deadbeef",
      secret: KEY_SECRET,
    })
    assert.equal(result.ok, false)
    assert.equal(result.reason, "invalid_signature")
  })

  it("rejects missing fields", () => {
    const result = verifyRazorpayCheckoutSignature({
      orderId: "order_ABC",
      paymentId: null,
      signature: "x",
      secret: KEY_SECRET,
    })
    assert.equal(result.ok, false)
    assert.equal(result.reason, "missing_signature_fields")
  })
})

describe("Razorpay webhook signature", () => {
  it("accepts a valid webhook HMAC", () => {
    const body = JSON.stringify({
      event: "payment.captured",
      created_at: 123,
      payload: { payment: { entity: { id: "pay_1", order_id: "order_1", status: "captured" } } },
    })
    const signature = crypto.createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex")
    const result = verifyRazorpayWebhookSignature({
      rawBody: Buffer.from(body),
      signature,
      secret: WEBHOOK_SECRET,
    })
    assert.equal(result.ok, true)
  })

  it("rejects invalid webhook signature", () => {
    const body = '{"event":"payment.captured"}'
    const result = verifyRazorpayWebhookSignature({
      rawBody: Buffer.from(body),
      signature: "nope",
      secret: WEBHOOK_SECRET,
    })
    assert.equal(result.ok, false)
    assert.equal(result.reason, "invalid_webhook_signature")
  })
})

describe("RazorpayPaymentProvider", () => {
  it("createOrder uses Razorpay client and returns public keyId only", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    const provider = new RazorpayPaymentProvider(() => ({
      orders: {
        async create(input) {
          assert.equal(input.amount, 49900)
          assert.equal(input.currency, "INR")
          return {
            id: "order_mock_1",
            amount: input.amount,
            currency: input.currency,
            receipt: input.receipt,
            notes: input.notes,
          }
        },
      },
    }))
    const order = await provider.createOrder({
      amount: 49900,
      currency: "INR",
      receipt: "paydoc1",
      notes: { paymentId: "paydoc1" },
    })
    assert.equal(order.orderId, "order_mock_1")
    assert.equal(order.checkout.keyId, "rzp_test_public")
    assert.equal(order.checkout.mode, "razorpay")
    assert.ok(!JSON.stringify(order).includes(KEY_SECRET))
  })

  it("verifyPayment accepts valid checkout signature", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    const provider = new RazorpayPaymentProvider()
    const orderId = "order_ABC"
    const paymentId = "pay_XYZ"
    const signature = crypto
      .createHmac("sha256", KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest("hex")
    const ok = await provider.verifyPayment({
      providerOrderId: orderId,
      providerPaymentId: paymentId,
      signature,
    })
    assert.equal(ok.ok, true)
    assert.equal(ok.paymentId, paymentId)
  })

  it("verifyPayment rejects invalid signature", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    const provider = new RazorpayPaymentProvider()
    const bad = await provider.verifyPayment({
      providerOrderId: "order_ABC",
      providerPaymentId: "pay_XYZ",
      signature: "bad",
    })
    assert.equal(bad.ok, false)
    assert.equal(bad.reason, "invalid_signature")
  })

  it("verifyWebhook accepts signed payment.captured payload", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET
    const provider = new RazorpayPaymentProvider()
    const body = JSON.stringify({
      event: "payment.captured",
      created_at: 99,
      payload: {
        payment: { entity: { id: "pay_1", order_id: "order_1", status: "captured" } },
      },
    })
    const signature = crypto.createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex")
    const result = await provider.verifyWebhook({
      rawBody: Buffer.from(body),
      signature,
      headers: { "x-razorpay-event-id": "evt_razor_1" },
    })
    assert.equal(result.ok, true)
    assert.equal(result.status, "succeeded")
    assert.equal(result.orderId, "order_1")
    assert.equal(result.paymentId, "pay_1")
    assert.equal(result.eventId, "evt_razor_1")
  })

  it("verifyWebhook rejects bad signature", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET
    const provider = new RazorpayPaymentProvider()
    const result = await provider.verifyWebhook({
      rawBody: Buffer.from('{"event":"payment.captured"}'),
      signature: "nope",
    })
    assert.equal(result.ok, false)
    assert.equal(result.signatureValid, false)
  })

  it("maps only captured payment events to succeeded", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET
    const provider = new RazorpayPaymentProvider()
    const cases = [
      ["payment.captured", "captured", "succeeded"],
      ["order.paid", "paid", "succeeded"],
      ["payment.authorized", "authorized", "unknown"],
      ["payment.pending", "pending", "unknown"],
      ["payment.failed", "failed", "failed"],
      ["payment.unknown", "unknown", "unknown"],
      ["order.created", "created", "unknown"],
    ]

    for (const [event, entityStatus, expectedStatus] of cases) {
      const body = JSON.stringify({
        event,
        created_at: 99,
        payload: {
          payment: {
            entity: {
              id: `pay_${event.replace(".", "_")}`,
              order_id: `order_${event.replace(".", "_")}`,
              status: entityStatus,
            },
          },
        },
      })
      const signature = crypto.createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex")
      const result = await provider.verifyWebhook({
        rawBody: Buffer.from(body),
        signature,
      })
      assert.equal(result.ok, true)
      assert.equal(result.status, expectedStatus)
    }
  })

  it("fails clearly when secrets are missing", async () => {
    const prevId = process.env.RAZORPAY_KEY_ID
    const prevSecret = process.env.RAZORPAY_KEY_SECRET
    delete process.env.RAZORPAY_KEY_ID
    delete process.env.RAZORPAY_KEY_SECRET
    const provider = new RazorpayPaymentProvider()
    await assert.rejects(() => provider.createOrder({ amount: 1, currency: "INR" }), (err) => {
      assert.ok(err instanceof AppError)
      assert.equal(err.code, "PAYMENT_PROVIDER_NOT_CONFIGURED")
      return true
    })
    process.env.RAZORPAY_KEY_ID = prevId
    process.env.RAZORPAY_KEY_SECRET = prevSecret
  })
})

describe("Verify + webhook race safety (service)", () => {
  it("duplicate verify on already-succeeded payment is safe", async () => {
    const already = {
      _id: "pay_ok",
      userId: "u1",
      productCode: "premium",
      status: PAYMENT_STATUSES.SUCCEEDED,
      amount: 49900,
      currency: "INR",
      provider: "razorpay",
    }
    const Payment = (await import("../models/Payment.js")).default
    const PremiumEntitlement = (await import("../models/PremiumEntitlement.js")).default
    const findOne = mock.method(Payment, "findOne", async () => already)
    const entFind = mock.method(PremiumEntitlement, "findOne", async () => ({
      _id: "ent1",
      userId: "u1",
      capability: "premium",
      status: "active",
      paymentId: "pay_ok",
      expiresAt: null,
      revokedAt: null,
    }))

    const { verifyPaymentForUser } = await import("../services/payments/paymentService.js")
    const r1 = await verifyPaymentForUser("u1", "pay_ok", {})
    const r2 = await verifyPaymentForUser("u1", "pay_ok", {})
    assert.equal(r1.alreadySucceeded, true)
    assert.equal(r2.alreadySucceeded, true)
    findOne.mock.restore()
    entFind.mock.restore()
  })

  it("invalid signature does not mark payment succeeded", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    process.env.PAYMENT_PROVIDER = "razorpay"

    const payment = {
      _id: "pay_sig",
      userId: "u1",
      productCode: "premium",
      status: "created",
      amount: 49900,
      currency: "INR",
      provider: "razorpay",
      providerOrderId: "order_ABC",
      async save() {
        return this
      },
    }
    const Payment = (await import("../models/Payment.js")).default
    const findOne = mock.method(Payment, "findOne", async () => payment)

    const { verifyPaymentForUser } = await import("../services/payments/paymentService.js")
    await assert.rejects(
      () =>
        verifyPaymentForUser("u1", "pay_sig", {
          providerOrderId: "order_ABC",
          providerPaymentId: "pay_XYZ",
          signature: "bad",
        }),
      (err) => err.code === "PAYMENT_SIGNATURE_INVALID",
    )
    assert.notEqual(payment.status, PAYMENT_STATUSES.SUCCEEDED)
    findOne.mock.restore()
  })

  it("duplicate webhook event is ignored", async () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET
    process.env.PAYMENT_PROVIDER = "razorpay"

    const body = JSON.stringify({
      event: "payment.captured",
      created_at: 1,
      payload: {
        payment: { entity: { id: "pay_w", order_id: "order_w", status: "captured" } },
      },
    })
    const signature = crypto.createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex")

    const PaymentWebhookEvent = (await import("../models/PaymentWebhookEvent.js")).default
    let created = 0
    const create = mock.method(PaymentWebhookEvent, "create", async () => {
      created += 1
      if (created > 1) {
        const err = new Error("dup")
        err.code = 11000
        throw err
      }
      return { _id: "w1" }
    })
    const updateOne = mock.method(PaymentWebhookEvent, "updateOne", async () => ({}))
    const Payment = (await import("../models/Payment.js")).default
    const findOne = mock.method(Payment, "findOne", async () => null)

    const { processWebhook } = await import("../services/payments/paymentService.js")
    const first = await processWebhook({
      providerName: "razorpay",
      rawBody: Buffer.from(body),
      signature,
      headers: { "x-razorpay-event-id": "evt_same" },
    })
    const second = await processWebhook({
      providerName: "razorpay",
      rawBody: Buffer.from(body),
      signature,
      headers: { "x-razorpay-event-id": "evt_same" },
    })
    assert.equal(first.duplicate, false)
    assert.equal(second.duplicate, true)

    create.mock.restore()
    updateOne.mock.restore()
    findOne.mock.restore()
  })
})

describe("resolveProviderName Razorpay hard-fail", () => {
  it("throws PAYMENT_PROVIDER_NOT_CONFIGURED when razorpay selected without keys", async () => {
    const prev = {
      PROVIDER: process.env.PAYMENT_PROVIDER,
      ID: process.env.RAZORPAY_KEY_ID,
      SECRET: process.env.RAZORPAY_KEY_SECRET,
    }
    process.env.PAYMENT_PROVIDER = "razorpay"
    delete process.env.RAZORPAY_KEY_ID
    delete process.env.RAZORPAY_KEY_SECRET
    const { resolveProviderName } = await import("../services/payments/providers/index.js")
    assert.throws(() => resolveProviderName(), (err) => err.code === "PAYMENT_PROVIDER_NOT_CONFIGURED")
    process.env.PAYMENT_PROVIDER = prev.PROVIDER
    if (prev.ID) process.env.RAZORPAY_KEY_ID = prev.ID
    else delete process.env.RAZORPAY_KEY_ID
    if (prev.SECRET) process.env.RAZORPAY_KEY_SECRET = prev.SECRET
    else delete process.env.RAZORPAY_KEY_SECRET
  })

  it("selects razorpay when PAYMENT_PROVIDER=razorpay (no stub fallback)", async () => {
    process.env.PAYMENT_PROVIDER = "razorpay"
    process.env.RAZORPAY_KEY_ID = "rzp_test_public"
    process.env.RAZORPAY_KEY_SECRET = "test_secret"
    const { resolveProviderName, getPaymentProvider } = await import(
      "../services/payments/providers/index.js"
    )
    assert.equal(getPaymentProvider().name, "razorpay")
    assert.equal(resolveProviderName(), "razorpay")
  })

  it("requires an explicit provider in production", async () => {
    const previous = {
      NODE_ENV: process.env.NODE_ENV,
      PROVIDER: process.env.PAYMENT_PROVIDER,
    }
    process.env.NODE_ENV = "production"
    delete process.env.PAYMENT_PROVIDER
    const { resolveProviderName } = await import("../services/payments/providers/index.js")
    assert.throws(
      () => resolveProviderName(),
      (err) => err.code === "PAYMENT_PROVIDER_NOT_CONFIGURED",
    )
    process.env.NODE_ENV = previous.NODE_ENV
    if (previous.PROVIDER) process.env.PAYMENT_PROVIDER = previous.PROVIDER
    else delete process.env.PAYMENT_PROVIDER
  })

  it("rejects stub provider in production", async () => {
    const previous = {
      NODE_ENV: process.env.NODE_ENV,
      PROVIDER: process.env.PAYMENT_PROVIDER,
    }
    process.env.NODE_ENV = "production"
    process.env.PAYMENT_PROVIDER = "stub"
    const { resolveProviderName } = await import("../services/payments/providers/index.js")
    assert.throws(() => resolveProviderName(), (err) => err.code === "PAYMENT_PROVIDER_DISABLED")
    process.env.NODE_ENV = previous.NODE_ENV
    if (previous.PROVIDER) process.env.PAYMENT_PROVIDER = previous.PROVIDER
    else delete process.env.PAYMENT_PROVIDER
  })

  it("rejects an unsupported provider", async () => {
    const previous = {
      NODE_ENV: process.env.NODE_ENV,
      PROVIDER: process.env.PAYMENT_PROVIDER,
    }
    process.env.NODE_ENV = "test"
    process.env.PAYMENT_PROVIDER = "unknown"
    const { resolveProviderName } = await import("../services/payments/providers/index.js")
    assert.throws(() => resolveProviderName(), (err) => err.code === "PAYMENT_PROVIDER_UNAVAILABLE")
    process.env.NODE_ENV = previous.NODE_ENV
    if (previous.PROVIDER) process.env.PAYMENT_PROVIDER = previous.PROVIDER
    else delete process.env.PAYMENT_PROVIDER
  })
})
