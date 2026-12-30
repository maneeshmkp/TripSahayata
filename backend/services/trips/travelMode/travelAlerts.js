/**
 * Deterministic Travel Mode alerts. Same inputs always produce the same alerts and dedupe keys.
 * No AI involvement, no external calls.
 */

export const ALERT_SEVERITY_RANK = Object.freeze({
  critical: 0,
  action_required: 1,
  warning: 2,
  info: 3,
})

export const MAX_VISIBLE_ALERTS = 6

const OUTDOOR_CATEGORIES = new Set(["sightseeing", "adventure"])
const SEVERE_WEATHER = /thunder|storm|snow|tornado|squall|extreme/i
const RAINY_WEATHER = /rain|drizzle|shower/i
const PENDING_BOOKING_WINDOW_MS = 72 * 3600_000
const DOCUMENT_WINDOW_DAYS = 14

function alert({ type, severity, title, message, relatedEntity = null, dedupeKey, action = null, nowMs, expiresAt = null }) {
  return {
    id: `alert_${dedupeKey.replace(/[^a-zA-Z0-9_:-]/g, "_")}`,
    type,
    severity,
    title,
    message,
    relatedEntity,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt,
    dedupeKey,
    action,
  }
}

function endOfLocalDayIso(todayYmd, offsetMinutes) {
  const ms = Date.parse(`${todayYmd}T23:59:59Z`) - offsetMinutes * 60000
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

/** Keep one alert per dedupe key, highest severity first. */
export function dedupeAndRankAlerts(alerts, limit = MAX_VISIBLE_ALERTS) {
  const byKey = new Map()
  for (const item of alerts) {
    const existing = byKey.get(item.dedupeKey)
    if (!existing || ALERT_SEVERITY_RANK[item.severity] < ALERT_SEVERITY_RANK[existing.severity]) {
      byKey.set(item.dedupeKey, item)
    }
  }
  const ranked = [...byKey.values()].sort((a, b) => {
    const rank = ALERT_SEVERITY_RANK[a.severity] - ALERT_SEVERITY_RANK[b.severity]
    if (rank !== 0) return rank
    return a.dedupeKey.localeCompare(b.dedupeKey)
  })
  return { items: ranked.slice(0, limit), hiddenCount: Math.max(0, ranked.length - limit), total: ranked.length }
}

export function weatherAlert({ tripId, weather, entries, todayYmd, nowMs, offsetMinutes }) {
  if (!weather?.available) return null
  const condition = `${weather.condition || ""} ${weather.description || ""}`
  const severe = SEVERE_WEATHER.test(condition)
  const rainy = RAINY_WEATHER.test(condition) || Number(weather.rainProbability) >= 60
  if (!severe && !rainy) return null

  const outdoorLeft = entries.filter(
    (e) =>
      e.date === todayYmd &&
      OUTDOOR_CATEGORIES.has(e.category) &&
      e.status !== "skipped" &&
      (!e.timeKnown || e.endMs > nowMs),
  )
  if (!outdoorLeft.length) return null

  const names = outdoorLeft.slice(0, 2).map((e) => e.title).join(" and ")
  return alert({
    type: "weather",
    severity: severe ? "critical" : "warning",
    title: severe ? "Severe weather today" : "Rain may affect outdoor plans",
    message: `${weather.condition || "Wet weather"} at the destination. ${outdoorLeft.length} outdoor plan${outdoorLeft.length > 1 ? "s" : ""} left today, including ${names}.`,
    relatedEntity: { kind: "activity", id: outdoorLeft[0].id },
    dedupeKey: `weather:${tripId}:${todayYmd}`,
    action: {
      type: "find_alternatives",
      label: "Find indoor alternatives",
      prompt: `It's ${String(weather.condition || "raining").toLowerCase()} today. Suggest indoor alternatives for my outdoor plans${outdoorLeft[0].dayNumber ? ` on day ${outdoorLeft[0].dayNumber}` : " today"}.`,
    },
    nowMs,
    expiresAt: endOfLocalDayIso(todayYmd, offsetMinutes),
  })
}

export function bookingAlerts({ bookings, nowMs }) {
  const out = []
  for (const booking of bookings || []) {
    if (booking.status !== "pending") continue
    const startMs = booking.startAt ? Date.parse(booking.startAt) : null
    if (startMs != null && startMs < nowMs) continue
    const soon = startMs != null && startMs - nowMs <= PENDING_BOOKING_WINDOW_MS
    out.push(
      alert({
        type: "booking",
        severity: soon ? "action_required" : "warning",
        title: "Booking not confirmed",
        message: `${booking.title} is still pending. Confirm it with the provider before you rely on it.`,
        relatedEntity: { kind: "booking", id: booking.id },
        dedupeKey: `booking:pending:${booking.id}`,
        action: { type: "open_tab", label: "Review booking", target: "bookings" },
        nowMs,
        expiresAt: booking.startAt || null,
      }),
    )
  }
  return out
}

export function documentAlerts({ tripId, documents, phase, nowMs, tripEndYmd }) {
  if (!documents) return []
  const out = []
  const relevant =
    phase.status === "active" ||
    phase.status === "travel_day" ||
    (phase.status === "upcoming" && phase.daysUntilStart <= DOCUMENT_WINDOW_DAYS)

  if (relevant && documents.missing?.length) {
    const labels = documents.missing.map((m) => m.label).join(", ")
    out.push(
      alert({
        type: "document",
        severity: "action_required",
        title: `${documents.missing.length} required document${documents.missing.length > 1 ? "s" : ""} missing`,
        message: `Add ${labels} to your vault for this trip.`,
        relatedEntity: { kind: "trip", id: tripId },
        dedupeKey: `documents:missing:${tripId}`,
        action: { type: "open_tab", label: "Open documents", target: "documents" },
        nowMs,
      }),
    )
  }

  for (const doc of documents.documents || []) {
    if (!doc.expiryDate) continue
    const expiryYmd = String(new Date(doc.expiryDate).toISOString()).slice(0, 10)
    const expired = doc.expiryStatus === "expired"
    const expiresDuringTrip = tripEndYmd && expiryYmd <= tripEndYmd
    if (!expired && !expiresDuringTrip) continue
    out.push(
      alert({
        type: "document",
        severity: expired ? "critical" : "warning",
        title: expired ? `${doc.label} has expired` : `${doc.label} expires before the trip ends`,
        message: expired
          ? `Your ${doc.label} expired on ${expiryYmd}. Renew or replace it.`
          : `Your ${doc.label} expires on ${expiryYmd}.`,
        relatedEntity: { kind: "document", id: doc.id },
        dedupeKey: `documents:expiry:${doc.id}`,
        action: { type: "open_tab", label: "Open documents", target: "documents" },
        nowMs,
      }),
    )
  }
  return out
}

/** Overlaps are flagged only when the earlier item's end time is known, so estimates never cause conflicts. */
export function scheduleConflictAlerts({ entries, dayNumbers, nowMs }) {
  const out = []
  const scoped = entries.filter(
    (e) => e.timeKnown && !e.isStay && e.status !== "skipped" && e.status !== "cancelled" && dayNumbers.includes(e.dayNumber),
  )
  for (let i = 0; i < scoped.length; i += 1) {
    for (let j = i + 1; j < scoped.length; j += 1) {
      const a = scoped[i]
      const b = scoped[j]
      if (b.startMs >= a.endMs) break
      const sameStart = a.startMs === b.startMs
      if (!sameStart && a.durationEstimated) continue
      if (a.endMs <= nowMs) continue
      out.push(
        alert({
          type: "schedule_conflict",
          severity: "warning",
          title: "Schedule overlap",
          message: `${a.title} (${a.timeLabel}) overlaps ${b.title} (${b.timeLabel}).`,
          relatedEntity: { kind: "activity", id: b.id },
          dedupeKey: `conflict:${a.id}:${b.id}`,
          action: { type: "open_tab", label: "Adjust schedule", target: "schedule" },
          nowMs,
          expiresAt: new Date(b.endMs).toISOString(),
        }),
      )
    }
  }
  return out
}

export function travelTimeAlert({ next, travel, nowMs }) {
  if (!next || !travel?.leaveBy || travel.dataSource !== "estimated") return null
  const leaveByMs = Date.parse(travel.leaveBy)
  if (!(leaveByMs < nowMs && next.startMs > nowMs)) return null
  return alert({
    type: "travel_time",
    severity: "warning",
    title: "Leave now to stay on time",
    message: `${next.title} starts at ${next.timeLabel}. The estimated trip is about ${travel.estimatedMinutes} min. This is not live traffic.`,
    relatedEntity: { kind: "activity", id: next.id },
    dedupeKey: `traveltime:${next.id}`,
    action: { type: "navigate", label: "Open directions", url: next.directionsUrl },
    nowMs,
    expiresAt: new Date(next.startMs).toISOString(),
  })
}

export function budgetAlerts({ tripId, budget, phase, nowMs, todayYmd }) {
  if (!budget || !(budget.budget > 0)) return []
  const out = []
  if (budget.overBudget) {
    const severe = budget.percentUsed != null && budget.percentUsed >= 120
    out.push(
      alert({
        type: "budget",
        severity: severe ? "critical" : "warning",
        title: "Over budget",
        message: `Spent ${budget.percentUsed}% of the trip budget.`,
        relatedEntity: { kind: "trip", id: tripId },
        dedupeKey: `budget:over:${tripId}`,
        action: { type: "open_tab", label: "Open finance", target: "finance" },
        nowMs,
      }),
    )
  } else if (budget.pacing?.status === "ahead" && (phase.status === "active" || phase.status === "travel_day")) {
    out.push(
      alert({
        type: "budget",
        severity: "info",
        title: "Spending ahead of plan",
        message: `You have used ${budget.percentUsed}% of the budget by day ${phase.currentDay} of ${phase.totalDays}.`,
        relatedEntity: { kind: "trip", id: tripId },
        dedupeKey: `budget:pace:${tripId}:${todayYmd}`,
        action: { type: "open_tab", label: "Open finance", target: "finance" },
        nowMs,
      }),
    )
  }
  return out
}

export function missingInfoAlerts({ tripId, phase, untimedToday, timezone, nowMs, todayYmd }) {
  const out = []
  if (phase.status === "unscheduled") {
    out.push(
      alert({
        type: "missing_info",
        severity: "action_required",
        title: "Add trip dates",
        message: "Travel Mode needs a start date to know which day you are on.",
        relatedEntity: { kind: "trip", id: tripId },
        dedupeKey: `missing:dates:${tripId}`,
        action: { type: "open_tab", label: "Edit trip", target: "overview" },
        nowMs,
      }),
    )
    return out
  }
  if (untimedToday?.length && (phase.status === "active" || phase.status === "travel_day")) {
    out.push(
      alert({
        type: "missing_info",
        severity: "info",
        title: `${untimedToday.length} plan${untimedToday.length > 1 ? "s" : ""} today without a time`,
        message: "Add times so Travel Mode can tell you what is next.",
        relatedEntity: { kind: "trip", id: tripId },
        dedupeKey: `missing:times:${tripId}:${todayYmd}`,
        action: { type: "open_tab", label: "Open schedule", target: "schedule" },
        nowMs,
      }),
    )
  }
  if (timezone?.source === "assumed" && (phase.status === "active" || phase.status === "travel_day")) {
    out.push(
      alert({
        type: "missing_info",
        severity: "info",
        title: "Destination time zone unknown",
        message: "Times are shown in UTC until the destination time zone is available.",
        relatedEntity: { kind: "trip", id: tripId },
        dedupeKey: `missing:timezone:${tripId}`,
        nowMs,
      }),
    )
  }
  return out
}

/** Header severity: healthy / info / warning / critical. action_required reads as warning. */
export function headerSeverity(alerts) {
  const top = alerts[0]?.severity
  if (!top) return "healthy"
  if (top === "critical") return "critical"
  if (top === "action_required" || top === "warning") return "warning"
  return "info"
}

/**
 * Pre-trip checklist. Each item is something the traveller can act on.
 * @returns {{ items: Array<object>, count: number, summary: string }}
 */
export function buildReadiness({ phase, documents, bookings, entries, startYmd, totalDays, coveredNights = new Set(), staysKnown = true }) {
  const items = []
  for (const missing of documents?.missing || []) {
    items.push({
      id: `doc:${missing.documentType}`,
      kind: "document",
      label: `Add ${missing.label}`,
      severity: "action_required",
      action: { type: "open_tab", target: "documents" },
    })
  }
  for (const booking of bookings || []) {
    if (booking.status !== "pending") continue
    items.push({
      id: `booking:${booking.id}`,
      kind: "booking",
      label: `Confirm ${booking.title}`,
      severity: "action_required",
      action: { type: "open_tab", target: "bookings" },
    })
  }

  if (staysKnown && startYmd && totalDays > 1) {
    const nights = []
    for (let day = 1; day < totalDays; day += 1) {
      if (!coveredNights.has(day)) nights.push(day)
    }
    if (nights.length) {
      items.push({
        id: "stays",
        kind: "stay",
        label: `Plan where you stay on ${nights.length} night${nights.length > 1 ? "s" : ""}`,
        severity: "warning",
        action: { type: "open_tab", target: "bookings" },
      })
    }
  }

  const untimed = entries.filter((e) => !e.isStay && !e.timeKnown && e.status !== "skipped" && e.source === "itinerary").length
  if (untimed) {
    items.push({
      id: "times",
      kind: "schedule",
      label: `Add times to ${untimed} plan${untimed > 1 ? "s" : ""}`,
      severity: "info",
      action: { type: "open_tab", target: "schedule" },
    })
  }

  const count = items.filter((i) => i.severity !== "info").length
  const relevant = phase.status === "upcoming" || phase.status === "unscheduled"
  return {
    items,
    count,
    summary: count
      ? `${count} thing${count > 1 ? "s" : ""} to fix before departure`
      : relevant
        ? "Ready for departure"
        : "Nothing blocking",
  }
}
