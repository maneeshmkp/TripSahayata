import {
  getCatalog,
  createPayment,
  listPaymentsForUser,
  getPaymentForUser,
  cancelPaymentForUser,
  verifyPaymentForUser,
} from "../../services/payments/paymentService.js"
import { getUserEntitlements } from "../../services/payments/entitlementService.js"

function handleError(res, err) {
  const status = err.statusCode || err.status || 500
  return res.status(status).json({
    success: false,
    code: err.code || "SERVER_ERROR",
    message: err.message || "Server error",
    ...(err.details ? { details: err.details } : {}),
  })
}

export async function getPaymentCatalog(req, res) {
  try {
    const data = getCatalog()
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postCreatePayment(req, res) {
  try {
    const idempotencyKey =
      req.get("Idempotency-Key") ||
      req.get("X-Idempotency-Key") ||
      req.body?.idempotencyKey
    const result = await createPayment(req.user, {
      productCode: req.body?.productCode || req.body?.plan || "premium",
      tripId: req.body?.tripId || null,
      idempotencyKey,
      description: req.body?.description,
    })
    res.status(result.reused ? 200 : 201).json({
      success: true,
      data: result,
      message: result.reused ? "Existing payment returned" : "Payment created",
    })
  } catch (err) {
    handleError(res, err)
  }
}

export async function getMyPayments(req, res) {
  try {
    const data = await listPaymentsForUser(req.user._id, { limit: req.query.limit })
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function getPaymentById(req, res) {
  try {
    const data = await getPaymentForUser(req.user._id, req.params.id)
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postCancelPayment(req, res) {
  try {
    const data = await cancelPaymentForUser(req.user._id, req.params.id)
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postVerifyPayment(req, res) {
  try {
    const data = await verifyPaymentForUser(req.user._id, req.params.id, {
      providerOrderId:
        req.body?.razorpay_order_id || req.body?.providerOrderId || req.body?.orderId,
      providerPaymentId:
        req.body?.razorpay_payment_id || req.body?.providerPaymentId || req.body?.paymentId,
      signature: req.body?.razorpay_signature || req.body?.signature,
    })
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function getMyEntitlements(req, res) {
  try {
    const data = await getUserEntitlements(req.user._id)
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export default {
  getPaymentCatalog,
  postCreatePayment,
  getMyPayments,
  getPaymentById,
  postCancelPayment,
  postVerifyPayment,
  getMyEntitlements,
}
