import "../config/loadEnv.js"
import mongoose from "mongoose"
import connectDB from "../config/db.js"
import { DEFAULT_PRODUCTION_FRONTEND_URL } from "../config/corsOrigins.js"
import { deliverEmail } from "../services/email/emailDeliveryService.js"
import { emailLogoForMessage } from "../services/email/emailBrand.js"
import { renderNotificationEmail } from "../services/email/emailTemplates.js"

const to = String(process.env.EMAIL_TEST_RECIPIENT || "").trim()
if (!to) {
  console.error("EMAIL_TEST_RECIPIENT is required")
  process.exit(1)
}

function summary(result) {
  return {
    success: Boolean(result?.success),
    queued: Boolean(result?.queued),
    permanent: Boolean(result?.permanent),
    messageId: result?.messageId || "",
    accepted: result?.accepted ?? null,
    rejected: result?.rejected ?? null,
    code: result?.code || "",
  }
}

process.env.EMAIL_TEST_MODE = "false"
await connectDB()
if (mongoose.connection.readyState !== 1) {
  console.error("database unavailable")
  process.exit(1)
}

const stamp = Date.now().toString(36)
const logo = emailLogoForMessage()
const appLink = /^https:\/\//.test(process.env.FRONTEND_URL || "")
  ? process.env.FRONTEND_URL.replace(/\/+$/, "")
  : DEFAULT_PRODUCTION_FRONTEND_URL
const trip = renderNotificationEmail({
  title: "Your Barcelona trip starts tomorrow",
  message: "Day 1 includes the plans already saved on your trip.",
  tripName: "Barcelona",
  userName: "Maneesh",
  actionUrl: `${appLink}/itineraries`,
})
const tripResult = await deliverEmail({
  to,
  subject: trip.subject,
  html: trip.html,
  template: "trip-reminder",
  eventType: "ACTIVITY_REMINDER",
  idempotencyKey: `trip-logo-check:${stamp}`,
}).catch((err) => ({ success: false, code: err.code || "transient", message: err.message }))

console.log(JSON.stringify({
  logo: { source: logo.source, embed: logo.embed, public: Boolean(logo.src.startsWith("https://")) },
  trip: summary(tripResult),
}))
await mongoose.disconnect()
process.exit(tripResult?.success ? 0 : 1)
