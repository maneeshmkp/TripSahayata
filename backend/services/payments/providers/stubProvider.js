/**
 * Development/test payment provider.
 * Isolated: never selected as production provider unless explicitly allowed.
 * Does not claim real money movement.
 */
import crypto from "crypto"
import { PaymentProvider } from "./PaymentProvider.js"
import { PAYMENT_PROVIDERS } from "../../../constants/payments.js"
import AppError from "../../../utils/AppError.js"

function stubAllowed() {
  if (process.env.NODE_ENV === "production") return false
  return process.env.PAYMENT_ALLOW_STUB === "true"
}

function verifyStubSignature(value, signature, secret) {
  const expected = crypto.createHmac("sha256", secret).update(value).digest("hex")
  const provided = String(signature || "")
  const expectedBuffer = Buffer.from(expected)
  const providedBuffer = Buffer.from(provided)
  if (expectedBuffer.length !== providedBuffer.length) return false
  return crypto.timingSafeEqual(expectedBuffer, providedBuffer)
}

export class StubPaymentProvider extends PaymentProvider {
  get name() {
    return PAYMENT_PROVIDERS.STUB
  }

  assertAllowed() {
    if (!stubAllowed()) {
      throw new AppError(
        "Stub payment provider is disabled in this environment",
        503,
        "PAYMENT_PROVIDER_DISABLED",
      )
    }
  }

  async createOrder({ amount, currency, receipt, notes }) {
    this.assertAllowed()
    const orderId = `order_stub_${crypto.randomBytes(8).toString("hex")}`
    return {
      provider: this.name,
      orderId,
      amount,
      currency,
      receipt: receipt || null,
      notes: notes || {},
      // Checkout hints for future frontend (not a real payment)
      checkout: {
        mode: "stub",
        message: "Stub provider — no real charge. Phase 3B integrates Razorpay Checkout.",
      },
    }
  }

  /**
   * Server-side verify. Client may send stubPaymentId; we only accept known stub patterns.
   * Never trusts a bare "success: true" from the client.
   */
  async verifyPayment({ providerOrderId, providerPaymentId, signature }) {
    this.assertAllowed()
    if (!providerOrderId || !String(providerOrderId).startsWith("order_stub_")) {
      return { ok: false, reason: "invalid_stub_order" }
    }
    const paymentId =
      providerPaymentId && String(providerPaymentId).startsWith("pay_stub_")
        ? providerPaymentId
        : `pay_stub_${crypto.randomBytes(8).toString("hex")}`

    const secret = String(process.env.PAYMENT_STUB_SECRET || "").trim()
    if (!secret) {
      return { ok: false, reason: "missing_stub_secret", signatureValid: false }
    }
    if (!signature) {
      return { ok: false, reason: "missing_signature", signatureValid: false }
    }
    if (!verifyStubSignature(providerOrderId, signature, secret)) {
      return { ok: false, reason: "invalid_stub_signature", signatureValid: false }
    }

    return {
      ok: true,
      provider: this.name,
      orderId: providerOrderId,
      paymentId,
      signatureValid: true,
    }
  }

  async verifyWebhook({ rawBody, signature, headers }) {
    this.assertAllowed()
    const secret = String(process.env.PAYMENT_STUB_SECRET || "").trim()
    if (!secret) {
      return { ok: false, reason: "missing_webhook_secret", signatureValid: false }
    }
    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "")
    const headerSig = signature || headers?.["x-stub-signature"] || headers?.["x-payment-signature"]
    const signatureValid = Boolean(headerSig) && verifyStubSignature(bodyStr, headerSig, secret)

    let payload = {}
    try {
      payload = JSON.parse(bodyStr || "{}")
    } catch {
      return { ok: false, reason: "invalid_json", signatureValid: false }
    }

    if (!signatureValid) {
      return { ok: false, reason: "invalid_signature", signatureValid: false }
    }

    return {
      ok: true,
      provider: this.name,
      signatureValid,
      eventId: String(
        payload.eventId ||
          payload.id ||
          crypto.createHash("sha256").update(bodyStr || "").digest("hex").slice(0, 32),
      ),
      eventType: String(payload.eventType || payload.event || "payment.captured"),
      orderId: payload.orderId || payload.providerOrderId || null,
      paymentId: payload.paymentId || payload.providerPaymentId || null,
      status: payload.status || "succeeded",
    }
  }

  async refundPayment({ providerPaymentId }) {
    this.assertAllowed()
    return {
      ok: true,
      provider: this.name,
      refundId: `rfnd_stub_${crypto.randomBytes(6).toString("hex")}`,
      paymentId: providerPaymentId,
    }
  }

  async getPaymentStatus({ providerPaymentId, providerOrderId }) {
    this.assertAllowed()
    return {
      provider: this.name,
      orderId: providerOrderId || null,
      paymentId: providerPaymentId || null,
      status: "unknown",
    }
  }

  async createOrGetPlan() {
    throw new AppError(
      "Stub provider does not support Razorpay subscriptions. Set PAYMENT_PROVIDER=razorpay.",
      503,
      "PAYMENT_PROVIDER_UNAVAILABLE",
    )
  }

  async createSubscription() {
    throw new AppError(
      "Stub provider does not support Razorpay subscriptions. Set PAYMENT_PROVIDER=razorpay.",
      503,
      "PAYMENT_PROVIDER_UNAVAILABLE",
    )
  }

  async cancelSubscription() {
    throw new AppError(
      "Stub provider does not support Razorpay subscriptions. Set PAYMENT_PROVIDER=razorpay.",
      503,
      "PAYMENT_PROVIDER_UNAVAILABLE",
    )
  }
}

export default StubPaymentProvider
