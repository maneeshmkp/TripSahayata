/**
 * Coupon validation + pricing quotes. Never trust client-supplied discount amounts.
 */
import AppError from "../../utils/AppError.js"
import Payment from "../../models/Payment.js"
import CouponRedemption from "../../models/CouponRedemption.js"
import {
  getCouponDefinition,
  listRecommendedCoupons,
  COUPON_DISCOUNT_TYPES,
} from "../../constants/coupons.js"
import { getPaymentProduct, PAYMENT_STATUSES } from "../../constants/payments.js"

function normalizeCode(code) {
  return String(code || "")
    .trim()
    .toUpperCase()
}

function computeDiscountPaise(coupon, catalogAmount) {
  const catalog = Number(catalogAmount)
  let discount = 0
  if (coupon.discountType === COUPON_DISCOUNT_TYPES.FLAT) {
    discount = Number(coupon.discountValue) || 0
  } else if (coupon.discountType === COUPON_DISCOUNT_TYPES.PERCENT) {
    discount = Math.floor((catalog * Number(coupon.discountValue)) / 100)
  }
  const maxCap = Number(coupon.maxDiscountPaise)
  if (Number.isFinite(maxCap) && maxCap > 0) {
    discount = Math.min(discount, maxCap)
  }
  discount = Math.min(discount, catalog - 1) // always leave at least 1 paise
  return Math.max(0, discount)
}

async function countUserRedemptions(userId, couponCode) {
  const code = normalizeCode(couponCode)
  const succeeded = await CouponRedemption.countDocuments({ userId, couponCode: code })
  const inFlight = await Payment.countDocuments({
    userId,
    "metadata.couponCode": code,
    status: {
      $in: [PAYMENT_STATUSES.PENDING, PAYMENT_STATUSES.CREATED, PAYMENT_STATUSES.PROCESSING],
    },
  })
  return succeeded + inFlight
}

/**
 * Validate coupon for a plan and return a pricing quote (server-authoritative).
 */
export async function validatePremiumCoupon({ userId, couponCode, planCode }) {
  const code = normalizeCode(couponCode)
  if (!code) {
    throw new AppError("Enter a coupon code", 400, "COUPON_REQUIRED")
  }

  const product = getPaymentProduct(planCode)
  if (!product?.userFacing) {
    throw new AppError("Unknown Premium plan for coupon", 400, "VALIDATION_ERROR")
  }

  const coupon = getCouponDefinition(code)
  if (!coupon || !coupon.active) {
    throw new AppError("This coupon is not valid", 400, "COUPON_INVALID")
  }

  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    throw new AppError("This coupon has expired", 400, "COUPON_EXPIRED")
  }

  if (!coupon.applicablePlans.includes(product.code)) {
    throw new AppError("This coupon does not apply to the selected plan", 400, "COUPON_PLAN_MISMATCH")
  }

  if (userId && coupon.maxRedemptionsPerUser) {
    const used = await countUserRedemptions(userId, code)
    if (used >= coupon.maxRedemptionsPerUser) {
      throw new AppError("You have already used this coupon", 400, "COUPON_USAGE_LIMIT")
    }
  }

  const catalogAmount = Number(product.amount)
  const discountPaise = computeDiscountPaise(coupon, catalogAmount)
  if (discountPaise <= 0) {
    throw new AppError("This coupon does not change the price", 400, "COUPON_NO_EFFECT")
  }

  const finalAmountPaise = catalogAmount - discountPaise

  return {
    valid: true,
    couponCode: coupon.code,
    description: coupon.description,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    catalogAmountPaise: catalogAmount,
    discountPaise,
    finalAmountPaise,
    currency: product.currency || "INR",
    planCode: product.code,
    durationMonths: product.durationMonths,
  }
}

export function publicRecommendedCoupons(planCode) {
  return listRecommendedCoupons(planCode).map((c) => ({
    code: c.code,
    label: c.recommendedLabel,
    blurb: c.recommendedBlurb,
    description: c.description,
  }))
}

/**
 * Pure helper for unit tests — no DB.
 */
export function quoteCouponForTests(couponCode, planCode) {
  const coupon = getCouponDefinition(couponCode)
  const product = getPaymentProduct(planCode)
  if (!coupon || !product) return null
  if (!coupon.applicablePlans.includes(product.code)) return null
  const catalogAmount = product.amount
  const discountPaise = computeDiscountPaise(coupon, catalogAmount)
  return {
    catalogAmountPaise: catalogAmount,
    discountPaise,
    finalAmountPaise: catalogAmount - discountPaise,
  }
}

export async function recordCouponRedemption({
  userId,
  couponCode,
  productCode,
  paymentId,
  discountPaise,
  finalAmountPaise,
}) {
  if (!userId || !couponCode) return null
  try {
    return await CouponRedemption.create({
      userId,
      couponCode: normalizeCode(couponCode),
      productCode,
      paymentId: paymentId || null,
      discountPaise: Number(discountPaise) || 0,
      finalAmountPaise: Number(finalAmountPaise) || 0,
    })
  } catch {
    return null
  }
}

export default {
  validatePremiumCoupon,
  publicRecommendedCoupons,
  quoteCouponForTests,
  recordCouponRedemption,
}
