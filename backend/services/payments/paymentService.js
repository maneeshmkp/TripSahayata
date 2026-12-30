/**
 * Payment service — create, list, cancel, verify, webhook processing.
 * Multi-replica safe via Mongo unique indexes + atomic status updates.
 */
import Payment from "../../models/Payment.js"
import PaymentWebhookEvent from "../../models/PaymentWebhookEvent.js"
import AppError from "../../utils/AppError.js"
import logger from "../../logger/index.js"
import {
  PAYMENT_STATUSES,
  PAYMENT_PROVIDERS,
  getPaymentProduct,
  listPaymentProducts,
} from "../../constants/payments.js"
import {
  assertPaymentTransition,
  isSuccessfulPaymentStatus,
} from "./paymentStateMachine.js"
import { getPaymentProvider, resolveProviderName } from "./providers/index.js"
import { activateEntitlementFromPayment } from "./entitlementService.js"
import { publishAsync } from "../../events/index.js"
import { DOMAIN_EVENTS } from "../../events/catalog.js"

const log = logger.child({ domain: "payments" })

function publicCheckoutFields(payment, { reused = false, extra = {} } = {}) {
  return {
    provider: payment.provider,
    orderId: payment.providerOrderId || null,
    amount: payment.amount,
    currency: payment.currency,
    // Public key only — never KEY_SECRET / WEBHOOK_SECRET
    keyId:
      payment.provider === PAYMENT_PROVIDERS.RAZORPAY
        ? process.env.RAZORPAY_KEY_ID || null
        : payment.provider === PAYMENT_PROVIDERS.STUB
          ? null
          : process.env.RAZORPAY_KEY_ID || null,
    reused: Boolean(reused),
    ...extra,
  }
}

function serializePayment(doc) {
  if (!doc) return null
  const o = typeof doc.toObject === "function" ? doc.toObject() : doc
  return {
    id: String(o._id),
    userId: String(o.userId),
    tenantId: o.tenantId ? String(o.tenantId) : null,
    productCode: o.productCode,
    tripId: o.tripId ? String(o.tripId) : null,
    amount: o.amount,
    currency: o.currency,
    status: o.status,
    provider: o.provider,
    providerOrderId: o.providerOrderId || null,
    providerPaymentId: o.providerPaymentId || null,
    description: o.description || "",
    failureReason: o.failureReason || null,
    paidAt: o.paidAt || null,
    refundedAt: o.refundedAt || null,
    cancelledAt: o.cancelledAt || null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    idempotencyKey: o.idempotencyKey || null,
  }
}

async function transitionPayment(payment, toStatus, patch = {}) {
  assertPaymentTransition(payment.status, toStatus)
  const from = payment.status
  payment.status = toStatus
  Object.assign(payment, patch)
  if (toStatus === PAYMENT_STATUSES.SUCCEEDED && !payment.paidAt) {
    payment.paidAt = new Date()
  }
  if (toStatus === PAYMENT_STATUSES.CANCELLED && !payment.cancelledAt) {
    payment.cancelledAt = new Date()
  }
  if (toStatus === PAYMENT_STATUSES.REFUNDED && !payment.refundedAt) {
    payment.refundedAt = new Date()
  }
  await payment.save()
  log.info("Payment status transition", {
    paymentId: String(payment._id),
    from,
    to: toStatus,
  })
  return payment
}

/**
 * Atomic succeed path used by verify + webhook — idempotent entitlement activation.
 */
