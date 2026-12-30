/**
 * Application-controlled Premium trial + one-time paid plan checkout status.
 * Free trial never calls Razorpay. Paid plans use existing Payment order flow.
 */
import User from "../../models/User.js"
import PremiumEntitlement from "../../models/PremiumEntitlement.js"
import Payment from "../../models/Payment.js"
import AppError from "../../utils/AppError.js"
import logger from "../../logger/index.js"
import {
  ENTITLEMENT_CAPABILITIES,
  ENTITLEMENT_STATUSES,
  PAYMENT_STATUSES,
  listPaymentProducts,
  resolvePremiumProductCode,
  getPaymentProduct,
} from "../../constants/payments.js"
import {
  PREMIUM_ACCESS_STATES,
  PREMIUM_ENTITLEMENT_SOURCES,
  PREMIUM_TRIAL_DAYS,
  addTrialDays,
} from "../../constants/premium.js"
import {
  isEntitlementCurrentlyActive,
  serializeEntitlement,
} from "../payments/entitlementService.js"
import { createPayment } from "../payments/paymentService.js"
import { PLANS } from "../../constants/plans.js"
import Tenant from "../../models/Tenant.js"

const log = logger.child({ domain: "premium" })

export function listPremiumPlans() {
  const plans = listPaymentProducts({ userFacingOnly: true }).map((p) => ({
    code: p.code,
    planKey: p.code.replace(/^premium_/, ""),
    name: p.name,
    description: p.description,
    amount: p.amount,
    currency: p.currency,
    durationMonths: p.durationMonths,
    billingLabel: p.billingLabel,
  }))
  const quarterly = plans.find((p) => p.planKey === "quarterly")
  return plans.map((p) => {
    const monthly = Math.round(p.amount / (p.durationMonths || 1))
    let saveVsQuarterlyYearPaise = null
    if (quarterly && p.planKey === "annual") {
      saveVsQuarterlyYearPaise = quarterly.amount * 4 - p.amount
    } else if (quarterly && p.planKey === "half_yearly") {
      saveVsQuarterlyYearPaise = quarterly.amount * 2 - p.amount
    }
    return {
      ...p,
      monthlyEquivalentPaise: monthly,
      saveVsQuarterlyYearPaise:
        saveVsQuarterlyYearPaise != null && saveVsQuarterlyYearPaise > 0
          ? saveVsQuarterlyYearPaise
          : null,
      recommended: p.planKey === "annual",
    }
  })
}

async function findLatestPremiumEntitlement(userId) {
  return PremiumEntitlement.findOne({
    userId,
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
  })
    .sort({ createdAt: -1 })
    .lean()
}

async function findActivePremiumEntitlement(userId) {
  const doc = await PremiumEntitlement.findOne({
    userId,
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    status: ENTITLEMENT_STATUSES.ACTIVE,
  })
  return doc
}

async function maybeUpgradeTenant(userId) {
  const user = await User.findById(userId).select("tenantId").lean()
  if (!user?.tenantId) return
  const tenant = await Tenant.findById(user.tenantId)
  if (!tenant || tenant.plan !== PLANS.FREE) return
  tenant.plan = PLANS.PRO
  await tenant.save()
}

function statusSnapshot({
  state,
  trialConsumed,
  entitlement,
  pendingPayment = null,
  premiumActive = false,
}) {
  return {
    state,
    trialEligible: !trialConsumed && state === PREMIUM_ACCESS_STATES.FREE_ELIGIBLE_FOR_TRIAL,
    trialConsumed: Boolean(trialConsumed),
    trialDays: PREMIUM_TRIAL_DAYS,
    premiumActive: Boolean(premiumActive),
    entitlement: entitlement ? serializeEntitlement(entitlement) : null,
    entitlements: entitlement ? [serializeEntitlement(entitlement)] : [],
    pendingPayment,
    plans: listPremiumPlans(),
  }
}

/**
 * Derive UI/access state from durable user + entitlement records.
 */
