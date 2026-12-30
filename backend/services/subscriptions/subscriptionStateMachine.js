import AppError from "../../utils/AppError.js"
import { SUBSCRIPTION_TRANSITIONS } from "../../constants/subscriptions.js"

export function canTransitionSubscriptionStatus(from, to) {
  if (from === to) return true
  const allowed = SUBSCRIPTION_TRANSITIONS[from] || []
  return allowed.includes(to)
}

export function assertSubscriptionTransition(from, to) {
  if (from === to) return true
  if (!canTransitionSubscriptionStatus(from, to)) {
    throw new AppError(
      `Invalid subscription status transition: ${from} → ${to}`,
      409,
      "INVALID_SUBSCRIPTION_TRANSITION",
      { from, to, allowed: SUBSCRIPTION_TRANSITIONS[from] || [] },
    )
  }
  return true
}
