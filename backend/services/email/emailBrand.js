import crypto from "crypto"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const emailDir = path.dirname(fileURLToPath(import.meta.url))

/** Same deployed API host as the frontend production socket origin. */
export const CONFIGURED_PUBLIC_API_ORIGIN = "https://travel-itinerary-application-system.onrender.com"

export const EMAIL_LOGO_PATH = "/branding/tripsahayata-logo.png"
export const EMAIL_LOGO_CID = "tripsahayata-logo@tripsahayata"
export const EMAIL_LOGO_WARNING = "Email logo URL is not configured for external clients."

export const EMAIL_BRAND = Object.freeze({
  name: "Tripसहायता",
  nameLatin: "TripSahayata",
  tagline: "Your travel companion for planning, organizing, and experiencing every journey.",
  page: "#F4FAF3",
  mint: "#EAF6EA",
  card: "#FFFFFF",
  forest: "#14532D",
  emerald: "#16805A",
  text: "#17352A",
  muted: "#5F7467",
  border: "#DCE9DE",
  cta: "#00D95F",
  ctaText: "#062810",
})

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export function firstName(name) {
  const part = String(name || "").trim().split(/\s+/)[0]
  return part || "there"
}

export function appBaseUrl() {
  return (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "")
}

export function emailLogoFilePath() {
  return path.resolve(emailDir, "../../assets/branding/tripsahayata-logo.png")
}

function isLocalHostname(hostname) {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
  return host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1" || host.endsWith(".local")
}

/**
 * Accept an absolute logo URL that an external mail client can fetch.
 * Localhost and non-HTTPS production URLs are rejected. This does not contact the network.
 */
export function classifyEmailLogoUrl(raw) {
  let url
  try {
    url = new URL(String(raw || "").trim())
  } catch {
    return { ok: false, reason: "invalid" }
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, reason: "protocol" }
  if (!url.hostname || isLocalHostname(url.hostname)) return { ok: false, reason: "local" }
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") return { ok: false, reason: "https" }
  return { ok: true, url: url.toString() }
}

function logoUrlFromBase(base) {
  const trimmed = String(base || "").trim().replace(/\/+$/, "")
  if (!trimmed) return ""
  return `${trimmed}${EMAIL_LOGO_PATH}`
}

/**
 * Public logo URL for outbound mail.
 * Development does not fall back to localhost or to the production host.
 */
export function resolvePublicEmailLogoUrl() {
  const candidates = [
    { source: "EMAIL_LOGO_URL", raw: process.env.EMAIL_LOGO_URL },
    { source: "EMAIL_PUBLIC_BASE_URL", raw: logoUrlFromBase(process.env.EMAIL_PUBLIC_BASE_URL) },
    { source: "RENDER_EXTERNAL_URL", raw: logoUrlFromBase(process.env.RENDER_EXTERNAL_URL) },
  ]
  if (process.env.NODE_ENV === "production") {
    candidates.push({ source: "configured-api-origin", raw: logoUrlFromBase(CONFIGURED_PUBLIC_API_ORIGIN) })
  }
  for (const candidate of candidates) {
    if (!candidate.raw) continue
    const verdict = classifyEmailLogoUrl(candidate.raw)
    if (verdict.ok) return { url: verdict.url, source: candidate.source, reason: "" }
  }
  return { url: null, source: "", reason: EMAIL_LOGO_WARNING }
}

export function emailLogoForMessage({ preview = false } = {}) {
  const resolved = resolvePublicEmailLogoUrl()
  if (resolved.url) return { src: resolved.url, warning: "", embed: false, source: resolved.source }
  if (preview) return { src: EMAIL_LOGO_PATH, warning: EMAIL_LOGO_WARNING, embed: false, source: "preview" }
  return { src: `cid:${EMAIL_LOGO_CID}`, warning: "", embed: true, source: "cid" }
}

export function logoAttachmentsForHtml(html) {
  if (!String(html || "").includes(`cid:${EMAIL_LOGO_CID}`)) return []
  const filePath = emailLogoFilePath()
  if (!fs.existsSync(filePath)) return []
  return [
    {
      filename: "tripsahayata-logo.png",
      path: filePath,
      cid: EMAIL_LOGO_CID,
      contentType: "image/png",
      contentDisposition: "inline",
    },
  ]
}

export function hashKey(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex").slice(0, 24)
}

export function maskEmail(email) {
  const [local, domain] = String(email || "").split("@")
  if (!local || !domain) return "unknown"
  return `${local.slice(0, 1)}***@${domain}`
}

/**
 * Development-only redirect. Production always uses the account email.
 * EMAIL_TEST_MODE must be exactly "true", and this never runs in production.
 */
export function resolveRecipient(actualEmail) {
  const testMode = process.env.NODE_ENV !== "production" && process.env.EMAIL_TEST_MODE === "true"
  const testTo = String(process.env.EMAIL_TEST_RECIPIENT || "").trim()
  if (testMode && testTo) return { to: testTo, redirected: true }
  return { to: String(actualEmail || "").trim(), redirected: false }
}

export function idempotencyKey({ userId = "", eventType = "", resourceId = "", eventVersion = "" }) {
  return [eventType, userId, resourceId, eventVersion].map((part) => String(part || "-")).join(":")
}
