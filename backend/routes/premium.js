import express from "express"
import { body } from "express-validator"
import { validationResult } from "express-validator"
import { protect } from "../middlewares/authMiddleware.js"
import {
  getStatus,
  getPlans,
  getEntitlement,
  postStartTrial,
  postCheckout,
  postValidateCoupon,
} from "../controllers/premium/premiumController.js"
import { getPaymentById } from "../controllers/payments/paymentController.js"

const router = express.Router()

function handleValidation(req, res, next) {
  const errors = validationResult(req)
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: "Validation failed",
      details: errors.array(),
    })
  }
  next()
}

router.get("/status", protect, getStatus)
/** Public catalog — plans are visible before login (checkout still requires auth). */
router.get("/plans", getPlans)
router.get("/entitlement", protect, getEntitlement)

router.post("/trial/start", protect, postStartTrial)

router.post(
  "/coupon/validate",
  protect,
  body("couponCode").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("code").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("planId").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("planCode").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("plan").optional().isString().trim().isLength({ min: 2, max: 64 }),
  handleValidation,
  postValidateCoupon,
)

router.post(
  "/checkout",
  protect,
  body("planId").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("planCode").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("plan").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("couponCode").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("code").optional().isString().trim().isLength({ min: 2, max: 64 }),
  handleValidation,
  postCheckout,
)

/** Alias — payment status for premium checkout polling */
router.get("/payment/status/:id", protect, getPaymentById)

export default router
