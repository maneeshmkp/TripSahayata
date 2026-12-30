/**
 * Local-only opt-in so itinerary testing can pass the Copilot AI meter.
 * Default off. Never treats a missing NODE_ENV as development.
 */

const HOSTED_ENV_KEYS = [
  "RENDER",
  "RENDER_SERVICE_ID",
  "RENDER_EXTERNAL_URL",
  "FLY_APP_NAME",
  "VERCEL",
  "VERCEL_ENV",
  "DYNO",
  "K_SERVICE",
]

export function devAiQuotaBypassEnabled(env = {}, hostname = "") {
  if (env?.NODE_ENV !== "development") return false
  if (String(env.DEV_AI_QUOTA_BYPASS ?? "").trim() !== "true") return false
  if (String(env.TRUST_PROXY ?? "").trim() === "true") return false
  if (HOSTED_ENV_KEYS.some((key) => String(env[key] ?? "").trim())) return false
  const host = normalizeHostname(hostname)
  return host === "localhost" || host === "127.0.0.1" || host === "::1"
}

function normalizeHostname(value) {
  let host = String(value || "").trim().toLowerCase()
  if (!host) return ""
  if (host.startsWith("[")) {
    const end = host.indexOf("]")
    return end > 1 ? host.slice(1, end) : ""
  }
  if (host.includes(":") && !host.includes("::")) return host.slice(0, host.indexOf(":"))
  return host
}
