import { EMAIL_ELIGIBLE_TYPES, categoryForType, NOTIFICATION_CATEGORIES } from "../../constants/notificationTypes.js"
import { deliverEmail } from "../email/emailDeliveryService.js"
import { renderNotificationEmail } from "../email/emailTemplates.js"

export function emailAllowedBySettings(settings, type) {
  if (!settings || settings.emailEnabled === false) return false
  const category = categoryForType(type)
  if (category === NOTIFICATION_CATEGORIES.BOOKINGS && settings.bookingAlerts === false) return false
  if (category === NOTIFICATION_CATEGORIES.BUDGET && settings.budgetAlerts === false) return false
  if (category === NOTIFICATION_CATEGORIES.WEATHER && settings.weatherAlerts === false) return false
  if (category === NOTIFICATION_CATEGORIES.AI && settings.aiReminders === false) return false
  if (category === NOTIFICATION_CATEGORIES.AI && type === "STORY_READY" && settings.storyEmails === false) return false
  if (category === NOTIFICATION_CATEGORIES.TRAVEL && settings.tripEmails === false) return false
  if (category === NOTIFICATION_CATEGORIES.COLLABORATION && settings.collaborationAlerts === false) return false
  return true
}

export async function sendNotificationEmail({
  email,
  userName,
  title,
  message,
  actionUrl,
  tripName,
  eventDate,
  type,
  notificationId,
  idempotencyKey,
  kind,
}) {
  const rendered = renderNotificationEmail({
    title,
    message,
    actionUrl,
    tripName,
    eventDate,
    userName,
    kind: kind || (type === "STORY_READY" ? "ai" : "notification"),
  })
  return deliverEmail({
    to: email,
    subject: rendered.subject,
    html: rendered.html,
    template: type === "STORY_READY" ? "story" : "notification",
    eventType: type || "notification",
    resourceId: notificationId || "",
    idempotencyKey: idempotencyKey || (notificationId ? `notification:${notificationId}` : undefined),
  })
}

export function shouldEmailForType(type) {
  return EMAIL_ELIGIBLE_TYPES.has(type)
}
