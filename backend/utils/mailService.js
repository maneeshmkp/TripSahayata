import { hashKey } from "../services/email/emailBrand.js"
import { deliverEmail } from "../services/email/emailDeliveryService.js"
import { renderPasswordResetEmail, renderWelcomeEmail } from "../services/email/emailTemplates.js"

async function enqueueOrSend(payload, jobId) {
  try {
    const { jobs } = await import("../queues/index.js")
    const job = await jobs.email(payload, { jobId })
    if (job) return { success: true, queued: true }
  } catch {
    /* Redis unavailable or the job id already exists — send directly below when needed. */
  }
  return null
}

export const sendPasswordResetEmail = async (email, resetToken, resetUrl) => {
  const rendered = renderPasswordResetEmail({ resetUrl })
  const key = `reset:${hashKey(email)}:${hashKey(resetToken)}`
  try {
    return await deliverEmail({
      to: email,
      subject: rendered.subject,
      html: rendered.html,
      template: "reset",
      eventType: "password_reset",
      idempotencyKey: key,
    })
  } catch (err) {
    return { success: false, message: err.message, code: err.code, transient: true }
  }
}

export const sendWelcomeEmail = async (email, userName) => {
  const rendered = renderWelcomeEmail({ name: userName })
  const key = `welcome:${hashKey(email)}`
  const queued = await enqueueOrSend(
    { template: "welcome", email, userName, idempotencyKey: key },
    `welcome-${hashKey(email)}`,
  )
  if (queued) return queued
  try {
    return await deliverEmail({
      to: email,
      subject: rendered.subject,
      html: rendered.html,
      template: "welcome",
      eventType: "welcome",
      idempotencyKey: key,
    })
  } catch (err) {
    return { success: false, message: err.message, transient: true }
  }
}
