/**
 * Recurring subscriptions — Razorpay Subscriptions + local lifecycle / entitlements.
 */
import Subscription from "../../models/Subscription.js"
import PaymentWebhookEvent from "../../models/PaymentWebhookEvent.js"
import {
  SUBSCRIPTION_STATUSES,
  TRIAL_DAYS,
  assertPlanAllowedForCreate,
  getSubscriptionPlan,
  listSubscriptionPlans,
  mapRazorpaySubscriptionStatus,
  isTestSubscriptionEnabled,
} from "../../constants/subscriptions.js"
import { PAYMENT_PROVIDERS } from "../../constants/payments.js"
import { getPaymentProvider, resolveProviderName } from "../payments/providers/index.js"
import { assertSubscriptionTransition } from "./subscriptionStateMachine.js"
import {
  syncEntitlementFromSubscription,
  revokeEntitlement,
} from "../payments/entitlementService.js"
import {
  cacheProviderPlanId,
  clearCachedProviderPlanId,
  catalogMatchesCachedEntry,
  getCachedProviderPlanEntry,
} from "./planIdStore.js"
import { isAdminUser } from "../../middlewares/rbac.js"
import AppError from "../../utils/AppError.js"
import logger from "../../logger/index.js"

const log = logger.child({ domain: "subscriptions" })

function addDays(date, days) {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() + Number(days))
  return d
}

export function serializeSubscription(doc, { admin = false } = {}) {
  if (!doc) return null
  const o = typeof doc.toObject === "function" ? doc.toObject() : doc
  const base = {
    id: String(o._id),
    userId: String(o.userId),
    tenantId: o.tenantId ? String(o.tenantId) : null,
    provider: o.provider,
    providerSubscriptionId: o.providerSubscriptionId || null,
    providerPlanId: o.providerPlanId || null,
    localPlanCode: o.localPlanCode,
    amount: o.amount,
    currency: o.currency,
    billingInterval: o.billingInterval,
    billingIntervalCount: o.billingIntervalCount,
    trialStartAt: o.trialStartAt,
    trialEndAt: o.trialEndAt,
    currentPeriodStart: o.currentPeriodStart,
    currentPeriodEnd: o.currentPeriodEnd,
    nextBillingAt: o.nextBillingAt,
    status: o.status,
    cancelledAt: o.cancelledAt,
    cancelAtPeriodEnd: Boolean(o.cancelAtPeriodEnd),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  }
  if (admin) {
    base.failureReason = o.failureReason || null
    base.metadata = {
      testOnly: Boolean(o.metadata?.testOnly),
      localPlanCode: o.localPlanCode,
    }
  }
  return base
}

export function getSubscriptionCatalog({ user, audience = "user" } = {}) {
  const admin = Boolean(user && isAdminUser(user))
  const mode = String(audience || "user").toLowerCase()

  if (mode === "admin") {
    if (!admin) {
      throw new AppError(
        "Admin subscription catalog requires Admin or Super Admin",
        403,
        "AUTHORIZATION_ERROR",
      )
    }
    return listSubscriptionPlans({
      includeTest: isTestSubscriptionEnabled(),
      testOnly: true,
    })
  }

  // User-facing catalog — production plans only (never ₹1 test)
  return listSubscriptionPlans({ includeTest: false, testOnly: false })
}

/**
 * Create Razorpay subscription checkout — Admin ₹1 TEST ONLY.
 * Normal Premium uses free trial + POST /premium/checkout (one-time orders).
 */
