import {
  getPremiumStatus,
  startPremiumTrial,
  createPremiumCheckout,
  listPremiumPlans,
} from "../../services/premium/premiumService.js"
import {
  validatePremiumCoupon,
  publicRecommendedCoupons,
} from "../../services/premium/couponService.js"
import { resolvePremiumProductCode } from "../../constants/payments.js"

function handleError(res, err) {
  const status = err.statusCode || err.status || 500
  return res.status(status).json({
    success: false,
    code: err.code || "SERVER_ERROR",
    message: err.message || "Server error",
    ...(err.details ? { details: err.details } : {}),
  })
}

export async function getStatus(req, res) {
  try {
    const data = await getPremiumStatus(req.user)
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function getPlans(req, res) {
  try {
    res.json({ success: true, data: listPremiumPlans() })
  } catch (err) {
    handleError(res, err)
  }
}

export async function getEntitlement(req, res) {
  try {
    const data = await getPremiumStatus(req.user)
    res.json({
      success: true,
      data: {
        state: data.state,
        premiumActive: data.premiumActive,
        entitlement: data.entitlement,
      },
    })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postStartTrial(req, res) {
  try {
    const result = await startPremiumTrial(req.user)
    res.status(result.reused ? 200 : 201).json({
      success: true,
      data: result,
      message: result.reused ? "Trial already active" : "Free trial started",
    })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postValidateCoupon(req, res) {
  try {
    const planKey = req.body?.planId || req.body?.planCode || req.body?.plan
    const productCode = resolvePremiumProductCode(planKey)
    if (!productCode) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        message: "Unknown Premium plan for coupon",
      })
    }
    const quote = await validatePremiumCoupon({
      userId: req.user?._id || null,
      couponCode: req.body?.couponCode || req.body?.code,
      planCode: productCode,
    })
    res.json({
      success: true,
      data: {
        ...quote,
        recommended: publicRecommendedCoupons(productCode),
      },
      message: "Coupon applied",
    })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postCheckout(req, res) {
  try {
    const idempotencyKey =
      req.get("Idempotency-Key") ||
      req.get("X-Idempotency-Key") ||
      req.body?.idempotencyKey
    const result = await createPremiumCheckout(req.user, {
      planId: req.body?.planId || req.body?.planCode || req.body?.plan,
      couponCode: req.body?.couponCode || req.body?.code || null,
      idempotencyKey,
    })
    res.status(result.reused ? 200 : 201).json({
      success: true,
      data: result,
      message: result.reused ? "Existing checkout returned" : "Checkout created",
    })
  } catch (err) {
    handleError(res, err)
  }
}
