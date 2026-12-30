/** Map premium / payment API errors to safe user-facing copy. Never treat provider errors as logout. */
export function formatPremiumCheckoutError(err, { isDev = false } = {}) {
  const data = err?.response?.data || {}
  const code = data.code || err?.code || ""
  const msg = data.message || err?.message || "Payment failed"

  if (msg === "Checkout closed" || msg === "Checkout dismissed") return null

  const byCode = {
    TRIAL_ALREADY_USED: "Your free trial has already been used on this account.",
    PREMIUM_ALREADY_ACTIVE: "Premium is already active on this account.",
    USE_ONE_TIME_CHECKOUT:
      "This plan uses one-time checkout. Please choose Quarterly, Half-Yearly, or Annual on this page.",
    IDEMPOTENCY_KEY_REQUIRED: "Please retry checkout.",
    CHECKOUT_SESSION_STALE: "Your previous checkout session expired. Please try again.",
    PAYMENT_PROVIDER_NOT_CONFIGURED: "Payment provider is not configured correctly.",
    PAYMENT_PROVIDER_ERROR: isDev ? msg : "Unable to start payment. Please try again.",
    PAYMENT_SIGNATURE_INVALID: "We couldn't verify that payment. No Premium access has been activated.",
    PAYMENT_ORDER_MISMATCH: "Payment details did not match this order. Please try again.",
    PAYMENT_AMOUNT_MISMATCH: "Payment amount did not match the selected plan.",
    VALIDATION_ERROR: msg,
    AUTHORIZATION_ERROR: msg,
  }

  let text = byCode[code] || msg
  if (isDev && code && !String(text).includes(code)) {
    text = `${text} [${code}]`
  }
  return text
}