export async function createSubscription(user, { planCode, idempotencyKey } = {}) {
  if (!user?._id) throw new AppError("Authentication required", 401, "UNAUTHORIZED")

  const admin = isAdminUser(user)

  let plan
  try {
    plan = assertPlanAllowedForCreate(planCode, { isAdmin: admin })
  } catch (err) {
    throw new AppError(err.message, err.statusCode || 400, err.code || "VALIDATION_ERROR")
  }

  if (!plan.testOnly) {
    throw new AppError(
      "Recurring Razorpay subscriptions are not used for Premium plans. Start a free trial via POST /premium/trial/start, or pay with POST /premium/checkout (one-time Razorpay order).",
      400,
      "USE_ONE_TIME_CHECKOUT",
    )
  }

  if (idempotencyKey) {
    const existing = await Subscription.findOne({
      userId: user._id,
      idempotencyKey: String(idempotencyKey).slice(0, 128),
    })
    if (existing) {
      const provider = getPaymentProvider()
      return {
        reused: true,
        subscription: serializeSubscription(existing, { admin: true }),
        checkout: {
          mode: "razorpay_subscription",
          keyId: process.env.RAZORPAY_KEY_ID || null,
          subscriptionId: existing.providerSubscriptionId,
        },
        provider: provider.name,
      }
    }
  }

  const providerName = resolveProviderName()
  if (providerName !== PAYMENT_PROVIDERS.RAZORPAY) {
    throw new AppError(
      "Subscriptions require PAYMENT_PROVIDER=razorpay. Stub provider cannot create real subscriptions.",
      503,
      "PAYMENT_PROVIDER_NOT_CONFIGURED",
    )
  }

  const provider = getPaymentProvider(PAYMENT_PROVIDERS.RAZORPAY)
  if (typeof provider.createOrGetPlan !== "function" || typeof provider.createSubscription !== "function") {
    throw new AppError(
      "Payment provider does not support subscriptions",
      503,
      "PAYMENT_PROVIDER_UNAVAILABLE",
    )
  }

  log.info("Subscription checkout requested", {
    userId: String(user._id),
    role: user.role || null,
    planCode: plan.code,
    amount: plan.amount,
    currency: plan.currency,
    razorpayPeriod: plan.razorpayPeriod,
    razorpayInterval: plan.razorpayInterval,
    testOnly: Boolean(plan.testOnly),
  })

  let planId = null
  let createdNewPlan = false
  const cached = await getCachedProviderPlanEntry(plan.code)
  if (cached?.planId) {
    if (!cached.fromEnv && !catalogMatchesCachedEntry(plan, cached)) {
      log.warn("Rejecting cached plan id — metadata mismatch", {
        planCode: plan.code,
        cached,
        expectedAmount: plan.amount,
        expectedPeriod: plan.razorpayPeriod,
        expectedInterval: plan.razorpayInterval,
      })
      await clearCachedProviderPlanId(plan.code)
    } else {
      try {
        const remote = await provider.fetchPlan(cached.planId)
        if (provider.planMatchesCatalog(remote, plan)) {
          planId = remote.planId
          log.info("Reusing validated Razorpay plan", {
            planCode: plan.code,
            planId,
            amount: remote.amount,
            period: remote.period,
            interval: remote.interval,
          })
        } else {
          log.warn("Cached Razorpay plan does not match catalog — recreating", {
            planCode: plan.code,
            planId: cached.planId,
            remoteAmount: remote.amount,
            expectedAmount: plan.amount,
          })
          if (!cached.fromEnv) await clearCachedProviderPlanId(plan.code)
        }
      } catch (err) {
        log.warn("Failed to validate cached Razorpay plan — recreating", {
          planCode: plan.code,
          planId: cached.planId,
          code: err?.code,
          message: err?.message,
        })
        if (!cached.fromEnv) await clearCachedProviderPlanId(plan.code)
      }
    }
  }

  if (!planId) {
    const reusedPlan = await Subscription.findOne({
      localPlanCode: plan.code,
      provider: PAYMENT_PROVIDERS.RAZORPAY,
      providerPlanId: { $type: "string" },
      amount: plan.amount,
    })
      .sort({ createdAt: -1 })
      .select("providerPlanId amount")
      .lean()
    if (reusedPlan?.providerPlanId) {
      try {
        const remote = await provider.fetchPlan(reusedPlan.providerPlanId)
        if (provider.planMatchesCatalog(remote, plan)) {
          planId = remote.planId
          await cacheProviderPlanId(plan.code, planId, {
            amount: remote.amount,
            period: remote.period,
            interval: remote.interval,
            currency: remote.currency,
          })
        }
      } catch {
        /* recreate below */
      }
    }
  }

  if (!planId) {
    const created = await provider.createOrGetPlan(plan)
    planId = created.planId
    createdNewPlan = true
    await cacheProviderPlanId(plan.code, planId, {
      amount: created.amount,
      period: created.period,
      interval: created.interval,
      currency: created.currency,
    })
  }

  const trialStartAt = new Date()
  const trialEndAt = addDays(trialStartAt, plan.trialDays ?? TRIAL_DAYS)

  let providerSub
  try {
    providerSub = await provider.createSubscription({
      planId,
      totalCount: plan.totalCount,
      trialDays: plan.trialDays ?? TRIAL_DAYS,
      notes: {
        userId: String(user._id),
        localPlanCode: plan.code,
        testOnly: plan.testOnly ? "true" : "false",
      },
    })
  } catch (err) {
    // Stale cached plan id — recreate once
    if (!createdNewPlan) {
      log.warn("Subscription create failed with reused plan — recreating plan once", {
        planCode: plan.code,
        planId,
        code: err?.code,
        message: err?.message,
      })
      await clearCachedProviderPlanId(plan.code)
      const created = await provider.createOrGetPlan(plan)
      planId = created.planId
      await cacheProviderPlanId(plan.code, planId, {
        amount: created.amount,
        period: created.period,
        interval: created.interval,
        currency: created.currency,
      })
      providerSub = await provider.createSubscription({
        planId,
        totalCount: plan.totalCount,
        trialDays: plan.trialDays ?? TRIAL_DAYS,
        notes: {
          userId: String(user._id),
          localPlanCode: plan.code,
          testOnly: plan.testOnly ? "true" : "false",
        },
      })
    } else {
      throw err
    }
  }

  let subscription
  try {
    subscription = await Subscription.create({
      userId: user._id,
      tenantId: user.tenantId || null,
      provider: PAYMENT_PROVIDERS.RAZORPAY,
      providerSubscriptionId: providerSub.subscriptionId,
      providerPlanId: planId,
      localPlanCode: plan.code,
      amount: plan.amount,
      currency: plan.currency,
      billingInterval: plan.billingInterval,
      billingIntervalCount: plan.billingIntervalCount,
      trialStartAt,
      trialEndAt,
      nextBillingAt: trialEndAt,
      status: SUBSCRIPTION_STATUSES.CREATED,
      idempotencyKey: idempotencyKey ? String(idempotencyKey).slice(0, 128) : undefined,
      metadata: { testOnly: Boolean(plan.testOnly) },
    })
  } catch (err) {
    if (err?.code === 11000 && idempotencyKey) {
      const raced = await Subscription.findOne({
        userId: user._id,
        idempotencyKey: String(idempotencyKey).slice(0, 128),
      })
      if (raced) {
        return {
          reused: true,
          subscription: serializeSubscription(raced, { admin: true }),
          checkout: {
            mode: "razorpay_subscription",
            keyId: process.env.RAZORPAY_KEY_ID || null,
            subscriptionId: raced.providerSubscriptionId,
          },
          provider: PAYMENT_PROVIDERS.RAZORPAY,
        }
      }
    }
    throw err
  }

  log.info("Subscription created", {
    subscriptionId: String(subscription._id),
    providerSubscriptionId: providerSub.subscriptionId,
    planCode: plan.code,
    userId: String(user._id),
  })

  return {
    reused: false,
    subscription: serializeSubscription(subscription, { admin: true }),
    checkout: providerSub.checkout,
    provider: PAYMENT_PROVIDERS.RAZORPAY,
  }
}

