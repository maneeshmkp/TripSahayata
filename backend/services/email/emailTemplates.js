import { EMAIL_BRAND, appBaseUrl, escapeHtml, firstName } from "./emailBrand.js"
import { emailButton, emailCard, renderEmail } from "./emailLayout.js"

export function renderWelcomeEmail({ name, preview = false }) {
  const base = appBaseUrl()
  const who = firstName(name)
  const cards = [
    emailCard("Plan your itinerary", "Organize every day of your journey."),
    emailCard("Discover places", "Find hotels, activities, restaurants and experiences."),
    emailCard("Stay organized", "Bookings, documents, expenses and travel information in one place."),
    emailCard("Capture memories", "Save your real travel photos and build your trip story."),
  ].join("")
  return {
    subject: `Welcome to ${EMAIL_BRAND.name}`,
    html: renderEmail({
      preheader: "Your next journey starts here.",
      eyebrow: EMAIL_BRAND.name,
      title: `Welcome to ${EMAIL_BRAND.name}, ${who}`,
      intro: "Your next journey starts here. Plan your trip, organize your bookings, discover places, manage expenses, save memories, and let AI help you along the way.",
      bodyHtml: `${cards}${emailButton(base, `Explore ${EMAIL_BRAND.name}`)}${emailButton(`${base}/create`, "Create your first trip")}`,
      footerNote: `You're receiving this email because you created an account with ${EMAIL_BRAND.name}.`,
      preview,
    }),
  }
}

export function renderPasswordResetEmail({ resetUrl, preview = false }) {
  const safeUrl = escapeHtml(resetUrl)
  return {
    subject: `Reset your ${EMAIL_BRAND.name} password`,
    html: renderEmail({
      preheader: "This password reset link expires in 30 minutes.",
      eyebrow: "Account security",
      title: "Reset your password",
      intro: "We received a request to reset your password. If you made this request, use the button below. The link expires in 30 minutes.",
      bodyHtml: `${emailButton(resetUrl, "Reset your password")}
        <p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:${EMAIL_BRAND.muted};">If the button does not open, copy this link into your browser:</p>
        <p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;word-break:break-all;color:${EMAIL_BRAND.forest};">${safeUrl}</p>
        <p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:${EMAIL_BRAND.text};">If you did not ask for this, you can ignore the email. Your password will stay the same.</p>`,
      footerNote: `This is a security email from ${EMAIL_BRAND.name}. It is not a marketing message.`,
      preview,
    }),
  }
}

export function renderNotificationEmail({ title, message, actionUrl, tripName, eventDate, userName, kind = "notification", preview = false }) {
  const lines = []
  if (tripName) lines.push(emailCard("Trip", tripName))
  if (eventDate) lines.push(emailCard("When", eventDate))
  const eyebrow = kind === "ai" ? "AI-generated story" : kind === "recap" ? "Your trip recap" : EMAIL_BRAND.name
  return {
    subject: title || EMAIL_BRAND.name,
    html: renderEmail({
      preheader: message || "",
      eyebrow,
      title: title || "An update from your trip",
      intro: userName ? `Hi ${firstName(userName)},` : "Hi,",
      bodyHtml: `<p style="margin:0 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:${EMAIL_BRAND.text};">${escapeHtml(message || "")}</p>
        ${lines.join("")}
        ${actionUrl ? emailButton(actionUrl, "Open in Tripसहायता") : ""}
        <p style="margin:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:${EMAIL_BRAND.muted};">You can change optional email notifications in your account. Security emails still arrive.</p>`,
      preview,
    }),
  }
}

export function renderPreview(template) {
  const base = appBaseUrl()
  if (template === "welcome") return renderWelcomeEmail({ name: "Avery", preview: true })
  if (template === "reset") return renderPasswordResetEmail({ resetUrl: `${base}/reset-password/sample-token`, preview: true })
  if (template === "booking") {
    return renderNotificationEmail({
      title: "Your hotel booking is still pending",
      message: "Hotel Neri is saved on your Barcelona trip and has not been confirmed yet.",
      tripName: "Barcelona",
      actionUrl: `${base}/itineraries/sample#bookings`,
      userName: "Avery",
      preview: true,
    })
  }
  if (template === "trip-reminder") {
    return renderNotificationEmail({
      title: "Your Barcelona trip starts tomorrow",
      message: "Day 1 includes Hotel Neri and Gothic Quarter.",
      tripName: "Barcelona",
      eventDate: "Oct 3, 2026",
      actionUrl: `${base}/itineraries/sample`,
      userName: "Avery",
      preview: true,
    })
  }
  if (template === "story") {
    return renderNotificationEmail({
      kind: "ai",
      title: "Your Barcelona story is ready",
      message: "This story was created with AI from your itinerary and memories. It only uses details already on the trip.",
      tripName: "Barcelona",
      actionUrl: `${base}/itineraries/sample#story`,
      userName: "Avery",
      preview: true,
    })
  }
  return null
}
