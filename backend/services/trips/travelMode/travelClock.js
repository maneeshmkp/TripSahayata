/**
 * Pure time helpers for Travel Mode.
 * Trip dates are calendar dates. Activity times are wall-clock times at the destination.
 * Every comparison runs on absolute milliseconds plus a known UTC offset, never server-local time.
 */

const DAY_MS = 86_400_000
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export function isValidTimeZone(timeZone) {
  const tz = String(timeZone || "").trim()
  if (!tz || tz.length > 64 || !/^[A-Za-z_+\-/0-9]+$/.test(tz)) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** UTC offset in minutes for an IANA zone at an instant, or null. */
export function offsetMinutesForTimeZone(timeZone, atMs) {
  if (!isValidTimeZone(timeZone)) return null
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(atMs))
  const get = (type) => Number(parts.find((p) => p.type === type)?.value)
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"))
  return Math.round((asUtc - Math.floor(atMs / 1000) * 1000) / 60000)
}

/**
 * Priority: destination offset (live, or the last one seen for these coordinates), then the validated
 * zone supplied by the client (the device zone), then UTC marked assumed. Trips store no IANA zone, so a
 * cached offset can be one hour off across a DST change until the next live reading.
 * @param {{ destinationOffsetSeconds?: number|null, destinationCached?: boolean, deviceTimeZone?: string|null, nowMs: number }} input
 */
export function resolveTravelTimezone({ destinationOffsetSeconds, destinationCached = false, deviceTimeZone, nowMs }) {
  const destination = Number(destinationOffsetSeconds)
  if (destinationOffsetSeconds != null && Number.isFinite(destination) && Math.abs(destination) <= 14 * 3600) {
    return { offsetMinutes: Math.round(destination / 60), source: "destination", timeZone: null, cached: Boolean(destinationCached) }
  }
  const device = offsetMinutesForTimeZone(deviceTimeZone, nowMs)
  if (device != null) return { offsetMinutes: device, source: "device", timeZone: String(deviceTimeZone) }
  return { offsetMinutes: 0, source: "assumed", timeZone: "UTC" }
}

export function ymdFromMs(ms, offsetMinutes = 0) {
  if (!Number.isFinite(ms)) return null
  return new Date(ms + offsetMinutes * 60000).toISOString().slice(0, 10)
}

function ymdToUtcMs(ymd) {
  const match = YMD_RE.exec(String(ymd || ""))
  if (!match) return null
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(ms) ? null : ms
}

export function addDaysYmd(ymd, days) {
  const ms = ymdToUtcMs(ymd)
  if (ms == null) return null
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10)
}

/** Whole days from `fromYmd` to `toYmd`. */
export function diffDaysYmd(fromYmd, toYmd) {
  const a = ymdToUtcMs(fromYmd)
  const b = ymdToUtcMs(toYmd)
  if (a == null || b == null) return null
  return Math.round((b - a) / DAY_MS)
}

/** Trip start is stored as a date (UTC midnight from a date input). Its UTC calendar day is Day 1. */
export function tripStartYmd(startDate) {
  if (!startDate) return null
  const date = new Date(startDate)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString().slice(0, 10)
}

/** Absolute instant for a destination wall-clock time on a calendar date. */
export function localTimeToMs(ymd, minutes, offsetMinutes = 0) {
  const base = ymdToUtcMs(ymd)
  if (base == null || minutes == null || !Number.isFinite(minutes)) return null
  return base + minutes * 60000 - offsetMinutes * 60000
}

export function minutesOfDay(ms, offsetMinutes = 0) {
  if (!Number.isFinite(ms)) return null
  const local = new Date(ms + offsetMinutes * 60000)
  return local.getUTCHours() * 60 + local.getUTCMinutes()
}

export function formatClock(minutes) {
  if (minutes == null || !Number.isFinite(minutes)) return null
  const h24 = Math.floor(minutes / 60) % 24
  const m = Math.floor(minutes % 60)
  const suffix = h24 >= 12 ? "PM" : "AM"
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`
}

const DEFAULT_ACTIVITY_MINUTES = 60

/**
 * "2-3 hours" → 150, "90 min" → 90, "half day" → 240.
 * Unknown text falls back to one hour and is flagged as estimated.
 */
export function parseDurationMinutes(text) {
  const s = String(text || "").trim().toLowerCase()
  if (!s) return { minutes: DEFAULT_ACTIVITY_MINUTES, estimated: true }
  if (/full[\s-]?day|whole day/.test(s)) return { minutes: 480, estimated: false }
  if (/half[\s-]?day/.test(s)) return { minutes: 240, estimated: false }

  const range = s.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/)
  const single = s.match(/(\d+(?:\.\d+)?)/)
  if (!single) return { minutes: DEFAULT_ACTIVITY_MINUTES, estimated: true }
  const value = range ? (Number(range[1]) + Number(range[2])) / 2 : Number(single[1])
  const isMinutes = /\bmin/.test(s) && !/\bh(ou)?r/.test(s)
  const minutes = Math.round(isMinutes ? value : value * 60)
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) {
    return { minutes: DEFAULT_ACTIVITY_MINUTES, estimated: true }
  }
  return { minutes, estimated: false }
}

/**
 * Deterministic trip phase.
 * travel_day wins whenever a transport segment touches today, including the day before Day 1
 * and an overnight return that lands after the last day.
 * @param {{ startYmd: string|null, totalDays: number, todayYmd: string, travelToday?: boolean }} input
 */
export function deriveTripPhase({ startYmd, totalDays, todayYmd, travelToday = false }) {
  const days = Math.max(1, Number(totalDays) || 1)
  if (!startYmd || !todayYmd) {
    return { status: "unscheduled", currentDay: null, totalDays: days, daysUntilStart: null, daysSinceEnd: null }
  }
  const dayIndex = diffDaysYmd(startYmd, todayYmd) + 1
  const inWindow = dayIndex >= 1 && dayIndex <= days
  let status
  if (travelToday) status = "travel_day"
  else if (dayIndex < 1) status = "upcoming"
  else if (dayIndex > days) status = "completed"
  else status = "active"

  return {
    status,
    currentDay: inWindow ? dayIndex : null,
    totalDays: days,
    daysUntilStart: dayIndex < 1 ? 1 - dayIndex : 0,
    daysSinceEnd: dayIndex > days ? dayIndex - days : 0,
  }
}

/** True when any [startMs, endMs] segment covers the local calendar day `todayYmd`. */
export function segmentsTouchDay(segments, todayYmd, offsetMinutes = 0) {
  return (segments || []).some((segment) => {
    const startYmd = ymdFromMs(segment.startMs, offsetMinutes)
    const endYmd = ymdFromMs(Number.isFinite(segment.endMs) ? segment.endMs : segment.startMs, offsetMinutes)
    if (!startYmd || !endYmd) return false
    return startYmd <= todayYmd && todayYmd <= endYmd
  })
}