export async function markPaymentSucceeded(payment, { providerPaymentId, providerWebhookEventId } = {}) {
  if (isSuccessfulPaymentStatus(payment.status)) {
    const ent = await activateEntitlementFromPayment(payment)
    return { payment, entitlement: ent, alreadySucceeded: true }
  }

  // Conditional update to win races across replicas
  const filter = {
    _id: payment._id,
    status: { $in: [PAYMENT_STATUSES.PENDING, PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.PROCESSING] },
  }
  const update = {
    $set: {
      status: PAYMENT_STATUSES.SUCCEEDED,
      paidAt: new Date(),
      ...(providerPaymentId ? { providerPaymentId } : {}),
      ...(providerWebhookEventId ? { providerWebhookEventId } : {}),
      failureReason: null,
    },
  }

  let updated = await Payment.findOneAndUpdate(filter, update, { new: true })
  if (!updated) {
    // Another replica may have succeeded already
    updated = await Payment.findById(payment._id)
    if (!isSuccessfulPaymentStatus(updated?.status)) {
      throw new AppError("Unable to mark payment succeeded from current status", 409, "INVALID_PAYMENT_TRANSITION", {
        status: updated?.status,
      })
    }
    const ent = await activateEntitlementFromPayment(updated)
    return { payment: updated, entitlement: ent, alreadySucceeded: true }
  }

  // Validate transition semantics against previous status (already applied atomically)
  const ent = await activateEntitlementFromPayment(updated)

  try {
    await publishAsync(
      DOMAIN_EVENTS.PAYMENT_SUCCEEDED,
      {
        paymentId: String(updated._id),
        userId: String(updated.userId),
        productCode: updated.productCode,
        amount: updated.amount,
        currency: updated.currency,
      },
      {
        source: "paymentService",
        userId: String(updated.userId),
        dedupeKey: `payment:succeeded:${updated._id}`,
      },
    )
  } catch {
    /* ignore */
  }

  return { payment: updated, entitlement: ent, alreadySucceeded: false }
}

export function getCatalog() {
  return listPaymentProducts()
}

/** Abandoned Razorpay Checkout orders older than this should not be reused for UPI QR. */
const CHECKOUT_REUSE_MAX_AGE_MS = 20 * 60 * 1000

function isReusableCheckoutPayment(existing, product, expectedAmount = null) {
  if (!existing || !product) return false
  if (
    existing.status !== PAYMENT_STATUSES.PENDING &&
    existing.status !== PAYMENT_STATUSES.CREATED
  ) {
    return false
  }
  if (String(existing.productCode) !== String(product.code)) return false
  const expected =
    expectedAmount != null ? Number(expectedAmount) : Number(product.amount)
  if (Number(existing.amount) !== expected) return false
  if (String(existing.currency || "").toUpperCase() !== String(product.currency || "INR").toUpperCase()) {
    return false
  }
  if (!existing.providerOrderId) return false
  if (isSuccessfulPaymentStatus(existing.status)) return false
  const createdAt = existing.createdAt ? new Date(existing.createdAt).getTime() : 0
  if (!createdAt || Date.now() - createdAt > CHECKOUT_REUSE_MAX_AGE_MS) return false
  return true
}

/**
 * Create a payment + provider order.
 * `pricedAmount` / `pricingMeta` must come from server-side coupon validation only —
 * never from a client-supplied final price alone.
 */
