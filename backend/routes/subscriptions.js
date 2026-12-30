import express from "express"
import { body, param, query } from "express-validator"
import { validationResult } from "express-validator"
import { protect } from "../middlewares/authMiddleware.js"
import { attachAuthContext } from "../middlewares/rbac.js"
import {
  getSubscriptionPlansCatalog,
  postCreateSubscription,
  getMySubscriptionStatus,
  postCancelSubscription,
} from "../controllers/subscriptions/subscriptionController.js"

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

/** Authenticated users may browse user catalog / create production plans.
 *  Plan + role rules are enforced in subscriptionService (test plan admin-only).
 */
router.get(
  "/catalog",
  protect,
  attachAuthContext,
  query("audience").optional().isIn(["user", "admin"]),
  handleValidation,
  getSubscriptionPlansCatalog,
)

router.post(
  "/",
  protect,
  attachAuthContext,
  body("planCode").optional().isString().trim().isLength({ min: 2, max: 64 }),
  body("plan").optional().isString().trim().isLength({ min: 2, max: 64 }),
  handleValidation,
  postCreateSubscription,
)

router.get("/me", protect, getMySubscriptionStatus)

router.post(
  "/:id/cancel",
  protect,
  attachAuthContext,
  param("id").isMongoId(),
  body("cancelAtCycleEnd").optional().isBoolean(),
  handleValidation,
  postCancelSubscription,
)

export default router
