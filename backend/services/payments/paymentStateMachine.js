/**
 * Centralized payment status transition validation.
 */
import AppError from "../../utils/AppError.js"
import { PAYMENT_STATUSES, PAYMENT_TRANSITIONS } from "../../constants/payments.js"

export function canTransitionPaymentStatus(from, to) {
  const allowed = PAYMENT_TRANSITIONS[from] || []
  return allowed.includes(to)
}

export function assertPaymentTransition(from, to) {
  if (from === to) return true
  if (!canTransitionPaymentStatus(from, to)) {
    throw new AppError(
      `Invalid payment status transition: ${from} → ${to}`,
      409,
      "INVALID_PAYMENT_TRANSITION",
      { from, to, allowed: PAYMENT_TRANSITIONS[from] || [] },
    )
  }
  return true
}

export function isTerminalPaymentStatus(status) {
  return (
    status === PAYMENT_STATUSES.SUCCEEDED ||
    status === PAYMENT_STATUSES.FAILED ||
    status === PAYMENT_STATUSES.CANCELLED ||
    status === PAYMENT_STATUSES.REFUNDED
  )
}

export function isSuccessfulPaymentStatus(status) {
  return status === PAYMENT_STATUSES.SUCCEEDED
}
