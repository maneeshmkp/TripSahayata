import { PAYMENT_PROVIDERS } from "../../../constants/payments.js"
import StubPaymentProvider from "./stubProvider.js"
import RazorpayPaymentProvider from "./razorpayProvider.js"
import AppError from "../../../utils/AppError.js"

const stub = new StubPaymentProvider()
const razorpay = new RazorpayPaymentProvider()

/**
 * Resolve active payment provider.
 *
 * Explicit PAYMENT_PROVIDER=razorpay → Razorpay only (never silent Stub fallback).
 * Explicit PAYMENT_PROVIDER=stub → Stub in non-production only.
 * Unset → stub in non-production; rejected in production.
 */
export function getPaymentProvider(name) {
  const requested = String(name || process.env.PAYMENT_PROVIDER || "")
    .trim()
    .toLowerCase()

  if (requested === PAYMENT_PROVIDERS.RAZORPAY) {
    return razorpay
  }
  if (requested === PAYMENT_PROVIDERS.STUB) {
    if (process.env.NODE_ENV === "production") {
      throw new AppError(
        "Stub payment provider is not allowed in production.",
        503,
        "PAYMENT_PROVIDER_DISABLED",
      )
    }
    return stub
  }

  if (!requested && process.env.NODE_ENV === "production") {
    throw new AppError(
      "PAYMENT_PROVIDER must be explicitly configured in production.",
      503,
      "PAYMENT_PROVIDER_NOT_CONFIGURED",
    )
  }
  if (requested) {
    throw new AppError(
      "Unsupported payment provider.",
      503,
      "PAYMENT_PROVIDER_UNAVAILABLE",
    )
  }
  return stub
}

export function resolveProviderName() {
  const requested = String(process.env.PAYMENT_PROVIDER || "")
    .trim()
    .toLowerCase()
  const p = getPaymentProvider()

  // Fail early when Razorpay was explicitly requested but keys are missing
  if (requested === PAYMENT_PROVIDERS.RAZORPAY || p.name === PAYMENT_PROVIDERS.RAZORPAY) {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      throw new AppError(
        "Razorpay is selected (PAYMENT_PROVIDER=razorpay) but RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not configured.",
        503,
        "PAYMENT_PROVIDER_NOT_CONFIGURED",
      )
    }
  }

  try {
    return p.name
  } catch {
    throw new AppError("Payment provider unavailable", 503, "PAYMENT_PROVIDER_UNAVAILABLE")
  }
}

/** Safe one-line status for logs (never includes secrets). */
export function describePaymentProviderConfig() {
  const requested = String(process.env.PAYMENT_PROVIDER || "").trim() || "(unset)"
  const resolved = getPaymentProvider().name
  const hasKeyId = Boolean(process.env.RAZORPAY_KEY_ID)
  const hasKeySecret = Boolean(process.env.RAZORPAY_KEY_SECRET)
  const hasWebhookSecret = Boolean(process.env.RAZORPAY_WEBHOOK_SECRET)
  return {
    requested,
    resolved,
    razorpayKeyIdPresent: hasKeyId,
    razorpayKeySecretPresent: hasKeySecret,
    razorpayWebhookSecretPresent: hasWebhookSecret,
    keyIdPrefix: hasKeyId ? String(process.env.RAZORPAY_KEY_ID).slice(0, 8) : null,
  }
}

export { stub, razorpay }
