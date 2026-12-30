/**
 * Razorpay payment provider — Phase 3B.
 * Secrets never leave the server; only RAZORPAY_KEY_ID is returned to clients.
 */
import crypto from "crypto"
import Razorpay from "razorpay"
import { PaymentProvider } from "./PaymentProvider.js"
import { PAYMENT_PROVIDERS } from "../../../constants/payments.js"
import AppError from "../../../utils/AppError.js"
import logger from "../../../logger/index.js"

const log = logger.child({ domain: "payments" })

/** Map Razorpay / upstream SDK errors — never forward as TravelPlan HTTP 401. */
export function wrapRazorpayError(err, fallbackMessage = "Razorpay request failed", meta = {}) {
  if (err instanceof AppError) return err

  const upstream = Number(err?.statusCode || err?.status || 0) || null
  const rzError = err?.error
  const rzObj = rzError && typeof rzError === "object" ? rzError : null
  const description =
    rzObj?.description ||
    (typeof rzError === "string" ? rzError : null) ||
    err?.description ||
    err?.message ||
    fallbackMessage

  const safeDescription = String(description).replace(
    /key_secret|webhook.?secret|password|Authorization/gi,
    "[redacted]",
  )

  log.warn("Razorpay provider error", {
    operation: meta.operation || null,
    provider: PAYMENT_PROVIDERS.RAZORPAY,
    httpStatus: upstream,
    razorpayCode: rzObj?.code || null,
    razorpayDescription: safeDescription,
    razorpayReason: rzObj?.reason || null,
    razorpayField: rzObj?.field || null,
    razorpaySource: rzObj?.source || null,
    razorpayStep: rzObj?.step || null,
    localPlanCode: meta.localPlanCode || null,
  })

  // Subscriptions product often returns bare 401 Unauthorized while Orders still work.
  if (
    upstream === 401 &&
    (meta.operation === "plans.create" ||
      meta.operation === "plans.all" ||
      meta.operation === "plans.fetch" ||
      meta.operation === "subscriptions.create" ||
      meta.operation === "subscriptions.cancel" ||
      /plan|subscription/i.test(String(meta.operation || "")))
  ) {
    return new AppError(
      "Razorpay Subscriptions are not enabled (or not authorized) for these API keys. In the Razorpay Dashboard (Test mode), enable Subscriptions, then retry. Payment Gateway orders may still work without Subscriptions.",
      503,
      "RAZORPAY_SUBSCRIPTIONS_NOT_ENABLED",
      { upstreamStatus: 401, operation: meta.operation || null },
    )
  }

  if (
    upstream === 400 &&
    (rzObj?.field === "period" || /invalid argument for period/i.test(safeDescription))
  ) {
    return new AppError(
      "Invalid Razorpay plan period. Use daily, weekly, monthly, or yearly (with interval). Example: quarterly billing = period monthly + interval 3.",
      400,
      "INVALID_PLAN_CONFIGURATION",
      { upstreamStatus: 400, operation: meta.operation || null, field: "period" },
    )
  }

  let status = 502
  if (upstream === 429) status = 429
  else if (upstream === 503) status = 503
  else if (upstream === 400) status = 400
  else if (upstream && upstream >= 400 && upstream < 600) status = 502

  return new AppError(safeDescription || fallbackMessage, status, "PAYMENT_PROVIDER_ERROR", {
    upstreamStatus: upstream || undefined,
    operation: meta.operation || undefined,
    razorpayCode: rzObj?.code || undefined,
  })
}

/** Build Plans API payload from local catalog (amounts already in paise). */
export function buildRazorpayPlanPayload(plan) {
  if (!plan) throw new AppError("Missing subscription plan", 400, "VALIDATION_ERROR")
  const amount = Number(plan.amount)
  if (!Number.isInteger(amount) || amount < 100) {
    throw new AppError("Plan amount must be at least 100 paise (₹1)", 400, "VALIDATION_ERROR")
  }
  return {
    period: plan.razorpayPeriod,
    interval: Number(plan.razorpayInterval),
    item: {
      name: String(plan.name).slice(0, 255),
      amount,
      currency: String(plan.currency || "INR").toUpperCase(),
      description: String(plan.description || plan.name).slice(0, 255),
    },
    notes: {
      localPlanCode: String(plan.code),
      testOnly: plan.testOnly ? "true" : "false",
    },
  }
}