export async function createPayment(
  user,
  { productCode, tripId, idempotencyKey, description, pricedAmount = null, pricingMeta = null } = {},
) {
  if (!idempotencyKey || String(idempotencyKey).trim().length < 8) {
    throw new AppError("Idempotency-Key header is required (min 8 chars)", 400, "IDEMPOTENCY_KEY_REQUIRED")
  }
  const key = String(idempotencyKey).trim().slice(0, 128)
  const product = getPaymentProduct(productCode)
  if (!product) {
    throw new AppError("Unknown payment product", 400, "VALIDATION_ERROR", { productCode })
  }

  const catalogAmount = Number(product.amount)
  let amount = catalogAmount
  let metaExtra = {}
  if (pricedAmount != null) {
    amount = Number(pricedAmount)
    if (!Number.isFinite(amount) || amount < 1 || amount > catalogAmount) {
      throw new AppError("Invalid priced amount for product", 400, "PAYMENT_AMOUNT_INVALID")
    }
    if (amount < catalogAmount) {
      if (!pricingMeta?.couponCode || Number(pricingMeta.discountPaise) <= 0) {
        throw new AppError("Discounted amount requires a validated coupon", 400, "COUPON_REQUIRED")
      }
      if (Number(pricingMeta.finalAmountPaise) !== amount) {
        throw new AppError("Coupon quote does not match payable amount", 400, "COUPON_QUOTE_MISMATCH")
      }
      metaExtra = {
        couponCode: String(pricingMeta.couponCode).toUpperCase(),
        discountPaise: Number(pricingMeta.discountPaise),
        catalogAmountPaise: catalogAmount,
        finalAmountPaise: amount,
      }
    }
  }

  // Fast path: existing logical payment — only reuse when still a valid unpaid checkout
  const existing = await Payment.findOne({ userId: user._id, idempotencyKey: key })
  if (existing) {
    if (isSuccessfulPaymentStatus(existing.status)) {
      log.info("Checkout idempotency hit already-succeeded payment", {
        paymentId: String(existing._id),
        productCode: existing.productCode,
        amount: existing.amount,
        status: existing.status,
      })
      return {
        payment: serializePayment(existing),
        checkout: null,
        reused: true,
        alreadyPaid: true,
      }
    }
    if (isReusableCheckoutPayment(existing, product, amount)) {
      log.info("Checkout order reused", {
        paymentId: String(existing._id),
        orderId: existing.providerOrderId,
        productCode: existing.productCode,
        amount: existing.amount,
        currency: existing.currency,
        status: existing.status,
        reused: true,
      })
      return {
        payment: serializePayment(existing),
        checkout: publicCheckoutFields(existing, { reused: true }),
        reused: true,
      }
    }

    // Stale / mismatched idempotency row — cancel if possible, then require a new key
    if (
      existing.status === PAYMENT_STATUSES.PENDING ||
      existing.status === PAYMENT_STATUSES.CREATED ||
      existing.status === PAYMENT_STATUSES.PROCESSING
    ) {
      try {
        if (existing.status !== PAYMENT_STATUSES.PROCESSING) {
          await transitionPayment(existing, PAYMENT_STATUSES.CANCELLED, {
            failureReason: "stale_checkout_replaced",
          })
        }
      } catch {
        /* ignore — client will retry with a new idempotency key */
      }
    }

    throw new AppError(
      "Previous checkout session is no longer valid. Please try payment again.",
      409,
      "CHECKOUT_SESSION_STALE",
      { paymentId: String(existing._id), status: existing.status },
    )
  }

  const provider = getPaymentProvider()
  const providerName = resolveProviderName()

  let payment
  try {
    payment = await Payment.create({
      userId: user._id,
      tenantId: user.tenantId || null,
      productCode: product.code,
      tripId: tripId || null,
      amount,
      currency: product.currency,
      status: PAYMENT_STATUSES.PENDING,
      provider: providerName,
      idempotencyKey: key,
      description: description || product.description || product.name,
      metadata: { capability: product.capability, ...metaExtra },
    })
  } catch (err) {
    if (err?.code === 11000) {
      const raced = await Payment.findOne({ userId: user._id, idempotencyKey: key })
      if (raced) {
        if (isSuccessfulPaymentStatus(raced.status)) {
          return {
            payment: serializePayment(raced),
            checkout: null,
            reused: true,
            alreadyPaid: true,
          }
        }
        if (isReusableCheckoutPayment(raced, product, amount)) {
          return {
            payment: serializePayment(raced),
            checkout: publicCheckoutFields(raced, { reused: true }),
            reused: true,
          }
        }
        throw new AppError(
          "Previous checkout session is no longer valid. Please try payment again.",
          409,
          "CHECKOUT_SESSION_STALE",
          { paymentId: String(raced._id), status: raced.status },
        )
      }
    }
    throw err
  }

  const order = await provider.createOrder({
    amount: payment.amount,
    currency: payment.currency,
    receipt: String(payment._id),
    notes: {
      paymentId: String(payment._id),
      productCode: product.code,
      userId: String(user._id),
      ...(metaExtra.couponCode ? { couponCode: metaExtra.couponCode } : {}),
    },
  })

  // Never trust client amounts — order must match server payment amount (catalog or coupon quote)
  if (Number(order.amount) !== Number(payment.amount)) {
    log.error("Razorpay order amount mismatch vs payment record", {
      paymentId: String(payment._id),
      productCode: product.code,
      paymentAmount: payment.amount,
      catalogAmount,
      orderAmount: order.amount,
    })
    throw new AppError("Payment order amount mismatch", 502, "PAYMENT_PROVIDER_ERROR")
  }

  await transitionPayment(payment, PAYMENT_STATUSES.CREATED, {
    providerOrderId: order.orderId,
    metadata: {
      ...(payment.metadata || {}),
      capability: product.capability,
      ...metaExtra,
      providerCheckout: order.checkout || null,
    },
  })

  log.info("Premium/payment checkout order ready", {
    paymentId: String(payment._id),
    orderId: order.orderId,
    productCode: product.code,
    amount: payment.amount,
    currency: payment.currency,
    provider: providerName,
    couponCode: metaExtra.couponCode || null,
    keyIdPrefix: String(process.env.RAZORPAY_KEY_ID || "").slice(0, 12),
    reused: false,
  })

  try {
    await publishAsync(
      DOMAIN_EVENTS.PAYMENT_CREATED,
      { paymentId: String(payment._id), userId: String(user._id), productCode: product.code },
      {
        source: "paymentService",
        userId: String(user._id),
        dedupeKey: `payment:created:${payment._id}`,
      },
    )
  } catch {
    /* ignore */
  }

  return {
    payment: serializePayment(payment),
    checkout: publicCheckoutFields(payment, {
      reused: false,
      // Do not spread provider checkout extras over authoritative amount/orderId
      extra: {
        mode: order.checkout?.mode || null,
      },
    }),
    reused: false,
  }
}