export async function getMySubscription(userId) {
  const doc = await Subscription.findOne({
    userId,
    status: {
      $in: [
        SUBSCRIPTION_STATUSES.CREATED,
        SUBSCRIPTION_STATUSES.TRIALING,
        SUBSCRIPTION_STATUSES.ACTIVE,
        SUBSCRIPTION_STATUSES.PAST_DUE,
      ],
    },
  })
    .sort({ createdAt: -1 })
    .lean()
  return serializeSubscription(doc)
}

export async function listSubscriptionsAdmin({ limit = 50, status, planCode } = {}) {
  const q = {}
  if (status) q.status = String(status)
  if (planCode) q.localPlanCode = String(planCode)
  const rows = await Subscription.find(q)
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 50, 200))
    .lean()
  return rows.map((r) => serializeSubscription(r, { admin: true }))
}

export async function getSubscriptionAdmin(id) {
  const doc = await Subscription.findById(id).lean()
  if (!doc) throw new AppError("Subscription not found", 404, "NOT_FOUND")
  return serializeSubscription(doc, { admin: true })
}

export async function cancelSubscriptionForUser(user, subscriptionId, { cancelAtCycleEnd = true } = {}) {
  if (!user?._id) throw new AppError("Authentication required", 401, "UNAUTHORIZED")
  const admin = isAdminUser(user)
  const doc = await Subscription.findById(subscriptionId)
  if (!doc) throw new AppError("Subscription not found", 404, "NOT_FOUND")
  if (!admin && String(doc.userId) !== String(user._id)) {
    throw new AppError("Not allowed to cancel this subscription", 403, "AUTHORIZATION_ERROR")
  }

  if (
    doc.status === SUBSCRIPTION_STATUSES.CANCELLED ||
    doc.status === SUBSCRIPTION_STATUSES.COMPLETED
  ) {
    return { subscription: serializeSubscription(doc, { admin }), alreadyCancelled: true }
  }

  const provider = getPaymentProvider(doc.provider || PAYMENT_PROVIDERS.RAZORPAY)
  if (doc.providerSubscriptionId && typeof provider.cancelSubscription === "function") {
    await provider.cancelSubscription({
      providerSubscriptionId: doc.providerSubscriptionId,
      cancelAtCycleEnd,
    })
  }

  if (cancelAtCycleEnd && doc.status === SUBSCRIPTION_STATUSES.ACTIVE) {
    doc.cancelAtPeriodEnd = true
    await doc.save()
    return { subscription: serializeSubscription(doc, { admin }), cancelAtPeriodEnd: true }
  }

  assertSubscriptionTransition(doc.status, SUBSCRIPTION_STATUSES.CANCELLED)
  doc.status = SUBSCRIPTION_STATUSES.CANCELLED
  doc.cancelledAt = new Date()
  doc.cancelAtPeriodEnd = Boolean(cancelAtCycleEnd)
  await doc.save()

  await maybeRevokeAfterCancel(doc.userId)

  return { subscription: serializeSubscription(doc, { admin }), cancelAtPeriodEnd: false }
}