export async function getPremiumStatus(user) {
  if (!user?._id) throw new AppError("Authentication required", 401, "UNAUTHORIZED")

  const freshUser = await User.findById(user._id)
    .select("premiumTrialConsumed premiumTrialConsumedAt email name")
    .lean()
  const trialConsumed = Boolean(freshUser?.premiumTrialConsumed)

  const active = await findActivePremiumEntitlement(user._id)
  const latest = active ? active.toObject?.() || active : await findLatestPremiumEntitlement(user._id)

  let pendingPayment = null
  const pending = await Payment.findOne({
    userId: user._id,
    productCode: { $in: ["premium_quarterly", "premium_half_yearly", "premium_annual", "premium"] },
    status: {
      $in: [PAYMENT_STATUSES.PENDING, PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.PROCESSING],
    },
  })
    .sort({ createdAt: -1 })
    .lean()

  // Abandoned checkouts must not lock the Premium page into "Payment pending".
  // Only treat as pending if created within the last 3 minutes (active checkout window).
  const PENDING_UI_WINDOW_MS = 3 * 60 * 1000
  if (pending) {
    const age = Date.now() - new Date(pending.createdAt).getTime()
    if (age <= PENDING_UI_WINDOW_MS) {
      pendingPayment = {
        id: String(pending._id),
        productCode: pending.productCode,
        amount: pending.amount,
        status: pending.status,
        createdAt: pending.createdAt,
      }
    } else if (
      pending.status === PAYMENT_STATUSES.PENDING ||
      pending.status === PAYMENT_STATUSES.CREATED
    ) {
      try {
        await Payment.updateMany(
          {
            userId: user._id,
            status: { $in: [PAYMENT_STATUSES.PENDING, PAYMENT_STATUSES.CREATED] },
            productCode: {
              $in: ["premium_quarterly", "premium_half_yearly", "premium_annual", "premium"],
            },
            createdAt: { $lt: new Date(Date.now() - PENDING_UI_WINDOW_MS) },
          },
          {
            $set: {
              status: PAYMENT_STATUSES.CANCELLED,
              cancelledAt: new Date(),
              failureReason: "abandoned_checkout",
            },
          },
        )
      } catch {
        /* best-effort cleanup */
      }
    }
  }

  let state = PREMIUM_ACCESS_STATES.FREE_ELIGIBLE_FOR_TRIAL
  const now = new Date()

  if (active && isEntitlementCurrentlyActive(active)) {
    const source = active.source || PREMIUM_ENTITLEMENT_SOURCES.LEGACY
    if (source === PREMIUM_ENTITLEMENT_SOURCES.TRIAL) {
      state = PREMIUM_ACCESS_STATES.TRIALING
    } else {
      state = PREMIUM_ACCESS_STATES.PAID_ACTIVE
    }
  } else if (pendingPayment) {
    state = PREMIUM_ACCESS_STATES.PAYMENT_PENDING
  } else if (latest) {
    const source = latest.source || PREMIUM_ENTITLEMENT_SOURCES.LEGACY
    const expired =
      latest.status === ENTITLEMENT_STATUSES.EXPIRED ||
      (latest.expiresAt && new Date(latest.expiresAt) <= now)
    if (expired && source === PREMIUM_ENTITLEMENT_SOURCES.TRIAL) {
      state = PREMIUM_ACCESS_STATES.TRIAL_EXPIRED
    } else if (expired || latest.status === ENTITLEMENT_STATUSES.EXPIRED) {
      state = PREMIUM_ACCESS_STATES.PAID_EXPIRED
    } else if (!trialConsumed) {
      state = PREMIUM_ACCESS_STATES.FREE_ELIGIBLE_FOR_TRIAL
    } else {
      state = PREMIUM_ACCESS_STATES.TRIAL_EXPIRED
    }
  } else if (trialConsumed) {
    state = PREMIUM_ACCESS_STATES.TRIAL_EXPIRED
  }

  const entitlements = latest ? [serializeEntitlement(active?.toObject?.() || active || latest)] : []

  const recentRows = await Payment.find({
    userId: user._id,
    productCode: { $in: ["premium_quarterly", "premium_half_yearly", "premium_annual", "premium"] },
    status: PAYMENT_STATUSES.SUCCEEDED,
  })
    .sort({ paidAt: -1, createdAt: -1 })
    .limit(10)
    .lean()

  const recentPayments = recentRows.map((p) => ({
    id: String(p._id),
    productCode: p.productCode,
    amount: p.amount,
    currency: p.currency || "INR",
    status: p.status,
    paidAt: p.paidAt || p.updatedAt || p.createdAt,
    couponCode: p.metadata?.couponCode || null,
    discountPaise: p.metadata?.discountPaise || 0,
    providerPaymentId: p.providerPaymentId
      ? `${String(p.providerPaymentId).slice(0, 6)}…`
      : null,
  }))

  return {
    state,
    trialEligible: !trialConsumed && state === PREMIUM_ACCESS_STATES.FREE_ELIGIBLE_FOR_TRIAL,
    trialConsumed,
    trialDays: PREMIUM_TRIAL_DAYS,
    premiumActive: Boolean(active && isEntitlementCurrentlyActive(active)),
    entitlement: entitlements[0] || null,
    entitlements,
    pendingPayment,
    recentPayments,
    plans: listPremiumPlans(),
  }
}

/**
 * Start a free 3-day trial — no Razorpay, idempotent.
 */
