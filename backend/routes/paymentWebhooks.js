import express from "express"
import { postPaymentWebhook } from "../controllers/payments/webhookController.js"

const router = express.Router()

/** POST /api/v1/payments/webhooks/:provider */
router.post("/:provider", postPaymentWebhook)
/** POST /api/v1/payments/webhooks (provider from env / body) */
router.post("/", postPaymentWebhook)

export default router