async function maybeRevokeAfterCancel(userId) {
  const stillLive = await Subscription.exists({
    userId,
    status: {
      $in: [
        SUBSCRIPTION_STATUSES.TRIALING,
        SUBSCRIPTION_STATUSES.ACTIVE,
        SUBSCRIPTION_STATUSES.PAST_DUE,
      ],
    },
  })
  if (!stillLive) {
    await revokeEntitlement(userId, undefined, "subscription_cancelled")
  }
}

function applyProviderDates(doc, entity) {
  if (!entity) return
  if (entity.current_start) {
    doc.currentPeriodStart = new Date(Number(entity.current_start) * 1000)
  }
  if (entity.current_end) {
    doc.currentPeriodEnd = new Date(Number(entity.current_end) * 1000)
  }
  if (entity.charge_at) {
    doc.nextBillingAt = new Date(Number(entity.charge_at) * 1000)
  } else if (entity.current_end) {
    doc.nextBillingAt = new Date(Number(entity.current_end) * 1000)
  }
  if (entity.start_at && !doc.trialStartAt) {
    doc.trialStartAt = new Date(Number(entity.start_at) * 1000 - TRIAL_DAYS * 86400000)
  }
}

/**
 * Apply verified webhook/provider payload to a subscription (idempotent via caller event store).
 */
