import {
  getSubscriptionCatalog,
  createSubscription,
  getMySubscription,
  listSubscriptionsAdmin,
  getSubscriptionAdmin,
  cancelSubscriptionForUser,
} from "../../services/subscriptions/subscriptionService.js"

function handleError(res, err) {
  // Never surface upstream provider 401 as TravelPlan session expiry
  let status = err.statusCode || err.status || 500
  let code = err.code || "SERVER_ERROR"
  if (
    status === 401 &&
    code !== "UNAUTHORIZED" &&
    code !== "AUTHENTICATION_ERROR" &&
    code !== "TOKEN_EXPIRED" &&
    code !== "INVALID_JWT" &&
    code !== "SESSION_REVOKED" &&
    code !== "NO_TOKEN"
  ) {
    status = 502
    code = code === "SERVER_ERROR" ? "PAYMENT_PROVIDER_ERROR" : code
  }
  return res.status(status).json({
    success: false,
    code,
    message: err.message || "Server error",
    ...(err.details ? { details: err.details } : {}),
  })
}

export async function getSubscriptionPlansCatalog(req, res) {
  try {
    const audience = String(req.query.audience || "user").toLowerCase()
    const data = getSubscriptionCatalog({ user: req.user, audience })
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postCreateSubscription(req, res) {
  try {
    const idempotencyKey =
      req.get("Idempotency-Key") ||
      req.get("X-Idempotency-Key") ||
      req.body?.idempotencyKey
    const result = await createSubscription(req.user, {
      planCode: req.body?.planCode || req.body?.plan,
      idempotencyKey,
    })
    res.status(result.reused ? 200 : 201).json({
      success: true,
      data: result,
      message: result.reused ? "Existing subscription returned" : "Subscription created",
    })
  } catch (err) {
    handleError(res, err)
  }
}

export async function getMySubscriptionStatus(req, res) {
  try {
    const data = await getMySubscription(req.user._id)
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function postCancelSubscription(req, res) {
  try {
    const cancelAtCycleEnd =
      req.body?.cancelAtCycleEnd !== undefined ? Boolean(req.body.cancelAtCycleEnd) : true
    const data = await cancelSubscriptionForUser(req.user, req.params.id, { cancelAtCycleEnd })
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function adminListSubscriptions(req, res) {
  try {
    const data = await listSubscriptionsAdmin({
      limit: req.query.limit,
      status: req.query.status,
      planCode: req.query.planCode,
    })
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export async function adminGetSubscription(req, res) {
  try {
    const data = await getSubscriptionAdmin(req.params.id)
    res.json({ success: true, data })
  } catch (err) {
    handleError(res, err)
  }
}

export default {
  getSubscriptionPlansCatalog,
  postCreateSubscription,
  getMySubscriptionStatus,
  postCancelSubscription,
  adminListSubscriptions,
  adminGetSubscription,
}