export async function startPremiumTrial(user) {
  if (!user?._id) throw new AppError("Authentication required", 401, "UNAUTHORIZED")

  const dbUser = await User.findById(user._id)
  if (!dbUser) throw new AppError("User not found", 404, "NOT_FOUND")

  const existingActive = await findActivePremiumEntitlement(user._id)
  if (existingActive && isEntitlementCurrentlyActive(existingActive)) {
    if (existingActive.source === PREMIUM_ENTITLEMENT_SOURCES.TRIAL) {
      return {
        reused: true,
        trial: serializeEntitlement(existingActive),
        status: statusSnapshot({
          state: PREMIUM_ACCESS_STATES.TRIALING,
          trialConsumed: true,
          entitlement: existingActive,
          premiumActive: true,
        }),
      }
    }
    throw new AppError("Premium is already active", 409, "PREMIUM_ALREADY_ACTIVE")
  }

  if (dbUser.premiumTrialConsumed) {
    throw new AppError(
      "Free trial has already been used on this account",
      403,
      "TRIAL_ALREADY_USED",
    )
  }

  const now = new Date()
  const trialEndAt = addTrialDays(now, PREMIUM_TRIAL_DAYS)

  let entitlement
  try {
    entitlement = await PremiumEntitlement.create({
      userId: dbUser._id,
      tenantId: dbUser.tenantId || null,
      capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
      plan: "trial",
      source: PREMIUM_ENTITLEMENT_SOURCES.TRIAL,
      status: ENTITLEMENT_STATUSES.ACTIVE,
      trialStartAt: now,
      trialEndAt,
      activatedAt: now,
      expiresAt: trialEndAt,
      metadata: {
        source: PREMIUM_ENTITLEMENT_SOURCES.TRIAL,
        trialDays: PREMIUM_TRIAL_DAYS,
        reminders: {},
      },
    })
  } catch (err) {
    if (err?.code === 11000) {
      const raced = await findActivePremiumEntitlement(user._id)
      if (raced && raced.source === PREMIUM_ENTITLEMENT_SOURCES.TRIAL) {
        return {
          reused: true,
          trial: serializeEntitlement(raced),
          status: statusSnapshot({
            state: PREMIUM_ACCESS_STATES.TRIALING,
            trialConsumed: true,
            entitlement: raced,
            premiumActive: true,
          }),
        }
      }
      throw new AppError("Premium is already active", 409, "PREMIUM_ALREADY_ACTIVE")
    }
    throw err
  }

  dbUser.premiumTrialConsumed = true
  dbUser.premiumTrialConsumedAt = now
  await dbUser.save()

  try {
    await maybeUpgradeTenant(dbUser._id)
  } catch {
    /* tenant upgrade is best-effort */
  }

  log.info("Premium free trial started", {
    userId: String(dbUser._id),
    trialEndAt,
  })

  return {
    reused: false,
    trial: serializeEntitlement(entitlement),
    status: statusSnapshot({
      state: PREMIUM_ACCESS_STATES.TRIALING,
      trialConsumed: true,
      entitlement,
      premiumActive: true,
    }),
  }
}

/**
 * Create one-time Razorpay order checkout for a Premium plan (not Subscription).
 * Optional couponCode is validated server-side; final amount never comes from the client.
 */
export async function createPremiumCheckout(
  user,
  { planId, planCode, couponCode, idempotencyKey } = {},
) {
  const key = planId || planCode
  const productCode = resolvePremiumProductCode(key)
  if (!productCode) {
    throw new AppError(
      "Unknown Premium plan. Use quarterly, half_yearly, or annual.",
      400,
      "VALIDATION_ERROR",
      { planId: key },
    )
  }
  const product = getPaymentProduct(productCode)
  if (!product?.userFacing) {
    throw new AppError("Plan is not available for checkout", 400, "VALIDATION_ERROR")
  }

  let pricedAmount = product.amount
  let pricingMeta = null
  let couponQuote = null
  const rawCoupon = String(couponCode || "").trim()
  if (rawCoupon) {
    const { validatePremiumCoupon } = await import("./couponService.js")
    couponQuote = await validatePremiumCoupon({
      userId: user._id,
      couponCode: rawCoupon,
      planCode: productCode,
    })
    pricedAmount = couponQuote.finalAmountPaise
    pricingMeta = {
      couponCode: couponQuote.couponCode,
      discountPaise: couponQuote.discountPaise,
      catalogAmountPaise: couponQuote.catalogAmountPaise,
      finalAmountPaise: couponQuote.finalAmountPaise,
    }
  }

  const result = await createPayment(user, {
    productCode,
    idempotencyKey,
    description: product.name,
    pricedAmount,
    pricingMeta,
  })

  log.info("Premium checkout prepared", {
    userId: String(user._id),
    productCode,
    amount: pricedAmount,
    catalogAmount: product.amount,
    currency: product.currency,
    durationMonths: product.durationMonths,
    couponCode: pricingMeta?.couponCode || null,
    discountPaise: pricingMeta?.discountPaise || 0,
    paymentId: result.payment?.id || null,
    orderId: result.checkout?.orderId || null,
    reused: Boolean(result.reused),
    alreadyPaid: Boolean(result.alreadyPaid),
    keyIdPrefix: String(result.checkout?.keyId || process.env.RAZORPAY_KEY_ID || "").slice(0, 12),
  })

  return {
    ...result,
    plan: {
      code: product.code,
      amount: product.amount,
      currency: product.currency,
      durationMonths: product.durationMonths,
    },
    pricing: {
      catalogAmountPaise: product.amount,
      discountPaise: pricingMeta?.discountPaise || 0,
      finalAmountPaise: pricedAmount,
      couponCode: pricingMeta?.couponCode || null,
      currency: product.currency,
    },
    coupon: couponQuote,
  }
}

export default {
  listPremiumPlans,
  getPremiumStatus,
  startPremiumTrial,
  createPremiumCheckout,
}