function timingSafeEqualHex(a, b) {
  const aa = String(a || "")
  const bb = String(b || "")
  const bufA = Buffer.from(aa)
  const bufB = Buffer.from(bb)
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

/** Exported for unit tests — HMAC SHA256(orderId|paymentId). */
export function verifyRazorpayCheckoutSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) {
    return { ok: false, reason: "missing_signature_fields" }
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex")
  if (!timingSafeEqualHex(expected, signature)) {
    return { ok: false, reason: "invalid_signature" }
  }
  return { ok: true, expected: undefined }
}

/** Exported for unit tests — HMAC SHA256(raw webhook body). */
export function verifyRazorpayWebhookSignature({ rawBody, signature, secret }) {
  if (!secret || !signature) {
    return { ok: false, reason: "missing_webhook_signature" }
  }
  const bodyStr = Buffer.isBuffer(rawBody)
    ? rawBody.toString("utf8")
    : typeof rawBody === "string"
      ? rawBody
      : JSON.stringify(rawBody || {})
  const expected = crypto.createHmac("sha256", secret).update(bodyStr).digest("hex")
  if (!timingSafeEqualHex(expected, signature)) {
    return { ok: false, reason: "invalid_webhook_signature" }
  }
  return { ok: true }
}

function parseWebhookPayload(rawBody, parsedBody) {
  if (parsedBody && typeof parsedBody === "object") return parsedBody
  try {
    const text = Buffer.isBuffer(rawBody)
      ? rawBody.toString("utf8")
      : typeof rawBody === "string"
        ? rawBody
        : ""
    return text ? JSON.parse(text) : {}
  } catch {
    return null
  }
}

export class RazorpayPaymentProvider extends PaymentProvider {
  constructor(clientFactory) {
    super()
    this._clientFactory = clientFactory || null
  }

  get name() {
    return PAYMENT_PROVIDERS.RAZORPAY
  }

