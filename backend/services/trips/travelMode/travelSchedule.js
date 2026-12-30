import { timeToMinutes } from "../journeyTimeline.js"
import { haversineKm } from "../../../utils/itineraryOptimizer.js"
import {
  addDaysYmd,
  diffDaysYmd,
  formatClock,
  localTimeToMs,
  minutesOfDay,
  parseDurationMinutes,
  ymdFromMs,
} from "./travelClock.js"

const DAY_MS = 86_400_000
const TRANSPORT_TYPES = new Set(["flight", "train", "bus", "cruise"])
const TRANSFER_TRANSPORT_MODES = new Set(["flight", "train", "bus"])
/** Urban door-to-door average used only for labelled estimates. Never presented as live traffic. */
const ESTIMATE_KMH = 25
const ESTIMATE_OVERHEAD_MIN = 5
const LEAVE_BUFFER_MIN = 10

function finiteCoord(value) {
  const n = Number(value)
  return value != null && value !== "" && Number.isFinite(n) ? n : null
}

function toMs(value) {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

/** Date-only booking values are stored as UTC midnight and carry no clock time. */
function isDateOnly(ms) {
  return ms != null && ms % DAY_MS === 0
}

function activityDurations(days) {
  const map = new Map()
  for (const day of days || []) {
    for (const activity of day.activities || []) {
      if (activity?._id) map.set(`activity_${activity._id}`, parseDurationMinutes(activity.duration))
    }
  }
  return map
}

export function mapsDirectionsUrl(location, destinationLabel = "") {
  const lat = finiteCoord(location?.latitude)
  const lng = finiteCoord(location?.longitude)
  const url = new URL("https://www.google.com/maps/dir/")
  url.searchParams.set("api", "1")
  if (lat != null && lng != null) {
    url.searchParams.set("destination", `${lat},${lng}`)
  } else {
    const query = [location?.name, destinationLabel].filter(Boolean).join(", ")
    if (!query) return null
    url.searchParams.set("destination", query)
  }
  return url.toString()
}

/**
 * Flatten the journey timeline into entries with absolute times at the destination offset.
 * @param {{ timeline: Array<object>, days: Array<object>, startYmd: string|null, offsetMinutes: number, destination?: string }} input
 */
export function buildTravelEntries({ timeline, days, startYmd, offsetMinutes, destination = "" }) {
  const durations = activityDurations(days)
  const entries = []

  for (const bucket of timeline || []) {
    for (const item of bucket.items || []) {
      let dayNumber = bucket.dayNumber ?? null
      let startMs = null
      let endMs = null
      let timeKnown = false
      let duration = { minutes: 60, estimated: true }

      if (item.source === "booking") {
        const rawStart = toMs(item.startAt)
        const rawEnd = toMs(item.endAt)
        if (rawStart != null && startYmd) {
          const ymd = isDateOnly(rawStart) ? new Date(rawStart).toISOString().slice(0, 10) : ymdFromMs(rawStart, offsetMinutes)
          const diff = diffDaysYmd(startYmd, ymd)
          dayNumber = diff == null ? dayNumber : diff + 1
        }
        if (rawStart != null && !isDateOnly(rawStart)) {
          startMs = rawStart
          timeKnown = true
          if (rawEnd != null && rawEnd > rawStart && !isDateOnly(rawEnd)) {
            endMs = rawEnd
            duration = { minutes: Math.round((rawEnd - rawStart) / 60000), estimated: false }
          }
        }
      } else {
        const minutes = timeToMinutes(item.startTime)
        if (dayNumber && startYmd && minutes != null) {
          startMs = localTimeToMs(addDaysYmd(startYmd, dayNumber - 1), minutes, offsetMinutes)
          timeKnown = startMs != null
        }
        if (durations.has(item.id)) duration = durations.get(item.id)
      }

      if (timeKnown && endMs == null) endMs = startMs + duration.minutes * 60000
      const isStay = item.type === "hotel"
      const date = dayNumber && startYmd ? addDaysYmd(startYmd, dayNumber - 1) : null

      entries.push({
        id: item.id,
        type: item.type,
        source: item.source,
        title: item.title || "Plan item",
        dayNumber,
        date,
        startMs,
        endMs,
        timeKnown,
        timeLabel: timeKnown ? formatClock(minutesOfDay(startMs, offsetMinutes)) : item.startTime || null,
        durationMinutes: duration.minutes,
        durationEstimated: duration.estimated,
        location: {
          name: item.location?.name || "",
          latitude: finiteCoord(item.location?.latitude),
          longitude: finiteCoord(item.location?.longitude),
        },
        category: item.category || null,
        status: item.status || "planned",
        bookingId: item.bookingId || null,
        recordKind: item.recordKind || null,
        isStay,
        isTransport: TRANSPORT_TYPES.has(item.type) || (item.type === "transfer" && TRANSFER_TRANSPORT_MODES.has(item.mode)),
        plannedCost: item.plannedCost ?? null,
        actualBookingCost: item.actualBookingCost ?? null,
        currency: item.currency || null,
        directionsUrl: isStay || item.type === "flight" ? null : mapsDirectionsUrl(item.location, destination),
      })
    }
  }

  return entries.sort((a, b) => {
    const am = a.startMs ?? Number.MAX_SAFE_INTEGER
    const bm = b.startMs ?? Number.MAX_SAFE_INTEGER
    if (am !== bm) return am - bm
    return (a.dayNumber || 0) - (b.dayNumber || 0)
  })
}

function isActionable(entry) {
  return !entry.isStay && entry.status !== "skipped" && entry.status !== "cancelled"
}

/** Transport segments for travel-day detection. Cancelled bookings never count. */
export function transportSegments(entries) {
  return entries
    .filter((e) => e.isTransport && e.timeKnown && e.status !== "cancelled" && e.status !== "skipped")
    .map((e) => ({ startMs: e.startMs, endMs: e.endMs }))
}

function estimateLeg(from, to) {
  const lat1 = finiteCoord(from?.latitude)
  const lng1 = finiteCoord(from?.longitude)
  const lat2 = finiteCoord(to?.latitude)
  const lng2 = finiteCoord(to?.longitude)
  if ([lat1, lng1, lat2, lng2].some((v) => v == null)) return null
  const distanceKm = Math.round(haversineKm(lat1, lng1, lat2, lng2) * 10) / 10
  const minutes = Math.round((distanceKm / ESTIMATE_KMH) * 60) + ESTIMATE_OVERHEAD_MIN
  return { distanceKm, minutes }
}

/**
 * NOW / NEXT selection on absolute time. Overnight items and midnight crossings resolve naturally.
 * @param {Array<object>} entries
 * @param {{ nowMs: number, todayYmd: string, offsetMinutes: number }} clock
 */
export function selectNowNext(entries, { nowMs, todayYmd, offsetMinutes }) {
  const timed = entries.filter((e) => isActionable(e) && e.timeKnown)
  const current =
    timed
      .filter((e) => e.startMs <= nowMs && nowMs < e.endMs)
      .sort((a, b) => b.startMs - a.startMs)[0] || null
  const future = timed.filter((e) => e.startMs > nowMs).sort((a, b) => a.startMs - b.startMs)
  const next = future[0] || null
  const untimedToday = entries.filter((e) => isActionable(e) && !e.timeKnown && e.date === todayYmd)

  let travel = null
  if (next) {
    const previous =
      current ||
      timed.filter((e) => e.endMs <= nowMs && e.date === todayYmd).sort((a, b) => b.endMs - a.endMs)[0] ||
      null
    const sameDay = next.date === todayYmd
    const leg = previous && sameDay ? estimateLeg(previous.location, next.location) : null
    const minutesUntil = Math.round((next.startMs - nowMs) / 60000)
    const leaveByMs = leg ? next.startMs - (leg.minutes + LEAVE_BUFFER_MIN) * 60000 : null
    travel = {
      fromTitle: previous?.title || null,
      distanceKm: leg?.distanceKm ?? null,
      estimatedMinutes: leg?.minutes ?? null,
      leaveBy: leaveByMs ? new Date(leaveByMs).toISOString() : null,
      leaveByLabel: leaveByMs ? formatClock(minutesOfDay(leaveByMs, offsetMinutes)) : null,
      minutesUntilStart: minutesUntil,
      dataSource: leg ? "estimated" : "unavailable",
      note: leg
        ? "Straight-line estimate. Check Maps for live traffic."
        : "Travel time unavailable. Open Maps for directions.",
    }
  }

  return {
    current,
    next,
    upcoming: future.slice(1, 6),
    untimedToday,
    travel,
  }
}

export function publicEntry(entry) {
  if (!entry) return null
  const { startMs, endMs, ...rest } = entry
  return {
    ...rest,
    startAt: Number.isFinite(startMs) ? new Date(startMs).toISOString() : null,
    endAt: Number.isFinite(endMs) ? new Date(endMs).toISOString() : null,
  }
}
