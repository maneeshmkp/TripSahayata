/**
 * Pure helpers for the Travel Mode surface. No network, no storage, no React.
 */

export const SEVERITY_TONE = {
  healthy: "emerald",
  info: "sky",
  warning: "amber",
  critical: "rose",
}

export const ALERT_TONE = {
  critical: "rose",
  action_required: "amber",
  warning: "amber",
  info: "sky",
}

export const ALERT_LABEL = {
  critical: "Critical",
  action_required: "Action needed",
  warning: "Warning",
  info: "Info",
}

const HEADLINE = {
  healthy: "On track",
  info: "On track",
  warning: "Needs attention",
  critical: "Urgent",
}

export function headlineFor(severity) {
  return HEADLINE[severity] || HEADLINE.healthy
}

/** Device IANA zone. Sent only as a fallback when the destination zone is unknown. */
export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

export function freshnessLabel(dataSource, ageMinutes = null) {
  if (dataSource === "live") return "Live"
  if (dataSource === "cached") return ageMinutes != null ? `Updated ${formatDuration(ageMinutes)} ago` : "Cached"
  if (dataSource === "estimated") return "Estimate"
  return "Unavailable"
}

export function formatDuration(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest ? `${h} h ${rest} min` : `${h} h`
}

export function startsInLabel(minutesUntil) {
  if (minutesUntil == null || !Number.isFinite(minutesUntil)) return null
  if (minutesUntil <= 0) return "Starting now"
  return `Starts in ${formatDuration(minutesUntil)}`
}

/** Minutes from `nowMs` to an ISO instant, or null. */
export function minutesUntil(iso, nowMs = Date.now()) {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  return Math.round((ms - nowMs) / 60000)
}

/** Progress through the current item, 0..1. */
export function progressThrough(entry, nowMs = Date.now()) {
  const start = Date.parse(entry?.startAt || "")
  const end = Date.parse(entry?.endAt || "")
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null
  return Math.min(1, Math.max(0, (nowMs - start) / (end - start)))
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (Number(v) * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Straight-line distance from the device to a place. Computed on the device; never sent anywhere. */
export function distanceFromDevice(coords, location) {
  const lat = Number(location?.latitude)
  const lng = Number(location?.longitude)
  if (!coords || location?.latitude == null || location?.longitude == null) return null
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return Math.round(haversineKm(coords.latitude, coords.longitude, lat, lng) * 10) / 10
}

const TRIP_EVENT = /Trip|Booking|Expense|Document|Flight|Weather|Budget|Calendar/i

/** Whether a shared-socket domain event should refresh this trip's Travel Mode. */
export function isRelevantDomainEvent(message, tripId) {
  const payload = message?.payload || {}
  const eventTrip = String(payload.tripId || "")
  const name = String(message?.eventName || "")
  if (eventTrip) return eventTrip === String(tripId)
  return TRIP_EVENT.test(name)
}

/** A collaborator's itinerary change for this trip, delivered on the trip room. */
export function isSharedTripUpdate(message, tripId) {
  const payload = message?.payload || {}
  if (!payload.shared || !tripId || String(payload.tripId || "") !== String(tripId)) return false
  return message?.eventName === "TripUpdated" || message?.eventName === "TripDeleted"
}

/**
 * Quick actions in display order. Each is either a tab switch, a Copilot prompt, or an external link.
 * @param {object|null} view Travel Mode payload
 */
export function buildQuickActions(view) {
  const next = view?.nextActivity || view?.currentActivity || null
  const weatherAlert = view?.alerts?.items?.find((a) => a.type === "weather")
  const actions = []
  if (next?.directionsUrl) {
    actions.push({ id: "navigate", label: "Navigate", kind: "link", href: next.directionsUrl })
  }
  actions.push(
    { id: "today", label: "Today's plan", kind: "tab", tab: "schedule" },
    { id: "nearby", label: "Find nearby", kind: "tab", tab: "map", hash: "nearby" },
    { id: "copilot", label: "Ask Copilot", kind: "copilot", prompt: "What should I do now?" },
    { id: "bookings", label: "Bookings", kind: "tab", tab: "bookings" },
    { id: "documents", label: "Documents", kind: "tab", tab: "documents" },
    { id: "budget", label: "Budget", kind: "tab", tab: "finance" },
  )
  actions.push({
    id: "alternatives",
    label: "Find alternatives",
    kind: "copilot",
    prompt: weatherAlert?.action?.prompt || "Suggest indoor alternatives for today's outdoor plans.",
  })
  return actions
}

/** Which body to show for a trip phase. */
export function travelModeLayout(status) {
  if (status === "completed") return "complete"
  if (status === "upcoming" || status === "unscheduled") return "pre_trip"
  return "live"
}

export function bookingStatusLabel(booking) {
  if (!booking) return ""
  if (booking.status === "pending") return "Action needed"
  if (booking.status === "confirmed") return "Confirmed"
  if (booking.status === "completed") return "Completed"
  if (booking.status === "upcoming") return "Upcoming"
  return booking.status || ""
}

export function entryTypeLabel(type) {
  const labels = {
    activity: "Activity",
    meal: "Meal",
    hotel: "Stay",
    flight: "Flight",
    train: "Train",
    bus: "Bus",
    transfer: "Transfer",
    restaurant: "Restaurant",
    cruise: "Cruise",
  }
  return labels[type] || "Plan"
}
