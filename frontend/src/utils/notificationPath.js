/**
 * In-app location for a notification. Stored actionUrl wins.
 * Trip-linked types fall back to the workspace tab that owns that event.
 */
const TRIP_HASH = {
  STORY_READY: "story",
  DOCUMENT_UPLOADED: "documents",
  DOCUMENT_EXPIRING: "documents",
  PACKING_REMINDER: "packing",
  BUDGET_WARNING: "budget",
  BUDGET_OPTIMIZATION: "budget",
  BUDGET_SAVINGS_AVAILABLE: "budget",
  WEATHER_ALERT: "travel",
  TRAVEL_RISK_ALERT: "risks",
  SCHEDULE_CONFLICT: "schedule",
  CALENDAR_SYNCED: "calendar",
  ACTIVITY_REMINDER: "schedule",
  FLIGHT_DEPARTURE: "flights",
  FLIGHT_CHECKIN: "flights",
  FLIGHT_GATE_CLOSE: "flights",
  FLIGHT_BOARDING: "flights",
  FLIGHT_DELAY: "flights",
  FLIGHT_GATE_CHANGE: "flights",
  FLIGHT_CANCELLED: "flights",
  FLIGHT_BAGGAGE: "flights",
  FLIGHT_STATUS_UPDATE: "flights",
  HOTEL_CHECKIN: "bookings",
  HOTEL_CHECKOUT: "bookings",
}

function pathFromActionUrl(actionUrl) {
  const raw = String(actionUrl || "").trim()
  if (!raw) return ""
  try {
    if (raw.startsWith("http://") || raw.startsWith("https://")) {
      const url = new URL(raw)
      return `${url.pathname}${url.search}${url.hash}` || ""
    }
  } catch {
    return ""
  }
  return raw.startsWith("/") ? raw : `/${raw}`
}

function tripIdOf(notification) {
  return notification?.trip || notification?.tripId || notification?.metadata?.tripId || ""
}

export function notificationPath(notification) {
  const stored = pathFromActionUrl(notification?.actionUrl)
  if (stored && stored !== "/notifications") return stored

  const type = notification?.type
  const trip = tripIdOf(notification)
  if (type === "AI_REMINDER" && !trip) return "/ai-itinerary"
  if (type === "PREMIUM_REMINDER") return "/premium"
  if (type === "TRAVEL_MILESTONE" && !trip) return "/analytics"
  if (String(type || "").startsWith("BOOKING_") && !trip) return "/bookings"
  if (!trip) return ""

  const hash = TRIP_HASH[type]
  return hash ? `/itineraries/${trip}#${hash}` : `/itineraries/${trip}`
}
