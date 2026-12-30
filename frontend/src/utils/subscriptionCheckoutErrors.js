/** Map subscription API errors to safe user-facing copy. */
export function formatSubscriptionCheckoutError(err, { isDev = false } = {}) {
  const data = err?.response?.data || {}
  const code = data.code || err?.code || ""
  const msg = data.message || err?.message || "Subscription checkout failed"

  if (msg === "Checkout closed" || msg === "Checkout dismissed") return null

  const byCode = {
    RAZORPAY_SUBSCRIPTIONS_NOT_ENABLED:
      "Razorpay Subscriptions are not enabled for these API keys. Enable Subscriptions in the Razorpay Dashboard (Test mode), then retry.",
    PAYMENT_PROVIDER_NOT_CONFIGURED: "Payment provider is not configured correctly.",
    INVALID_PLAN_CONFIGURATION:
      "Subscription plan configuration is invalid for Razorpay. Please contact support or try again after a deploy.",
    TEST_SUBSCRIPTION_DISABLED: "The ₹1 test subscription is disabled in this environment.",
    AUTHORIZATION_ERROR: msg,
    VALIDATION_ERROR: msg,
    PAYMENT_PROVIDER_ERROR: isDev
      ? msg
      : "Unable to initialize Razorpay subscription. Please try again.",
  }

  let text = byCode[code] || msg
  if (isDev && code && !String(text).includes(code)) {
    text = `${text} [${code}]`
  }
  return text
}
