/**
 * Server-side premium entitlement — authoritative access checks.
 */
import PremiumEntitlement from "../../models/PremiumEntitlement.js"
import Tenant from "../../models/Tenant.js"
import User from "../../models/User.js"
import {
  ENTITLEMENT_CAPABILITIES,
  ENTITLEMENT_STATUSES,
  getPaymentProduct,
} from "../../constants/payments.js"
import {
  PREMIUM_ENTITLEMENT_SOURCES,
  addCalendarMonths,
} from "../../constants/premium.js"
import logger from "../../logger/index.js"
import { PLANS } from "../../constants/plans.js"
import { publishAsync } from "../../events/index.js"
import { DOMAIN_EVENTS } from "../../events/catalog.js"
import { recordCouponRedemption } from "../premium/couponService.js"

const log = logger.child({ domain: "payments" })

async function maybeRecordCouponRedemption(payment) {
  const code = payment?.metadata?.couponCode
  if (!code || !payment?.userId) return
  await recordCouponRedemption({
    userId: payment.userId,
    couponCode: code,
    productCode: payment.productCode,
    paymentId: payment._id,
    discountPaise: payment.metadata?.discountPaise || 0,
    finalAmountPaise: payment.amount,
  })
}

export function isEntitlementCurrentlyActive(doc) {
  if (!doc || doc.status !== ENTITLEMENT_STATUSES.ACTIVE) return false
  if (doc.expiresAt && new Date(doc.expiresAt) <= new Date()) return false
  if (doc.revokedAt) return false
  return true
}

function paymentAlreadyProcessed(entitlement, paymentId) {
  const id = String(paymentId)
  if (entitlement.paymentId && String(entitlement.paymentId) === id) return true
  const processed = entitlement.metadata?.processedPaymentIds
  return Array.isArray(processed) && processed.includes(id)
}

function markPaymentProcessed(metadata, paymentId) {
  const prev = Array.isArray(metadata?.processedPaymentIds) ? metadata.processedPaymentIds : []
  const id = String(paymentId)
  if (prev.includes(id)) return metadata || {}
  return {
    ...(metadata || {}),
    processedPaymentIds: [...prev, id],
  }
}

export async function userHasEntitlement(userId, capability = ENTITLEMENT_CAPABILITIES.PREMIUM) {
  if (!userId) return false
  const doc = await PremiumEntitlement.findOne({
    userId,
    capability,
    status: ENTITLEMENT_STATUSES.ACTIVE,
  }).lean()
  return isEntitlementCurrentlyActive(doc)
}

export function serializeEntitlement(r) {
  if (!r) return null
  const active = isEntitlementCurrentlyActive(r)
  return {
    id: String(r._id),
    capability: r.capability,
    plan: r.plan,
    source: r.source || PREMIUM_ENTITLEMENT_SOURCES.LEGACY,
    status: active ? ENTITLEMENT_STATUSES.ACTIVE : r.status,
    paymentId: r.paymentId ? String(r.paymentId) : null,
    subscriptionId: r.subscriptionId ? String(r.subscriptionId) : null,
    trialStartAt: r.trialStartAt || null,
    trialEndAt: r.trialEndAt || null,
    activatedAt: r.activatedAt,
    expiresAt: r.expiresAt,
    cancelledAt: r.cancelledAt,
    revokedAt: r.revokedAt,
    metadata: r.metadata || {},
  }
}

export async function getUserEntitlements(userId) {
  const rows = await PremiumEntitlement.find({ userId }).sort({ createdAt: -1 }).lean()
  return rows.map(serializeEntitlement)
}

/**
 * Idempotent activation after trusted payment success.
 * Timed products extend Premium by calendar months; same payment never double-extends.
 */
