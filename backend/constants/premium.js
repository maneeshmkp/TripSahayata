/**
 * Premium lifecycle — free trial + manual paid plans (one-time Razorpay orders).
 * Separate from Razorpay recurring Subscriptions (admin ₹1 test only).
 */
export const PREMIUM_TRIAL_DAYS = 3

export const PREMIUM_ACCESS_STATES = Object.freeze({
  FREE_ELIGIBLE_FOR_TRIAL: "FREE_ELIGIBLE_FOR_TRIAL",
  TRIALING: "TRIALING",
  TRIAL_EXPIRED: "TRIAL_EXPIRED",
  PAID_ACTIVE: "PAID_ACTIVE",
  PAID_EXPIRED: "PAID_EXPIRED",
  PAYMENT_PENDING: "PAYMENT_PENDING",
})

export const PREMIUM_ENTITLEMENT_SOURCES = Object.freeze({
  TRIAL: "trial",
  PAYMENT: "payment",
  SUBSCRIPTION: "subscription",
  LEGACY: "legacy",
})

/** Reminder keys stored on entitlement.metadata.reminders */
export const PREMIUM_REMINDER_KEYS = Object.freeze({
  TRIAL_48H: "trial48h",
  TRIAL_24H: "trial24h",
  TRIAL_3H: "trial3h",
  RENEW_7D: "renew7d",
  RENEW_3D: "renew3d",
  RENEW_1D: "renew1d",
  RENEW_DAY: "renewDay",
})

export function addCalendarMonths(date, months) {
  const d = new Date(date)
  const day = d.getUTCDate()
  d.setUTCMonth(d.getUTCMonth() + Number(months))
  // Clamp overflow (e.g. Jan 31 + 1 month)
  if (d.getUTCDate() < day) d.setUTCDate(0)
  return d
}

export function addTrialDays(date, days = PREMIUM_TRIAL_DAYS) {
  const d = new Date(date)
  d.setUTCDate(d.getUTCDate() + Number(days))
  return d
}
