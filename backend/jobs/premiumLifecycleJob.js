/**
 * Premium lifecycle — expire trials/paid periods + send idempotent reminders.
 */
import PremiumEntitlement from "../models/PremiumEntitlement.js"
import {
  ENTITLEMENT_CAPABILITIES,
  ENTITLEMENT_STATUSES,
} from "../constants/payments.js"
import {
  PREMIUM_ENTITLEMENT_SOURCES,
  PREMIUM_REMINDER_KEYS,
} from "../constants/premium.js"
import { expireEntitlement } from "../services/payments/entitlementService.js"
import {
  createNotification,
  buildActionUrl,
} from "../services/notifications/notificationService.js"
import { NOTIFICATION_TYPES } from "../constants/notificationTypes.js"
import logger from "../logger/index.js"

const log = logger.child({ domain: "premium-lifecycle" })

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

function reminderAlreadySent(doc, key) {
  return Boolean(doc.metadata?.reminders?.[key])
}

async function markReminderSent(doc, key) {
  const reminders = { ...(doc.metadata?.reminders || {}), [key]: new Date().toISOString() }
  doc.metadata = { ...(doc.metadata || {}), reminders }
  await PremiumEntitlement.updateOne({ _id: doc._id }, { $set: { metadata: doc.metadata } })
}

async function sendPremiumReminder(doc, { key, title, message }) {
  if (reminderAlreadySent(doc, key)) return false
  try {
    await createNotification({
      userId: doc.userId,
      type: NOTIFICATION_TYPES.PREMIUM_REMINDER,
      title,
      message,
      priority: "HIGH",
      actionUrl: buildActionUrl("/premium"),
      metadata: {
        dedupKey: `premium:${key}:${doc._id}`,
        entitlementId: String(doc._id),
        reminderKey: key,
      },
      sendEmail: true,
      skipSettingsCheck: true,
    })
    await markReminderSent(doc, key)
    return true
  } catch (err) {
    log.warn("Premium reminder failed", { error: err.message, key, entitlementId: String(doc._id) })
    return false
  }
}

async function expireDueEntitlements(now) {
  const due = await PremiumEntitlement.find({
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    status: ENTITLEMENT_STATUSES.ACTIVE,
    expiresAt: { $ne: null, $lte: now },
  }).limit(200)

  let expired = 0
  for (const doc of due) {
    await expireEntitlement(doc, doc.source === PREMIUM_ENTITLEMENT_SOURCES.TRIAL ? "trial_expired" : "paid_expired")
    expired += 1
  }
  return expired
}

async function processTrialReminders(now) {
  const activeTrials = await PremiumEntitlement.find({
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    status: ENTITLEMENT_STATUSES.ACTIVE,
    source: PREMIUM_ENTITLEMENT_SOURCES.TRIAL,
    expiresAt: { $gt: now },
  }).limit(300)

  let sent = 0
  for (const doc of activeTrials) {
    const end = new Date(doc.expiresAt || doc.trialEndAt)
    const msLeft = end.getTime() - now.getTime()

    const windows = [
      {
        key: PREMIUM_REMINDER_KEYS.TRIAL_48H,
        min: 24 * HOUR,
        max: 48 * HOUR + HOUR,
        title: "Premium trial ending soon",
        message:
          "Your TravelPlan Premium free trial ends in 2 days. Choose a plan to continue Premium access.",
      },
      {
        key: PREMIUM_REMINDER_KEYS.TRIAL_24H,
        min: 3 * HOUR,
        max: 24 * HOUR + HOUR,
        title: "Premium trial ends tomorrow",
        message:
          "Your TravelPlan Premium free trial ends tomorrow. Subscribe now to continue Premium access.",
      },
      {
        key: PREMIUM_REMINDER_KEYS.TRIAL_3H,
        min: 0,
        max: 3 * HOUR + 30 * 60 * 1000,
        title: "Premium trial expires soon",
        message:
          "Your TravelPlan Premium free trial expires soon. Choose a plan to continue Premium access.",
      },
    ]

    for (const w of windows) {
      if (msLeft <= w.max && msLeft > w.min) {
        if (await sendPremiumReminder(doc, w)) sent += 1
        break
      }
    }
  }
  return sent
}

async function processPaidRenewalReminders(now) {
  const paid = await PremiumEntitlement.find({
    capability: ENTITLEMENT_CAPABILITIES.PREMIUM,
    status: ENTITLEMENT_STATUSES.ACTIVE,
    source: { $in: [PREMIUM_ENTITLEMENT_SOURCES.PAYMENT, PREMIUM_ENTITLEMENT_SOURCES.LEGACY] },
    expiresAt: { $gt: now },
  }).limit(300)

  let sent = 0
  for (const doc of paid) {
    const end = new Date(doc.expiresAt)
    const msLeft = end.getTime() - now.getTime()

    const windows = [
      {
        key: PREMIUM_REMINDER_KEYS.RENEW_7D,
        min: 3 * DAY,
        max: 7 * DAY + HOUR,
        title: "Premium renews soon",
        message:
          "Your TravelPlan Premium plan expires in 7 days. Renew now to continue uninterrupted access.",
      },
      {
        key: PREMIUM_REMINDER_KEYS.RENEW_3D,
        min: 1 * DAY,
        max: 3 * DAY + HOUR,
        title: "Premium expires in 3 days",
        message:
          "Your TravelPlan Premium plan expires in 3 days. Renew now to continue uninterrupted access.",
      },
      {
        key: PREMIUM_REMINDER_KEYS.RENEW_1D,
        min: 6 * HOUR,
        max: 1 * DAY + HOUR,
        title: "Premium expires tomorrow",
        message:
          "Your TravelPlan Premium plan expires tomorrow. Renew now to continue uninterrupted access.",
      },
      {
        key: PREMIUM_REMINDER_KEYS.RENEW_DAY,
        min: 0,
        max: 6 * HOUR,
        title: "Premium expires today",
        message:
          "Your TravelPlan Premium plan expires today. Renew now to continue uninterrupted access.",
      },
    ]

    for (const w of windows) {
      if (msLeft <= w.max && msLeft > w.min) {
        if (await sendPremiumReminder(doc, w)) sent += 1
        break
      }
    }
  }
  return sent
}

export async function processPremiumLifecycleJob(_job) {
  const now = new Date()
  const expired = await expireDueEntitlements(now)
  const trialReminders = await processTrialReminders(now)
  const renewReminders = await processPaidRenewalReminders(now)
  log.info("Premium lifecycle job complete", { expired, trialReminders, renewReminders })
  return { expired, trialReminders, renewReminders }
}