export async function activateEntitlementFromPayment(payment) {
  if (!payment?.userId) return null
  const product = getPaymentProduct(payment.productCode)
  const capability = product?.capability || ENTITLEMENT_CAPABILITIES.PREMIUM
  const planLabel = product?.code || "premium"
  const durationMonths = product?.durationMonths ?? null
  const now = new Date()

  const existing = await PremiumEntitlement.findOne({
    userId: payment.userId,
    capability,
    status: ENTITLEMENT_STATUSES.ACTIVE,
  })

  if (existing) {
    if (paymentAlreadyProcessed(existing, payment._id)) {
      return { entitlement: existing, created: false, duplicated: true }
    }

    if (isEntitlementCurrentlyActive(existing) || existing.source === PREMIUM_ENTITLEMENT_SOURCES.TRIAL) {
      const base =
        existing.expiresAt && new Date(existing.expiresAt) > now
          ? new Date(existing.expiresAt)
          : now
      existing.paymentId = payment._id
      existing.source = PREMIUM_ENTITLEMENT_SOURCES.PAYMENT
      existing.plan = planLabel
      existing.activatedAt = existing.activatedAt || now
      existing.expiresAt = durationMonths != null ? addCalendarMonths(base, durationMonths) : null
      existing.metadata = {
        ...markPaymentProcessed(existing.metadata, payment._id),
        source: PREMIUM_ENTITLEMENT_SOURCES.PAYMENT,
        paidPlanCode: planLabel,
        paidAt: payment.paidAt || now,
      }
      // Clear renewal reminder markers so new period can remind again
      if (existing.metadata.reminders) {
        const r = { ...existing.metadata.reminders }
        for (const k of ["renew7d", "renew3d", "renew1d", "renewDay"]) delete r[k]
        existing.metadata.reminders = r
      }
      await existing.save()
      await maybeUpgradeTenantPlan(payment.userId, product?.mapsToTenantPlan)
      await maybeRecordCouponRedemption(payment)
      return { entitlement: existing, created: false, duplicated: false, extended: true }
    }

    // Stale "active" past expiry — expire then create below
    existing.status = ENTITLEMENT_STATUSES.EXPIRED
    await existing.save()
  }

  let entitlement
  try {
    entitlement = await PremiumEntitlement.create({
      userId: payment.userId,
      tenantId: payment.tenantId || null,
      capability,
      plan: planLabel,
      source: PREMIUM_ENTITLEMENT_SOURCES.PAYMENT,
      status: ENTITLEMENT_STATUSES.ACTIVE,
      paymentId: payment._id,
      activatedAt: now,
      expiresAt: durationMonths != null ? addCalendarMonths(now, durationMonths) : null,
      metadata: {
        processedPaymentIds: [String(payment._id)],
        source: PREMIUM_ENTITLEMENT_SOURCES.PAYMENT,
        paidPlanCode: planLabel,
        paidAt: payment.paidAt || now,
      },
    })
  } catch (err) {
    if (err?.code === 11000) {
      const raced = await PremiumEntitlement.findOne({
        userId: payment.userId,
        capability,
        status: ENTITLEMENT_STATUSES.ACTIVE,
      })
      if (raced && paymentAlreadyProcessed(raced, payment._id)) {
        return { entitlement: raced, created: false, duplicated: true }
      }
      if (raced) {
        return activateEntitlementFromPayment(payment)
      }
      return { entitlement: raced, created: false, duplicated: true }
    }
    throw err
  }

  await maybeUpgradeTenantPlan(payment.userId, product?.mapsToTenantPlan)

  try {
    await publishAsync(
      DOMAIN_EVENTS.PAYMENT_ENTITLEMENT_ACTIVATED,
      {
        userId: String(payment.userId),
        paymentId: String(payment._id),
        capability,
        entitlementId: String(entitlement._id),
      },
      {
        source: "entitlementService",
        userId: String(payment.userId),
        dedupeKey: `entitlement:activate:${payment.userId}:${capability}:${payment._id}`,
      },
    )
  } catch {
    /* event bus must not break activation */
  }

  log.info("Premium entitlement activated", {
    userId: String(payment.userId),
    capability,
    paymentId: String(payment._id),
    expiresAt: entitlement.expiresAt,
  })

  await maybeRecordCouponRedemption(payment)

  return { entitlement, created: true, duplicated: false }
}

async function maybeUpgradeTenantPlan(userId, targetPlan) {
  if (!targetPlan || targetPlan === PLANS.FREE) return
  const user = await User.findById(userId).select("tenantId").lean()
  if (!user?.tenantId) return
  const tenant = await Tenant.findById(user.tenantId)
  if (!tenant) return
  if (tenant.plan === PLANS.ENTERPRISE) return
  if (tenant.plan === PLANS.PRO && targetPlan === PLANS.PRO) return
  if (tenant.plan === PLANS.FREE && targetPlan === PLANS.PRO) {
    tenant.plan = PLANS.PRO
    await tenant.save()
  }
}

/**
 * Idempotent Premium activation / extension from a trusted subscription lifecycle update.
 * Used only for admin test ₹1 subscriptions (and legacy).
 */