export async function listPaymentsForUser(userId, { limit = 50 } = {}) {
  const rows = await Payment.find({ userId })
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 50, 100))
  return rows.map(serializePayment)
}

export async function getPaymentForUser(userId, paymentId) {
  const payment = await Payment.findOne({ _id: paymentId, userId })
  if (!payment) {
    throw new AppError("Payment not found", 404, "NOT_FOUND")
  }
  return serializePayment(payment)
}

export async function cancelPaymentForUser(userId, paymentId) {
  const payment = await Payment.findOne({ _id: paymentId, userId })
  if (!payment) {
    throw new AppError("Payment not found", 404, "NOT_FOUND")
  }
  if (
    payment.status === PAYMENT_STATUSES.SUCCEEDED ||
    payment.status === PAYMENT_STATUSES.REFUNDED
  ) {
    throw new AppError("Cannot cancel a completed payment", 409, "INVALID_PAYMENT_TRANSITION")
  }
  if (payment.status === PAYMENT_STATUSES.CANCELLED) {
    return serializePayment(payment)
  }
  await transitionPayment(payment, PAYMENT_STATUSES.CANCELLED)
  return serializePayment(payment)
}

/**
 * Client-assisted verify — still requires provider verification. Does not trust client success flag.
 */
export async function verifyPaymentForUser(userId, paymentId, clientPayload = {}) {
  const payment = await Payment.findOne({ _id: paymentId, userId })
  if (!payment) {
    throw new AppError("Payment not found", 404, "NOT_FOUND")
  }

  const product = getPaymentProduct(payment.productCode)
  if (product) {
    const catalog = Number(product.amount)
    const paid = Number(payment.amount)
    const couponCode = payment.metadata?.couponCode
    const ok =
      paid === catalog ||
      (couponCode &&
        paid >= 1 &&
        paid < catalog &&
        Number(payment.metadata?.finalAmountPaise) === paid)
    if (!ok) {
      throw new AppError("Payment amount does not match product catalog", 409, "PAYMENT_AMOUNT_MISMATCH")
    }
  }

  const clientOrderId = clientPayload.providerOrderId || null
  if (
    clientOrderId &&
    payment.providerOrderId &&
    String(clientOrderId) !== String(payment.providerOrderId)
  ) {
    throw new AppError("Order ID does not match this payment", 400, "PAYMENT_ORDER_MISMATCH")
  }

  if (isSuccessfulPaymentStatus(payment.status)) {
    const ent = await activateEntitlementFromPayment(payment)
    return {
      payment: serializePayment(payment),
      verified: true,
      alreadySucceeded: true,
      entitlementActivated: Boolean(ent?.entitlement),
    }
  }

  if (
    payment.status === PAYMENT_STATUSES.FAILED ||
    payment.status === PAYMENT_STATUSES.CANCELLED ||
    payment.status === PAYMENT_STATUSES.REFUNDED
  ) {
    throw new AppError("Payment is not verifiable in its current status", 409, "INVALID_PAYMENT_TRANSITION", {
      status: payment.status,
    })
  }

  const provider = getPaymentProvider(payment.provider)
  if (payment.status === PAYMENT_STATUSES.CREATED) {
    await transitionPayment(payment, PAYMENT_STATUSES.PROCESSING)
  }

  const result = await provider.verifyPayment({
    providerOrderId: payment.providerOrderId || clientPayload.providerOrderId,
    providerPaymentId: clientPayload.providerPaymentId,
    signature: clientPayload.signature,
  })

  if (!result?.ok) {
    const reason = result?.reason || "verification_failed"
    // Invalid / missing signature: do not permanently fail — allow retry after checkout
    if (
      reason === "invalid_signature" ||
      reason === "missing_signature_fields" ||
      reason === "missing_signature"
    ) {
      throw new AppError("Payment signature verification failed", 400, "PAYMENT_SIGNATURE_INVALID", {
        reason,
      })
    }
    await transitionPayment(payment, PAYMENT_STATUSES.FAILED, {
      failureReason: reason,
    })
    return {
      payment: serializePayment(payment),
      verified: false,
      alreadySucceeded: false,
      entitlementActivated: false,
    }
  }

  const marked = await markPaymentSucceeded(payment, {
    providerPaymentId: result.paymentId,
  })

  return {
    payment: serializePayment(marked.payment),
    verified: true,
    alreadySucceeded: marked.alreadySucceeded,
    entitlementActivated: Boolean(marked.entitlement?.entitlement),
  }
}

