/** Ordered chat providers. Override with AI_PROVIDER_ORDER=gemini,openai,grok. */
export const DEFAULT_PROVIDER_ORDER = Object.freeze(["gemini", "openai", "grok"])
export const PROVIDER_COOLDOWN_MS = 60_000

const FALLBACK_STATUSES = new Set([401, 402, 403, 408, 429, 500, 502, 503, 504])
const cooldowns = new Map()

export function parseProviderOrder(raw) {
  const allowed = new Set(DEFAULT_PROVIDER_ORDER)
  const parsed = String(raw || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => allowed.has(item))
  const unique = []
  for (const name of parsed) {
    if (!unique.includes(name)) unique.push(name)
  }
  return unique.length ? unique : [...DEFAULT_PROVIDER_ORDER]
}

export function isProviderFallbackError(err) {
  if (!err) return false
  if (err.name === "AbortError") return true
  return FALLBACK_STATUSES.has(Number(err.clientStatus))
}

export function isQuotaFailure(err) {
  const status = Number(err?.clientStatus)
  if (status === 402 || status === 429) return true
  return /quota|rate limit|usage limit|billing|credits/i.test(String(err?.message || ""))
}

export function redactSecrets(value) {
  return String(value || "")
    .replace(/api_key=[^&\s]+/gi, "api_key=redacted")
    .replace(/([?&]key=)[^&\s]+/gi, "$1redacted")
    .replace(/\bBearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [redacted]")
    .replace(/\bsk-[A-Za-z0-9_\-]{8,}/g, "sk-[redacted]")
    .replace(/\bxai-[A-Za-z0-9_\-]{8,}/g, "xai-[redacted]")
    .replace(/\bAIza[0-9A-Za-z\-_]{8,}/g, "AIza[redacted]")
    .replace(/\bkey[=:]\s*[A-Za-z0-9_\-]{12,}/gi, "key=redacted")
}

export function markProviderCooldown(name, now = Date.now(), ms = PROVIDER_COOLDOWN_MS) {
  cooldowns.set(name, now + ms)
}

export function providerCoolingDown(name, now = Date.now()) {
  const until = cooldowns.get(name) || 0
  if (until <= now) {
    cooldowns.delete(name)
    return false
  }
  return true
}

export function clearProviderCooldowns() {
  cooldowns.clear()
}

/**
 * Try each configured caller once. Quota and availability failures move on.
 * A non-fallback error, such as a 400, stops the chain.
 */
export async function runProviderChain({ order, callers, now = Date.now() } = {}) {
  const failures = []
  let status = 503
  let configured = false
  for (const name of order || []) {
    const call = callers?.[name]
    if (typeof call !== "function") continue
    configured = true
    if (providerCoolingDown(name, now)) {
      failures.push(`${name} is cooling down after a recent quota or rate-limit response.`)
      status = 429
      continue
    }
    try {
      const result = await call()
      if (result) return { ok: true, result, failures, configured: true }
      failures.push(`${name} returned no result.`)
    } catch (err) {
      const message = redactSecrets(err?.message || `${name} failed`)
      failures.push(message)
      if (Number(err?.clientStatus) >= 400) status = Number(err.clientStatus)
      if (!isProviderFallbackError(err)) {
        const error = new Error(message)
        error.clientStatus = Number(err?.clientStatus) || 400
        error.code = "AI_PROVIDER_ERROR"
        throw error
      }
      if (isQuotaFailure(err)) markProviderCooldown(name, now)
    }
  }
  return { ok: false, failures, status, configured }
}