export async function syncEntitlementFromSubscription(subscription) {
  if (!subscription?.userId) return null
  const capability = ENTITLEMENT_CAPABILITIES.PREMIUM
  const planLabel = subscription.localPlanCode || "premium"
  const expiresAt =
    subscription.currentPeriodEnd ||
    subscription.nextBillingAt ||
    subscription.trialEndAt ||
    null

  const existing = await PremiumEntitlement.findOne({
    userId: subscription.userId,
    capability,
    status: ENTITLEMENT_STATUSES.ACTIVE,
  })

  if (existing && isEntitlementCurrentlyActive(existing)) {
    let dirty = false
    if (!existing.subscriptionId || String(existing.subscriptionId) !== String(subscription._id)) {
      existing.subscriptionId = subscription._id
      dirty = true
    }
    if (expiresAt && (!existing.expiresAt || new Date(existing.expiresAt) < new Date(expiresAt))) {
      existing.expiresAt = expiresAt
      dirty = true
    }
    existing.source = PREMIUM_ENTITLEMENT_SOURCES.SUBSCRIPTION
    existing.metadata = {
      ...(existing.metadata || {}),
      source: PREMIUM_ENTITLEMENT_SOURCES.SUBSCRIPTION,
      localPlanCode: planLabel,
    }
    if (dirty) await existing.save()
    return { entitlement: existing, created: false, duplicated: true }
  }

  let entitlement
  try {
    entitlement = await PremiumEntitlement.create({
      userId: subscription.userId,
      tenantId: subscription.tenantId || null,
      capability,
      plan: "premium",
      source: PREMIUM_ENTITLEMENT_SOURCES.SUBSCRIPTION,
      status: ENTITLEMENT_STATUSES.ACTIVE,
      subscriptionId: subscription._id,
      activatedAt: new Date(),
      expiresAt,
      metadata: { source: PREMIUM_ENTITLEMENT_SOURCES.SUBSCRIPTION, localPlanCode: planLabel },
    })
  } catch (err) {
    if (err?.code === 11000) {
      const raced = await PremiumEntitlement.findOne({
        userId: subscription.userId,
        capability,
        status: ENTITLEMENT_STATUSES.ACTIVE,
      })
      return { entitlement: raced, created: false, duplicated: true }
    }
    throw err
  }

  await maybeUpgradeTenantPlan(subscription.userId, PLANS.PRO)

  try {
    await publishAsync(
      DOMAIN_EVENTS.PAYMENT_ENTITLEMENT_ACTIVATED,
      {
        userId: String(subscription.userId),
        subscriptionId: String(subscription._id),
        capability,
        entitlementId: String(entitlement._id),
      },
      {
        source: "entitlementService",
        userId: String(subscription.userId),
        dedupeKey: `entitlement:activate:sub:${subscription.userId}:${capability}:${subscription._id}`,
      },
    )
  } catch {
    /* event bus must not break activation */
  }

  log.info("Premium entitlement activated from subscription", {
    userId: String(subscription.userId),
    subscriptionId: String(subscription._id),
  })

  return { entitlement, created: true, duplicated: false }
}

export async function expireEntitlement(doc, reason = "expired") {
  if (!doc) return null
  if (doc.status !== ENTITLEMENT_STATUSES.ACTIVE) return doc
  doc.status = ENTITLEMENT_STATUSES.EXPIRED
  doc.metadata = { ...(doc.metadata || {}), expireReason: reason, expiredAt: new Date() }
  await doc.save()
  return doc
}

/**
 * Prepare for future refunds — revoke active entitlement for capability.
 */
export async function revokeEntitlement(userId, capability = ENTITLEMENT_CAPABILITIES.PREMIUM, reason = "revoked") {
  const doc = await PremiumEntitlement.findOne({
    userId,
    capability,
    status: ENTITLEMENT_STATUSES.ACTIVE,
  })
  if (!doc) return null
  doc.status = ENTITLEMENT_STATUSES.REVOKED
  doc.revokedAt = new Date()
  doc.metadata = { ...(doc.metadata || {}), revokeReason: reason }
  await doc.save()
  return doc
}

export default {
  userHasEntitlement,
  getUserEntitlements,
  activateEntitlementFromPayment,
  syncEntitlementFromSubscription,
  revokeEntitlement,
  expireEntitlement,
  isEntitlementCurrentlyActive,
  serializeEntitlement,
}
