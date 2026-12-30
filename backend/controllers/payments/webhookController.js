import { processWebhook } from "../../services/payments/paymentService.js"
import logger from "../../logger/index.js"

const log = logger.child({ domain: "payments" })

/**
 * Provider webhook — unauthenticated; signature verified in service/provider.
 * Expects req.rawBody (Buffer) from narrow raw-body middleware.
 */
export async function postPaymentWebhook(req, res) {
  try {
    const providerName = req.params.provider || req.query.provider || process.env.PAYMENT_PROVIDER
    const signature =
      req.get("x-razorpay-signature") ||
      req.get("x-stub-signature") ||
      req.get("x-payment-signature")

    const result = await processWebhook({
      providerName,
      rawBody: req.rawBody || req.body,
      signature,
      headers: req.headers,
      parsedBody: Buffer.isBuffer(req.body)
        ? undefined
        : typeof req.body === "object"
          ? req.body
          : undefined,
    })

    // Always acknowledge duplicate/processed to stop provider retries when safe
    res.status(200).json({ success: true, data: result })
  } catch (err) {
    const status = err.statusCode || 500
    log.warn("Payment webhook error", {
      code: err.code,
      message: err.message,
      status,
    })
    res.status(status).json({
      success: false,
      code: err.code || "SERVER_ERROR",
      message: err.message || "Webhook processing failed",
    })
  }
}

export default { postPaymentWebhook }
