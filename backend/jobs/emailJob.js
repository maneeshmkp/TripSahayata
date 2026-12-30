import { deliverEmail } from "../services/email/emailDeliveryService.js"
import { renderNotificationEmail, renderPasswordResetEmail, renderWelcomeEmail } from "../services/email/emailTemplates.js"
import { classifySmtpError } from "../services/email/smtpResult.js"

export async function processEmailJob(job) {
  const data = job.data || {}
  try {
    if (data.template === "welcome") {
      const rendered = renderWelcomeEmail({ name: data.userName })
      return deliverEmail({
        to: data.email,
        subject: rendered.subject,
        html: rendered.html,
        template: "welcome",
        eventType: "welcome",
        idempotencyKey: data.idempotencyKey,
      })
    }
    if (data.template === "reset") {
      const rendered = renderPasswordResetEmail({ resetUrl: data.resetUrl })
      return deliverEmail({
        to: data.email,
        subject: rendered.subject,
        html: rendered.html,
        template: "reset",
        eventType: "password_reset",
        idempotencyKey: data.idempotencyKey,
      })
    }
    if (data.to && (data.subject || data.text) && !data.title && !data.template) {
      const rendered = renderNotificationEmail({
        title: data.subject || "Tripसहायता",
        message: data.text || "",
        userName: data.userName,
      })
      return deliverEmail({
        to: data.to,
        subject: data.subject || rendered.subject,
        html: data.html || rendered.html,
        template: "event",
        eventType: data.meta?.eventName || "event",
        idempotencyKey: data.meta?.eventId,
      })
    }
    const { sendNotificationEmail } = await import("../services/notifications/notificationEmailService.js")
    return sendNotificationEmail(data)
  } catch (err) {
    const verdict = classifySmtpError(err)
    if (verdict.permanent || err?.permanent) return { success: false, permanent: true }
    throw err
  }
}
