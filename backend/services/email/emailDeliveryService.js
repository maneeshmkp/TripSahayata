import nodemailer from "nodemailer"
import logger from "../../logger/index.js"
import EmailDelivery from "../../models/EmailDelivery.js"
import { EMAIL_BRAND, hashKey, logoAttachmentsForHtml, maskEmail, resolveRecipient } from "./emailBrand.js"
import { classifySmtpError, deliveryFromSmtp } from "./smtpResult.js"

const log = logger.child({ domain: "email" })

export function smtpAuth() {
  const user = String(process.env.EMAIL_USER || "").trim()
  const pass = String(process.env.EMAIL_PASSWORD || process.env.EMAIL_PASS || "")
    .trim()
    .replace(/\s+/g, "")
  return { user, pass }
}

export function createTransporter() {
  const { user, pass } = smtpAuth()
  if (!user || !pass) return null
  return nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  })
}

async function record(key, patch) {
  try {
    return await EmailDelivery.findOneAndUpdate({ idempotencyKey: key }, { $set: patch }, { upsert: true, new: true })
  } catch (err) {
    if (err?.code === 11000) return EmailDelivery.findOne({ idempotencyKey: key })
    return null
  }
}

/**
 * Send one branded message. Permanent SMTP failures are returned, not thrown.
 * Transient failures throw so the existing email queue can retry with backoff.
 */
export async function deliverEmail({
  to,
  subject,
  html,
  template = "generic",
  eventType = template,
  resourceId = "",
  userId = null,
  idempotencyKey,
}) {
  const key = idempotencyKey || `${eventType}:${hashKey(to)}:${hashKey(subject)}`
  const existing = await EmailDelivery.findOne({ idempotencyKey: key }).catch(() => null)
  if (existing?.status === "sent") {
    log.info("email_skipped_duplicate", { template, eventType })
    return { success: true, duplicate: true, messageId: existing.providerMessageId }
  }

  const recipient = resolveRecipient(to)
  if (!recipient.to || !recipient.to.includes("@")) {
    await record(key, { template, eventType, resourceId, userId, status: "failed", lastErrorCode: "invalid", recipientHash: hashKey(to), attempts: (existing?.attempts || 0) + 1 })
    log.warn("email_invalid_recipient", { template, eventType })
    return { success: false, permanent: true, code: "invalid" }
  }

  const transporter = createTransporter()
  if (!transporter) {
    log.warn("email_skipped_unconfigured", { template })
    return { success: false, permanent: false, message: "Email not configured" }
  }

  await record(key, {
    template,
    eventType,
    resourceId,
    userId,
    status: existing ? "retrying" : "sending",
    recipientHash: hashKey(recipient.to),
    attempts: (existing?.attempts || 0) + 1,
  })
  const started = Date.now()
  log.info("email_attempted", { template, eventType, provider: "gmail", redirected: recipient.redirected })

  try {
    const attachments = logoAttachmentsForHtml(html)
    const info = await transporter.sendMail({
      from: `${EMAIL_BRAND.name} <${smtpAuth().user}>`,
      to: recipient.to,
      subject,
      html,
      attachments,
    })
    const summary = deliveryFromSmtp(info)
    if (summary.rejected > 0 && summary.accepted === 0) {
      await record(key, { status: "failed", lastErrorCode: "rejected", providerMessageId: summary.messageId })
      log.warn("email_failed", { template, eventType, provider: "gmail", code: "rejected", ms: Date.now() - started })
      return { success: false, permanent: true, code: "rejected", ...summary }
    }
    await record(key, { status: "sent", providerMessageId: summary.messageId, lastErrorCode: "" })
    log.info("email_sent", { template, eventType, provider: "gmail", ms: Date.now() - started, accepted: summary.accepted, rejected: summary.rejected })
    return { success: true, ...summary }
  } catch (err) {
    const verdict = classifySmtpError(err)
    await record(key, { status: "failed", lastErrorCode: String(verdict.code) })
    log.warn(verdict.permanent ? "email_failed" : "email_retry", {
      template,
      eventType,
      provider: "gmail",
      code: verdict.code,
      ms: Date.now() - started,
      recipient: maskEmail(recipient.to),
    })
    if (verdict.permanent) {
      return { success: false, permanent: true, code: verdict.code, message: "Address was rejected" }
    }
    const error = new Error("Temporary email delivery failure")
    error.transient = true
    error.code = verdict.code
    throw error
  }
}
