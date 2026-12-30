export function bookingStateLabel(item = {}) {
  if (item.source !== "booking" && !item.bookingId) return "Planned"
  if (item.status === "cancelled") return "Cancelled"
  if (item.status === "completed") return "Completed"
  if (item.status === "pending" && item.paymentStatus === "pending" && item.recordKind === "provider_continuation") {
    return "Booking initiated"
  }
  if (item.status === "pending") return "Booking initiated"
  if (item.status === "confirmed" && item.recordKind && item.recordKind !== "manual") return "Recorded confirmation"
  if (item.status === "confirmed" || item.status === "upcoming") return "Confirmed"
  return "Planned"
}

export function bookingActionLabel(item = {}) {
  if (item.providerUrl) return "Continue to provider"
  return "Create booking record"
}

export function priceReconciliation(item = {}) {
  const planned = item.plannedCost == null ? null : Number(item.plannedCost)
  const actual = item.actualBookingCost == null ? null : Number(item.actualBookingCost)
  if (!Number.isFinite(planned) && !Number.isFinite(actual)) {
    return { planned: null, booked: null, difference: null }
  }
  return {
    planned: Number.isFinite(planned) ? planned : null,
    booked: Number.isFinite(actual) ? actual : null,
    difference: Number.isFinite(planned) && Number.isFinite(actual) ? Math.round((actual - planned) * 100) / 100 : null,
  }
}

export function duplicateBookingMessage(response) {
  if (response?.duplicate) return "Booking record already exists for this plan."
  return "Booking record saved. This is not a confirmed reservation."
}

export function safeProviderUrl(url) {
  if (!url || typeof url !== "string" || !url.startsWith("https://")) return ""
  return url
}

/**
 * Open an external booking/search provider.
 * A click-through is never treated as a confirmed booking.
 */
export function openExternalProvider(url, meta = {}) {
  const href = safeProviderUrl(url)
  if (!href) return false
  try {
    import("./productAnalytics.js")
      .then(({ trackExternalProviderClick }) => {
        trackExternalProviderClick({
          provider: meta.provider || "external",
          kind: meta.kind || "search",
          destination: meta.destination,
        })
      })
      .catch(() => {})
  } catch {
    /* ignore */
  }
  if (typeof window !== "undefined") {
    window.open(href, "_blank", "noopener,noreferrer")
  }
  return true
}
