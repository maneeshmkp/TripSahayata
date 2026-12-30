import test from "node:test"
import assert from "node:assert/strict"
import {
  EMAIL_LOGO_WARNING,
  classifyEmailLogoUrl,
  emailLogoForMessage,
  idempotencyKey,
  logoAttachmentsForHtml,
  resolvePublicEmailLogoUrl,
  resolveRecipient,
} from "../services/email/emailBrand.js"
import { renderPasswordResetEmail, renderPreview, renderWelcomeEmail } from "../services/email/emailTemplates.js"
import { classifySmtpError } from "../services/email/smtpResult.js"
import { emailAllowedBySettings } from "../services/notifications/notificationEmailService.js"

test("welcome email uses Tripसहायता and does not use the old product name", () => {
  const welcome = renderWelcomeEmail({ name: "New Google" })
  assert.match(welcome.subject, /Tripसहायता/)
  assert.match(welcome.html, /Welcome to Tripसहायता, New/)
  assert.equal(welcome.html.includes("Travel Itinerary"), false)
  assert.equal(welcome.html.includes("TravelPlan"), false)
  assert.match(welcome.html, /Create your first trip/)
  assert.match(welcome.html, /alt="Tripसहायता"/)
  assert.equal(/src="https?:\/\/(localhost|127\.0\.0\.1)/.test(welcome.html), false)
})

test("outbound mail embeds the logo when no public URL is configured", () => {
  const previous = {
    node: process.env.NODE_ENV,
    logo: process.env.EMAIL_LOGO_URL,
    base: process.env.EMAIL_PUBLIC_BASE_URL,
    render: process.env.RENDER_EXTERNAL_URL,
  }
  process.env.NODE_ENV = "development"
  delete process.env.EMAIL_LOGO_URL
  delete process.env.EMAIL_PUBLIC_BASE_URL
  delete process.env.RENDER_EXTERNAL_URL
  const welcome = renderWelcomeEmail({ name: "Avery" })
  assert.match(welcome.html, /src="cid:tripsahayata-logo@tripsahayata"/)
  assert.equal(/<img[^>]+src="https?:\/\/(localhost|127\.0\.0\.1)/.test(welcome.html), false)
  assert.equal(welcome.html.includes(EMAIL_LOGO_WARNING), false)
  assert.equal(logoAttachmentsForHtml(welcome.html).length, 1)
  assert.equal(logoAttachmentsForHtml(welcome.html)[0].contentType, "image/png")
  const preview = renderPreview("welcome")
  assert.match(preview.html, /Email logo URL is not configured for external clients\./)
  assert.match(preview.html, /src="\/branding\/tripsahayata-logo.png"/)
  assert.equal(/<img[^>]+src="https?:\/\/(localhost|127\.0\.0\.1)/.test(preview.html), false)
  process.env.NODE_ENV = previous.node
  if (previous.logo == null) delete process.env.EMAIL_LOGO_URL
  else process.env.EMAIL_LOGO_URL = previous.logo
  if (previous.base == null) delete process.env.EMAIL_PUBLIC_BASE_URL
  else process.env.EMAIL_PUBLIC_BASE_URL = previous.base
  if (previous.render == null) delete process.env.RENDER_EXTERNAL_URL
  else process.env.RENDER_EXTERNAL_URL = previous.render
})

test("logo URL rejects localhost and accepts an explicit public URL", () => {
  assert.equal(classifyEmailLogoUrl("http://localhost:3000/branding/tripsahayata-logo.png").ok, false)
  assert.equal(classifyEmailLogoUrl("http://127.0.0.1:5000/branding/tripsahayata-logo.png").ok, false)
  const previous = {
    node: process.env.NODE_ENV,
    logo: process.env.EMAIL_LOGO_URL,
    base: process.env.EMAIL_PUBLIC_BASE_URL,
    render: process.env.RENDER_EXTERNAL_URL,
  }
  process.env.NODE_ENV = "production"
  process.env.EMAIL_LOGO_URL = "http://127.0.0.1:5000/branding/tripsahayata-logo.png"
  delete process.env.EMAIL_PUBLIC_BASE_URL
  delete process.env.RENDER_EXTERNAL_URL
  assert.equal(resolvePublicEmailLogoUrl().url, "https://travel-itinerary-application-system.onrender.com/branding/tripsahayata-logo.png")
  process.env.EMAIL_LOGO_URL = "https://cdn.example.com/branding/tripsahayata-logo.png"
  assert.equal(resolvePublicEmailLogoUrl().source, "EMAIL_LOGO_URL")
  assert.equal(emailLogoForMessage().embed, false)
  process.env.NODE_ENV = previous.node
  if (previous.logo == null) delete process.env.EMAIL_LOGO_URL
  else process.env.EMAIL_LOGO_URL = previous.logo
  if (previous.base == null) delete process.env.EMAIL_PUBLIC_BASE_URL
  else process.env.EMAIL_PUBLIC_BASE_URL = previous.base
  if (previous.render == null) delete process.env.RENDER_EXTERNAL_URL
  else process.env.RENDER_EXTERNAL_URL = previous.render
})

test("password reset email keeps the link in the message and out of the subject", () => {
  const reset = renderPasswordResetEmail({ resetUrl: "http://localhost:3000/reset-password/secret-token" })
  assert.equal(reset.subject.includes("secret-token"), false)
  assert.match(reset.html, /secret-token/)
  assert.match(reset.html, /30 minutes/)
})

test("previews are fixtures and do not include passport or payment language", () => {
  for (const name of ["welcome", "reset", "booking", "trip-reminder", "story"]) {
    const rendered = renderPreview(name)
    assert.ok(rendered.html)
    assert.equal(/passport|card number|cvv/i.test(rendered.html), false)
  }
  assert.equal(renderPreview("unknown"), null)
  assert.match(renderPreview("story").html, /AI-generated story/)
})

test("mailbox failures are permanent and timeouts can be retried", () => {
  assert.equal(classifySmtpError({ responseCode: 550, response: "550 5.1.1 Address not found" }).permanent, true)
  assert.equal(classifySmtpError({ code: "ETIMEDOUT", message: "connection timeout" }).permanent, false)
  assert.equal(classifySmtpError({ responseCode: 421, message: "try again" }).permanent, false)
})

test("the same booking confirmation key stays stable", () => {
  const key = idempotencyKey({ userId: "u1", eventType: "booking.confirmed", resourceId: "b1", eventVersion: "1" })
  assert.equal(key, idempotencyKey({ userId: "u1", eventType: "booking.confirmed", resourceId: "b1", eventVersion: "1" }))
  assert.notEqual(key, idempotencyKey({ userId: "u1", eventType: "booking.confirmed", resourceId: "b2", eventVersion: "1" }))
})

test("optional story email follows preferences and security mail is not in that switch", () => {
  assert.equal(emailAllowedBySettings({ emailEnabled: true, storyEmails: false, aiReminders: true }, "STORY_READY"), false)
  assert.equal(emailAllowedBySettings({ emailEnabled: false }, "FLIGHT_DEPARTURE"), false)
  assert.equal(emailAllowedBySettings({ emailEnabled: true, tripEmails: true }, "FLIGHT_DEPARTURE"), true)
  assert.equal(emailAllowedBySettings({ emailEnabled: true, tripEmails: false }, "HOTEL_CHECKIN"), false)
})

test("production never redirects to the test recipient", () => {
  const previousNode = process.env.NODE_ENV
  const previousMode = process.env.EMAIL_TEST_MODE
  const previousTo = process.env.EMAIL_TEST_RECIPIENT
  process.env.NODE_ENV = "production"
  process.env.EMAIL_TEST_MODE = "true"
  process.env.EMAIL_TEST_RECIPIENT = "person@example.com"
  assert.deepEqual(resolveRecipient("traveler@example.com"), { to: "traveler@example.com", redirected: false })
  process.env.NODE_ENV = "development"
  assert.deepEqual(resolveRecipient("traveler@example.com"), { to: "person@example.com", redirected: true })
  process.env.NODE_ENV = previousNode
  process.env.EMAIL_TEST_MODE = previousMode
  process.env.EMAIL_TEST_RECIPIENT = previousTo
})