/**
 * Webhook processing — signature checked by provider; eventId deduped in Mongo.
 */
export async function processWebhook({ providerName, rawBody, signature, headers, parsedBody }) {
  const configuredProviderName = resolveProviderName()
  const requestedProviderName = String(providerName || "").trim().toLowerCase()
  if (requestedProviderName && requestedProviderName !== configuredProviderName) {
    throw new AppError(
      "Webhook provider does not match the configured payment provider",
      400,
      "PAYMENT_PROVIDER_MISMATCH",
    )
  }
  const provider = getPaymentProvider(configuredProviderName)
  const verified = await provider.verifyWebhook({
    rawBody,
    signature,
    headers,
    body: parsedBody,
  })

  if (!verified?.ok) {
    log.warn("Payment webhook rejected", {
      provider: provider.name,
      reason: verified?.reason || "unknown",
      signatureValid: verified?.signatureValid,
    })
    throw new AppError("Webhook verification failed", 401, "WEBHOOK_VERIFICATION_FAILED")
  }

  const eventId = verified.eventId || `anon_${Date.now()}`
  try {
    await PaymentWebhookEvent.create({
      provider: provider.name,
      eventId,
      eventType: verified.eventType || "",
      signatureValid: verified.signatureValid,
      processed: false,
      summary: {
        orderId: verified.orderId || null,
        paymentId: verified.paymentId || null,
        subscriptionId: verified.subscriptionId || null,
        status: verified.status || null,
      },
    })
  } catch (err) {
    if (err?.code === 11000) {
      log.info("Duplicate payment webhook ignored", { provider: provider.name, eventId })
      return { duplicate: true, processed: false }
    }
    throw err
  }

  const isSubscriptionEvent =
    verified.domain === "subscription" ||
    Boolean(verified.subscriptionId) ||
    String(verified.eventType || "").startsWith("subscription.")

  if (isSubscriptionEvent && verified.subscriptionId) {
    const { processSubscriptionWebhookSideEffects } = await import(
      "../subscriptions/subscriptionService.js"
    )
    const subResult = await processSubscriptionWebhookSideEffects({
      ...verified,
      provider: provider.name,
    })
    await PaymentWebhookEvent.updateOne(
      { provider: provider.name, eventId },
      {
        $set: {
          processed: true,
          result: subResult.subscriptionFound ? subResult.status : "subscription_not_found",
        },
      },
    )
    return {
      duplicate: false,
      processed: true,
      domain: "subscription",
      ...subResult,
    }
  }

  const eventType = String(verified.eventType || "").trim().toLowerCase()
  const status = String(verified.status || "").trim().toLowerCase()
  const isSuccessfulPaymentEvent =
    (eventType === "payment.captured" || eventType === "order.paid") &&
    status === "succeeded"
  const isFailedPaymentEvent = eventType === "payment.failed" && status === "failed"

  if (!isSuccessfulPaymentEvent && !isFailedPaymentEvent) {
    await PaymentWebhookEvent.updateOne(
      { provider: provider.name, eventId },
      { $set: { processed: true, result: "unsupported_payment_event" } },
    )
    return {
      duplicate: false,
      processed: true,
      paymentFound: false,
      ignored: true,
      reason: "unsupported_payment_event",
    }
  }

  if (!verified.orderId || !verified.paymentId) {
    await PaymentWebhookEvent.updateOne(
      { provider: provider.name, eventId },
      { $set: { processed: true, result: "payment_identifier_missing" } },
    )
    return {
      duplicate: false,
      processed: true,
      paymentFound: false,
      ignored: true,
      reason: "payment_identifier_missing",
    }
  }

  let payment = null
  payment = await Payment.findOne({
    provider: provider.name,
    providerOrderId: verified.orderId,
    providerPaymentId: verified.paymentId,
  })

  if (!payment) {
    await PaymentWebhookEvent.updateOne(
      { provider: provider.name, eventId },
      { $set: { processed: true, result: "payment_identifier_mismatch" } },
    )
    return {
      duplicate: false,
      processed: true,
      paymentFound: false,
      ignored: true,
      reason: "payment_identifier_mismatch",
    }
  }

  if (isFailedPaymentEvent) {
    if (payment.status !== PAYMENT_STATUSES.SUCCEEDED) {
      try {
        await transitionPayment(payment, PAYMENT_STATUSES.FAILED, {
          failureReason: `webhook:${status}`,
          providerWebhookEventId: eventId,
        })
      } catch {
        /* ignore invalid transitions */
      }
    }
    await PaymentWebhookEvent.updateOne(
      { provider: provider.name, eventId },
      { $set: { processed: true, result: status, paymentId: payment._id } },
    )
    return { duplicate: false, processed: true, paymentFound: true, status }
  }

  const marked = await markPaymentSucceeded(payment, {
    providerPaymentId: verified.paymentId,
    providerWebhookEventId: eventId,
  })

  await PaymentWebhookEvent.updateOne(
    { provider: provider.name, eventId },
    { $set: { processed: true, result: "succeeded", paymentId: marked.payment._id } },
  )

  return {
    duplicate: false,
    processed: true,
    paymentFound: true,
    status: "succeeded",
    alreadySucceeded: marked.alreadySucceeded,
  }
}

export { serializePayment, assertPaymentTransition }
export default {
  getCatalog,
  createPayment,
  listPaymentsForUser,
  getPaymentForUser,
  cancelPaymentForUser,
  verifyPaymentForUser,
  processWebhook,
  markPaymentSucceeded,
}