export async function applySubscriptionWebhook(verified) {
  const providerSubId = verified.subscriptionId
  if (!providerSubId) {
    return { processed: true, subscriptionFound: false }
  }

  const doc = await Subscription.findOne({
    provider: verified.provider || PAYMENT_PROVIDERS.RAZORPAY,
    providerSubscriptionId: providerSubId,
  })
  if (!doc) {
    log.warn("Subscription webhook: local record not found", { providerSubId })
    return { processed: true, subscriptionFound: false }
  }

  const mapped =
    mapRazorpaySubscriptionStatus(verified.subscriptionStatus) ||
    mapRazorpaySubscriptionStatus(verified.status) ||
    null

  const eventType = String(verified.eventType || "")
  let nextStatus = mapped
  if (eventType === "subscription.authenticated" || verified.status === "trialing") {
    nextStatus = SUBSCRIPTION_STATUSES.TRIALING
  } else if (eventType === "subscription.activated" || eventType === "subscription.charged") {
    nextStatus = SUBSCRIPTION_STATUSES.ACTIVE
  } else if (eventType === "subscription.cancelled") {
    nextStatus = SUBSCRIPTION_STATUSES.CANCELLED
  } else if (eventType === "subscription.completed") {
    nextStatus = SUBSCRIPTION_STATUSES.COMPLETED
  } else if (eventType === "subscription.halted" || eventType === "subscription.pending") {
    nextStatus = SUBSCRIPTION_STATUSES.PAST_DUE
  }

  if (nextStatus && nextStatus !== doc.status) {
    try {
      assertSubscriptionTransition(doc.status, nextStatus)
      doc.status = nextStatus
    } catch {
      log.warn("Subscription transition skipped", {
        from: doc.status,
        to: nextStatus,
        providerSubId,
      })
    }
  }

  applyProviderDates(doc, verified.subscriptionEntity)

  if (nextStatus === SUBSCRIPTION_STATUSES.CANCELLED && !doc.cancelledAt) {
    doc.cancelledAt = new Date()
  }

  await doc.save()

  if (
    doc.status === SUBSCRIPTION_STATUSES.TRIALING ||
    doc.status === SUBSCRIPTION_STATUSES.ACTIVE
  ) {
    await syncEntitlementFromSubscription(doc)
  } else if (
    doc.status === SUBSCRIPTION_STATUSES.CANCELLED ||
    doc.status === SUBSCRIPTION_STATUSES.COMPLETED ||
    doc.status === SUBSCRIPTION_STATUSES.FAILED
  ) {
    await maybeRevokeAfterCancel(doc.userId)
  }

  return {
    processed: true,
    subscriptionFound: true,
    status: doc.status,
    subscriptionId: String(doc._id),
  }
}

/**
 * Webhook entry used by paymentService when domain is subscription.
 * Dedup is handled by PaymentWebhookEvent uniqueness in processWebhook.
 */
export async function processSubscriptionWebhookSideEffects(verified) {
  return applySubscriptionWebhook(verified)
}

export {
  getSubscriptionPlan,
  listSubscriptionPlans,
  isTestSubscriptionEnabled,
  TRIAL_DAYS,
}

export default {
  getSubscriptionCatalog,
  createSubscription,
  getMySubscription,
  listSubscriptionsAdmin,
  getSubscriptionAdmin,
  cancelSubscriptionForUser,
  applySubscriptionWebhook,
  processSubscriptionWebhookSideEffects,
  serializeSubscription,
}
