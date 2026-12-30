/**
 * Aggregate product analytics without sensitive payloads.
 * Uses the existing domain-event bus via /api when authenticated; otherwise no-ops.
 * Never send ticket text, passport numbers, PNRs, or filenames.
 */

const ALLOWED = new Set([
  "destination_discovered",
  "itinerary_planning_started",
  "itinerary_saved",
  "external_provider_link_clicked",
  "document_import_started",
  "document_extraction_succeeded",
  "document_extraction_failed",
  "document_saved",
  "document_duplicate_detected",
])

const SENSITIVE_KEYS = /passport|pnr|bookingReference|documentNumber|ocrText|filename|fileName|fullText|token|password/i

function scrub(meta = {}) {
  const out = {}
  for (const [key, value] of Object.entries(meta || {})) {
    if (SENSITIVE_KEYS.test(key)) continue
    if (typeof value === "string" && value.length > 120) continue
    if (value == null) continue
    out[key] = value
  }
  return out
}

/**
 * @param {string} eventName
 * @param {Record<string, unknown>} [meta]
 */
export function trackProductEvent(eventName, meta = {}) {
  const name = String(eventName || "").trim()
  if (!ALLOWED.has(name)) return

  const payload = scrub(meta)
  // Explicit: provider clicks are never bookings.
  if (name === "external_provider_link_clicked") {
    payload.countsAsBooking = false
  }

  try {
    if (typeof window !== "undefined" && window.__TP_PRODUCT_ANALYTICS__ === false) return
    // Soft channel — no third-party SDK. Downstream can attach listeners.
    window.dispatchEvent?.(new CustomEvent("tp:product-analytics", { detail: { event: name, ...payload } }))
  } catch {
    /* ignore */
  }
}

export function trackExternalProviderClick({ provider, kind, destination } = {}) {
  trackProductEvent("external_provider_link_clicked", {
    provider: provider || "unknown",
    kind: kind || "search",
    destination: destination ? String(destination).slice(0, 80) : undefined,
    countsAsBooking: false,
  })
}

export default { trackProductEvent, trackExternalProviderClick }