  #configured() {
    return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
  }

  #assertReady() {
    if (!this.#configured()) {
      throw new AppError(
        "Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.",
        503,
        "PAYMENT_PROVIDER_NOT_CONFIGURED",
      )
    }
  }

  #client() {
    this.#assertReady()
    if (this._clientFactory) return this._clientFactory()
    return new Razorpay({
      key_id: String(process.env.RAZORPAY_KEY_ID || "").trim(),
      key_secret: String(process.env.RAZORPAY_KEY_SECRET || "").trim(),
    })
  }

  async createOrder({ amount, currency, receipt, notes }) {
    this.#assertReady()
    const client = this.#client()
    let order
    try {
      order = await client.orders.create({
        amount: Number(amount),
        currency: String(currency || "INR").toUpperCase(),
        receipt: String(receipt || "").slice(0, 40),
        notes: notes || {},
      })
    } catch (err) {
      throw wrapRazorpayError(err, "Failed to create Razorpay order", { operation: "orders.create" })
    }

    log.info("Razorpay order created", {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      // never log secrets
    })

    return {
      provider: this.name,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      receipt: order.receipt || receipt || null,
      notes: order.notes || notes || {},
      checkout: {
        mode: "razorpay",
        keyId: process.env.RAZORPAY_KEY_ID,
      },
    }
  }

  /**
   * Server-side Checkout signature verification.
   * Does not trust client success flags — only HMAC of orderId|paymentId.
   */
  async verifyPayment({ providerOrderId, providerPaymentId, signature }) {
    this.#assertReady()
    const result = verifyRazorpayCheckoutSignature({
      orderId: providerOrderId,
      paymentId: providerPaymentId,
      signature,
      secret: process.env.RAZORPAY_KEY_SECRET,
    })
    if (!result.ok) {
      log.warn("Razorpay payment signature rejected", { reason: result.reason })
      return { ok: false, reason: result.reason }
    }
    return {
      ok: true,
      provider: this.name,
      orderId: providerOrderId,
      paymentId: providerPaymentId,
      signatureValid: true,
    }
  }

  async verifyWebhook({ rawBody, signature, headers, body }) {
    this.#assertReady()
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET
    if (!webhookSecret) {
      throw new AppError(
        "Razorpay webhook secret is not configured. Set RAZORPAY_WEBHOOK_SECRET.",
        503,
        "PAYMENT_PROVIDER_NOT_CONFIGURED",
      )
    }

    const headerSig =
      signature ||
      headers?.["x-razorpay-signature"] ||
      headers?.["X-Razorpay-Signature"]

    const sigCheck = verifyRazorpayWebhookSignature({
      rawBody,
      signature: headerSig,
      secret: webhookSecret,
    })
    if (!sigCheck.ok) {
      log.warn("Razorpay webhook signature rejected", { reason: sigCheck.reason })
      return { ok: false, reason: sigCheck.reason, signatureValid: false }
    }

    const payload = parseWebhookPayload(rawBody, body)
    if (!payload) {
      return { ok: false, reason: "invalid_json", signatureValid: true }
    }

    const eventType = String(payload.event || "")
    const paymentEntity =
      payload.payload?.payment?.entity ||
      payload.payload?.payment ||
      null
    const orderEntity = payload.payload?.order?.entity || payload.payload?.order || null
    const subscriptionEntity =
      payload.payload?.subscription?.entity ||
      payload.payload?.subscription ||
      null

    const orderId =
      paymentEntity?.order_id ||
      orderEntity?.id ||
      null
    const paymentId = paymentEntity?.id || null
    const subscriptionId =
      subscriptionEntity?.id ||
      paymentEntity?.subscription_id ||
      null
    const paymentStatus = String(paymentEntity?.status || orderEntity?.status || "").toLowerCase()
    const subscriptionStatus = String(subscriptionEntity?.status || "").toLowerCase()

    let status = "unknown"
    let domain = "payment"
    if (String(eventType).startsWith("subscription.")) {
      domain = "subscription"
      if (
        eventType === "subscription.activated" ||
        eventType === "subscription.charged" ||
        subscriptionStatus === "active"
      ) {
        status = "succeeded"
      } else if (eventType === "subscription.authenticated" || subscriptionStatus === "authenticated") {
        status = "trialing"
      } else if (eventType === "subscription.cancelled" || subscriptionStatus === "cancelled") {
        status = "cancelled"
      } else if (eventType === "subscription.completed" || subscriptionStatus === "completed") {
        status = "completed"
      } else if (eventType === "subscription.halted" || subscriptionStatus === "halted") {
        status = "past_due"
      } else if (eventType === "subscription.pending") {
        status = "past_due"
      } else {
        status = subscriptionStatus || "unknown"
      }
    } else if (
      eventType === "payment.captured" ||
      eventType === "order.paid" ||
      paymentStatus === "captured" ||
      paymentStatus === "paid"
    ) {
      status = "succeeded"
      if (subscriptionId) domain = "subscription"
    } else if (eventType === "payment.failed" || paymentStatus === "failed") {
      status = "failed"
    }

    const headerEventId =
      headers?.["x-razorpay-event-id"] || headers?.["X-Razorpay-Event-Id"] || ""
    const eventId =
      String(headerEventId) ||
      `${eventType}:${subscriptionId || ""}:${orderId || ""}:${paymentId || ""}:${payload.created_at || ""}`

    return {
      ok: true,
      provider: this.name,
      signatureValid: true,
      eventId,
      eventType,
      domain,
      orderId,
      paymentId,
      subscriptionId,
      subscriptionStatus: subscriptionStatus || null,
      status,
      subscriptionEntity: subscriptionEntity
        ? {
            id: subscriptionEntity.id,
            status: subscriptionEntity.status,
            current_start: subscriptionEntity.current_start,
            current_end: subscriptionEntity.current_end,
            charge_at: subscriptionEntity.charge_at,
            start_at: subscriptionEntity.start_at,
            end_at: subscriptionEntity.end_at,
            plan_id: subscriptionEntity.plan_id,
          }
        : null,
    }
  }

  /**
   * Create or reuse a Razorpay Plan for a local subscription catalog entry.
   */
  async createOrGetPlan(plan) {
    this.#assertReady()
    const client = this.#client()
    const payload = buildRazorpayPlanPayload(plan)
    let created
    try {
      created = await client.plans.create(payload)
    } catch (err) {
      throw wrapRazorpayError(err, "Failed to create Razorpay plan", {
        operation: "plans.create",
        localPlanCode: plan?.code,
      })
    }
    log.info("Razorpay plan created", {
      planId: created.id,
      localPlanCode: plan.code,
      amount: created.item?.amount ?? plan.amount,
      period: created.period,
      interval: created.interval,
    })
    return {
      planId: created.id,
      amount: created.item?.amount ?? plan.amount,
      currency: plan.currency,
      period: created.period || payload.period,
      interval: created.interval ?? payload.interval,
      payload,
    }
  }

  async fetchPlan(providerPlanId) {
    this.#assertReady()
    const client = this.#client()
    let plan
    try {
      plan = await client.plans.fetch(providerPlanId)
    } catch (err) {
      throw wrapRazorpayError(err, "Failed to fetch Razorpay plan", {
        operation: "plans.fetch",
      })
    }
    return {
      planId: plan.id,
      amount: plan.item?.amount ?? null,
      currency: plan.item?.currency || null,
      period: plan.period || null,
      interval: plan.interval != null ? Number(plan.interval) : null,
      name: plan.item?.name || null,
    }
  }

  /** Returns true when a provider plan matches the local catalog entry. */
  planMatchesCatalog(providerPlan, catalogPlan) {
    if (!providerPlan?.planId || !catalogPlan) return false
    if (Number(providerPlan.amount) !== Number(catalogPlan.amount)) return false
    if (String(providerPlan.period) !== String(catalogPlan.razorpayPeriod)) return false
    if (Number(providerPlan.interval) !== Number(catalogPlan.razorpayInterval)) return false
    const cur = String(providerPlan.currency || "INR").toUpperCase()
    const expected = String(catalogPlan.currency || "INR").toUpperCase()
    return cur === expected
  }

  /**
   * Create a Razorpay Subscription with trial via start_at (seconds since epoch).
   */
  async createSubscription({
    planId,
    totalCount,
    trialDays = 3,
    notes = {},
    customerNotify = 1,
  }) {
    this.#assertReady()
    const client = this.#client()
    const trialSecs = Math.max(0, Number(trialDays) || 0) * 24 * 60 * 60
    const startAt = Math.floor(Date.now() / 1000) + trialSecs
    let sub
    try {
      sub = await client.subscriptions.create({
        plan_id: planId,
        total_count: Number(totalCount) || 12,
        quantity: 1,
        customer_notify: customerNotify,
        start_at: startAt,
        notes,
      })
    } catch (err) {
      throw wrapRazorpayError(err, "Failed to create Razorpay subscription", {
        operation: "subscriptions.create",
        localPlanCode: notes?.localPlanCode,
      })
    }
    log.info("Razorpay subscription created", {
      subscriptionId: sub.id,
      planId,
      status: sub.status,
    })
    return {
      provider: this.name,
      subscriptionId: sub.id,
      planId: sub.plan_id || planId,
      status: sub.status,
      startAt: sub.start_at ? new Date(sub.start_at * 1000) : new Date(startAt * 1000),
      checkout: {
        mode: "razorpay_subscription",
        keyId: String(process.env.RAZORPAY_KEY_ID || "").trim(),
        subscriptionId: sub.id,
      },
    }
  }

  async cancelSubscription({ providerSubscriptionId, cancelAtCycleEnd = true }) {
    this.#assertReady()
    const client = this.#client()
    let sub
    try {
      sub = await client.subscriptions.cancel(providerSubscriptionId, cancelAtCycleEnd)
    } catch (err) {
      throw wrapRazorpayError(err, "Failed to cancel Razorpay subscription", {
        operation: "subscriptions.cancel",
      })
    }
    return {
      provider: this.name,
      subscriptionId: sub.id,
      status: sub.status,
      cancelAtCycleEnd: Boolean(cancelAtCycleEnd),
    }
  }

  async fetchSubscription(providerSubscriptionId) {
    this.#assertReady()
    const client = this.#client()
    let sub
    try {
      sub = await client.subscriptions.fetch(providerSubscriptionId)
    } catch (err) {
      throw wrapRazorpayError(err, "Failed to fetch Razorpay subscription", {
        operation: "subscriptions.fetch",
      })
    }
    return {
      provider: this.name,
      subscriptionId: sub.id,
      planId: sub.plan_id,
      status: sub.status,
      currentStart: sub.current_start ? new Date(sub.current_start * 1000) : null,
      currentEnd: sub.current_end ? new Date(sub.current_end * 1000) : null,
      chargeAt: sub.charge_at ? new Date(sub.charge_at * 1000) : null,
      startAt: sub.start_at ? new Date(sub.start_at * 1000) : null,
      endAt: sub.end_at ? new Date(sub.end_at * 1000) : null,
    }
  }

  async refundPayment({ providerPaymentId, amount }) {
    this.#assertReady()
    const client = this.#client()
    const payload = amount != null ? { amount: Number(amount) } : {}
    const refund = await client.payments.refund(providerPaymentId, payload)
    return {
      ok: true,
      provider: this.name,
      refundId: refund.id,
      paymentId: providerPaymentId,
      status: refund.status,
    }
  }

  async getPaymentStatus({ providerPaymentId, providerOrderId }) {
    this.#assertReady()
    const client = this.#client()
    if (providerPaymentId) {
      const payment = await client.payments.fetch(providerPaymentId)
      return {
        provider: this.name,
        paymentId: payment.id,
        orderId: payment.order_id || providerOrderId || null,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
      }
    }
    if (providerOrderId) {
      const order = await client.orders.fetch(providerOrderId)
      return {
        provider: this.name,
        orderId: order.id,
        paymentId: null,
        status: order.status,
        amount: order.amount,
        currency: order.currency,
      }
    }
    return { provider: this.name, status: "unknown" }
  }
}

export default RazorpayPaymentProvider
