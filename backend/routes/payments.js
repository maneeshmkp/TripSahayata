import express from "express"
import { body, param } from "express-validator"
import { validationResult } from "express-validator"
import { protect } from "../middlewares/authMiddleware.js"
import {
  getPaymentCatalog,
  postCreatePayment,
  getMyPayments,
  getPaymentById,
  postCancelPayment,
  postVerifyPayment,
  getMyEntitlements,
} from "../controllers/payments/paymentController.js"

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

router.get("/catalog", protect, getPaymentCatalog)
router.get("/entitlements/me", protect, getMyEntitlements)

router.post(
  "/",
  protect,
  body("productCode").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("plan").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("tripId").optional({ nullable: true }).isMongoId(),
  body("description").optional().isString().isLength({ max: 500 }),
  handleValidation,
  postCreatePayment,
)

router.get("/", protect, getMyPayments)

router.get(
  "/:id",
  protect,
  param("id").isMongoId(),
  handleValidation,
  getPaymentById,
)

router.post(
  "/:id/cancel",
  protect,
  param("id").isMongoId(),
  handleValidation,
  postCancelPayment,
)

router.post(
  "/:id/verify",
  protect,
  param("id").isMongoId(),
  body("providerOrderId").optional().isString(),
  body("providerPaymentId").optional().isString(),
  body("signature").optional().isString(),
  body("razorpay_order_id").optional().isString(),
  body("razorpay_payment_id").optional().isString(),
  body("razorpay_signature").optional().isString(),
  handleValidation,
  postVerifyPayment,
)

export default router
