import mongoose from "mongoose"
import Booking from "../../../models/Booking.js"
import TripExpense from "../../../models/TripExpense.js"
import { canAccessTripData } from "../../../utils/itineraryAccess.js"
import { findItineraryDocument } from "../../../utils/itineraryVisibility.js"
import { lookupDestinationCoordinates } from "../../../utils/geocodingQueryBuilder.js"
import { resolvePlannedBudget, buildBudgetComparison, roundMoney } from "../../../utils/expenseCalculations.js"
import { normalizeCost } from "../../../utils/budgetCalculations.js"
import { getCurrentWeatherByCoordinates } from "../../activityWeatherService.js"
import { geocodeDestination } from "../../weatherService.js"
import { getTripDocumentReadiness } from "../../documents/documentService.js"
import { recordTravelModeRead } from "../../monitoring/metricsStore.js"
import { cacheGet, cacheSet } from "../../cacheService.js"
import { RedisKeys } from "../../redisKeys.js"
import { stableHash } from "../../../utils/cacheHelpers.js"
import { buildJourneyTimeline } from "../journeyTimeline.js"
import { coverForDisplay } from "../../destinationImageTrust.js"
import {
  addDaysYmd,
  deriveTripPhase,
  formatClock,
  minutesOfDay,
  resolveTravelTimezone,
  segmentsTouchDay,
  tripStartYmd,
  ymdFromMs,
  diffDaysYmd,
} from "./travelClock.js"
import { buildTravelEntries, publicEntry, selectNowNext, transportSegments } from "./travelSchedule.js"
import {
  budgetAlerts,
  bookingAlerts,
  buildReadiness,
  dedupeAndRankAlerts,
  documentAlerts,
  headerSeverity,
  missingInfoAlerts,
  scheduleConflictAlerts,
  travelTimeAlert,
  weatherAlert,
} from "./travelAlerts.js"

const WEATHER_TIMEOUT_MS = 4000
const MAX_BOOKINGS = 200
const MAX_EXPENSES = 2000
const LIVE_WEATHER_MAX_AGE_MIN = 20
const TZ_OFFSET_TTL_SECONDS = 24 * 3600

const BOOKING_FIELDS =
  "bookingType status provider locationName hotelAddress flightNumber originCode destinationCode departureDate arrivalDate checkIn checkOut eventDate paymentStatus recordKind plannedCost actualBookingCost price currency planLink latitude longitude providerUrl updatedAt createdAt"

const STATUS_LABEL = {
  upcoming: "Upcoming",
  travel_day: "Travel day",
  active: "On the trip",
  completed: "Trip complete",
  unscheduled: "Dates needed",
}

function statusError(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

async function optional(promise, fallback) {
  try {
    return await promise
  } catch {
    return fallback
  }
}

/** Resolve to `{ ok, value }` so one failed source degrades its own section instead of the whole view. */
async function settle(promise) {
  try {
    return { ok: true, value: await promise }
  } catch {
    return { ok: false, value: null }
  }
}

function withTimeout(promise, ms, fallback) {
  let timer
  return Promise.race([
    promise.catch(() => fallback),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

function finite(value) {
  const n = Number(value)
  return value != null && value !== "" && Number.isFinite(n) ? n : null
}

/** Public destination coordinates only. Never the traveller's device location. */
async function destinationCoordinates(itinerary) {
  const known = lookupDestinationCoordinates(itinerary.destination)
  if (known) return { latitude: known.lat ?? known.latitude, longitude: known.lng ?? known.lon ?? known.longitude }
  for (const day of itinerary.days || []) {
    for (const activity of day.activities || []) {
      const lat = finite(activity?.latitude)
      const lng = finite(activity?.longitude)
      if (lat != null && lng != null) return { latitude: lat, longitude: lng }
    }
  }
  const geo = await optional(geocodeDestination(itinerary.destination), null)
  if (geo?.place) return { latitude: geo.place.lat, longitude: geo.place.lon }
  return null
}

function tzOffsetKey(coords) {
  return RedisKeys.weatherTzOffset(
    stableHash({ lat: Number(coords.latitude).toFixed(2), lng: Number(coords.longitude).toFixed(2) }),
  )
}

/**
 * Weather plus the destination UTC offset. The offset of the last live reading is kept for a day so the
 * trip clock stays on destination time when the weather provider is down or slow.
 */
export async function loadDestinationContext(itinerary, { timeoutMs = WEATHER_TIMEOUT_MS, fetchWeather = getCurrentWeatherByCoordinates } = {}) {
  const coords = await optional(destinationCoordinates(itinerary), null)
  if (!coords || finite(coords.latitude) == null || finite(coords.longitude) == null) {
    return { weather: { payload: null, reason: "no_coordinates" }, offsetSeconds: null, offsetCached: false }
  }
  const weather = await withTimeout(
    Promise.resolve(fetchWeather(coords.latitude, coords.longitude)).then((payload) => ({
      payload,
      reason: payload ? null : "provider_unavailable",
    })),
    timeoutMs,
    { payload: null, reason: "timeout" },
  )
  const key = tzOffsetKey(coords)
  const live = finite(weather.payload?.timezoneOffset)
  if (live != null) {
    await optional(cacheSet(key, live, TZ_OFFSET_TTL_SECONDS), false)
    return { weather, offsetSeconds: live, offsetCached: false }
  }
  const cached = finite(await optional(cacheGet(key), null))
  return { weather, offsetSeconds: cached, offsetCached: cached != null }
}

export function summarizeWeather(result, nowMs) {
  const snapshot = result?.payload?.snapshot
  if (!snapshot?.available) {
    return {
      available: false,
      dataSource: "unavailable",
      message: "Weather temporarily unavailable",
      reason: result?.reason || "provider_unavailable",
    }
  }
  const observedMs = snapshot.observedAt ? Date.parse(snapshot.observedAt) : null
  const ageMinutes = observedMs ? Math.max(0, Math.round((nowMs - observedMs) / 60000)) : null
  return {
    available: true,
    dataSource: ageMinutes != null && ageMinutes <= LIVE_WEATHER_MAX_AGE_MIN ? "live" : "cached",
    observedAt: snapshot.observedAt || null,
    ageMinutes,
    temperature: snapshot.temperature,
    feelsLike: snapshot.feelsLike,
    condition: snapshot.condition,
    description: snapshot.description,
    humidity: snapshot.humidity,
    windSpeed: snapshot.windSpeed,
    rainProbability: snapshot.rainProbability,
    icon: snapshot.icon,
    locationLabel: snapshot.gridLocation || null,
  }
}

function bookingTitle(booking) {
  if (booking.bookingType === "flight") {
    const route = [booking.originCode, booking.destinationCode].filter(Boolean).join(" → ")
    return [booking.flightNumber, route].filter(Boolean).join(" · ") || booking.provider || "Flight"
  }
  return booking.locationName || booking.provider || booking.bookingType || "Booking"
}

function bookingStartIso(booking) {
  const value =
    booking.bookingType === "hotel"
      ? booking.checkIn || booking.eventDate || booking.departureDate
      : booking.departureDate || booking.eventDate || booking.checkIn
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Confirmed and completed are protected. Pending needs action. Cancelled never appears as active. */
export function summarizeBookings(bookings, { todayYmd, offsetMinutes, nowMs }) {
  const rows = (bookings || []).map((booking) => {
    const status = booking.status || "confirmed"
    return {
      id: String(booking._id),
      type: booking.bookingType,
      title: bookingTitle(booking),
      status,
      paymentStatus: booking.paymentStatus || null,
      recordKind: booking.recordKind || "manual",
      protected: status === "confirmed" || status === "completed",
      actionNeeded: status === "pending",
      startAt: bookingStartIso(booking),
    }
  })
  const active = rows.filter((row) => row.status !== "cancelled")
  const today = active.filter((row) => row.startAt && ymdFromMs(Date.parse(row.startAt), offsetMinutes) === todayYmd)
  const upcoming = active
    .filter((row) => row.startAt && Date.parse(row.startAt) >= nowMs)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
    .slice(0, 5)
  return {
    total: active.length,
    cancelledCount: rows.length - active.length,
    confirmedCount: active.filter((row) => row.protected).length,
    pendingCount: active.filter((row) => row.actionNeeded).length,
    today,
    upcoming,
    pending: active.filter((row) => row.actionNeeded).slice(0, 5),
    all: active,
  }
}

/**
 * Planned itinerary cost, planned booking cost, actual booking cost, and actual expenses stay separate.
 * Booking costs are never counted as expenses. `expenses: null` means the expense source failed.
 */
export function summarizeTravelBudget(itinerary, expenses, bookings, { phase, todayYmd, offsetMinutes }) {
  const currency = itinerary?.budget?.currency || "USD"
  const expensesAvailable = Array.isArray(expenses)
  const rows = expensesAvailable ? expenses : []
  const same = rows.filter((row) => (row.currency || currency) === currency)
  const spent = roundMoney(same.reduce((sum, row) => sum + normalizeCost(row.amount), 0))
  const budget = resolvePlannedBudget(itinerary, { totalBudget: itinerary?.totalBudget })
  const comparison = buildBudgetComparison(budget, spent)

  const todaySpent = roundMoney(
    same
      .filter((row) => {
        if (row.spentAt) return ymdFromMs(Date.parse(row.spentAt), offsetMinutes) === todayYmd
        return phase.currentDay != null && Number(row.dayNumber) === phase.currentDay
      })
      .reduce((sum, row) => sum + normalizeCost(row.amount), 0),
  )

  const liveBookings = (bookings || []).filter((b) => b.status !== "cancelled" && (b.currency || currency) === currency)
  const sumOf = (field) => {
    const withValue = liveBookings.filter((b) => b[field] != null && b[field] !== "")
    return withValue.length ? roundMoney(withValue.reduce((sum, b) => sum + normalizeCost(b[field]), 0)) : null
  }
  const bookedCost = sumOf("actualBookingCost")
  const plannedBookingCost = sumOf("plannedCost")

  let pacing = { status: "not_started", expectedSpent: null, dailyAllowance: null }
  if (!expensesAvailable) {
    pacing = { status: "unavailable", expectedSpent: null, dailyAllowance: null }
  } else if (budget > 0 && phase.currentDay) {
    const expectedSpent = roundMoney((budget * phase.currentDay) / phase.totalDays)
    const daysLeft = phase.totalDays - phase.currentDay + 1
    pacing = {
      status: comparison.overBudget ? "over" : spent > expectedSpent * 1.15 ? "ahead" : "on_track",
      expectedSpent,
      dailyAllowance: daysLeft > 0 ? roundMoney(Math.max(0, comparison.remaining) / daysLeft) : null,
    }
  } else if (phase.status === "completed") {
    pacing = { status: comparison.overBudget ? "over" : "finished", expectedSpent: null, dailyAllowance: null }
  }

  return {
    currency,
    available: expensesAvailable,
    budget,
    plannedItineraryCost: normalizeCost(itinerary?.totalBudget) || null,
    plannedBookingCost,
    bookedCost,
    spent: expensesAvailable ? spent : null,
    remaining: expensesAvailable ? comparison.remaining : null,
    percentUsed: expensesAvailable ? comparison.percentUsed : null,
    overBudget: expensesAvailable ? comparison.overBudget : false,
    todaySpent: expensesAvailable ? todaySpent : null,
    pacing,
    expenseCount: rows.length,
    otherCurrencyCount: rows.length - same.length,
    truncated: rows.length >= MAX_EXPENSES,
  }
}

function summarizeDocuments(readiness, tripEndYmd) {
  if (!readiness) {
    return { status: "unavailable", requiredMissing: [], expiring: [], total: 0 }
  }
  const expiring = (readiness.documents || [])
    .filter((d) => d.expiryStatus === "expired" || (d.expiryDate && tripEndYmd && new Date(d.expiryDate).toISOString().slice(0, 10) <= tripEndYmd))
    .map((d) => ({ id: d.id, label: d.label, expiryStatus: d.expiryStatus, expiryDate: d.expiryDate }))
  const requiredMissing = (readiness.missing || []).map((m) => ({ documentType: m.documentType, label: m.label }))
  return {
    status: requiredMissing.length || expiring.length ? "action_needed" : "ready",
    isInternational: readiness.isInternational,
    requiredMissing,
    expiring,
    total: readiness.total,
  }
}

/** Nights (day numbers) that have a planned stay or a non-cancelled hotel booking. */
function coveredNights(itinerary, bookings, startYmd, totalDays) {
  const covered = new Set()
  for (const day of itinerary.days || []) {
    if (day?.hotel?.name && day.dayNumber) covered.add(Number(day.dayNumber))
  }
  if (!startYmd) return covered
  for (const booking of bookings || []) {
    if (booking.bookingType !== "hotel" || booking.status === "cancelled" || !booking.checkIn) continue
    const inDay = diffDaysYmd(startYmd, new Date(booking.checkIn).toISOString().slice(0, 10))
    const outDay = booking.checkOut ? diffDaysYmd(startYmd, new Date(booking.checkOut).toISOString().slice(0, 10)) : inDay + 1
    if (inDay == null || outDay == null) continue
    for (let night = Math.max(1, inDay + 1); night <= Math.min(totalDays, outDay); night += 1) covered.add(night)
  }
  return covered
}

function recentChanges(itinerary, bookings, expenses) {
  const changes = []
  if (itinerary.updatedAt) {
    changes.push({ kind: "itinerary", title: "Itinerary updated", at: new Date(itinerary.updatedAt).toISOString(), target: "schedule" })
  }
  for (const booking of bookings || []) {
    const at = booking.updatedAt || booking.createdAt
    if (!at) continue
    changes.push({
      kind: "booking",
      title: `${bookingTitle(booking)} · ${booking.status || "confirmed"}`,
      at: new Date(at).toISOString(),
      target: "bookings",
    })
  }
  for (const expense of (expenses || []).slice(0, 20)) {
    const at = expense.createdAt || expense.spentAt
    if (!at) continue
    changes.push({
      kind: "expense",
      title: `Expense added · ${expense.category || "other"}`,
      at: new Date(at).toISOString(),
      target: "finance",
    })
  }
  return changes.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 5)
}

function dateLabel(ymd) {
  if (!ymd) return null
  const date = new Date(`${ymd}T12:00:00Z`)
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
}

/**
 * Pure composition. Exposed for tests.
 * @param {object} itinerary populated lean itinerary
 * `bookings: null` / `expenses: null` mean that source failed; the matching section is marked unavailable.
 * @param {{ bookings?: object[]|null, expenses?: object[]|null, documents?: object|null, weather?: object|null, destinationOffsetSeconds?: number|null, destinationOffsetCached?: boolean, nowMs: number, deviceTimeZone?: string|null }} parts
 */
export function composeTravelMode(itinerary, parts) {
  const nowMs = parts.nowMs
  const bookingsAvailable = parts.bookings !== null
  const expensesAvailable = parts.expenses !== null
  const bookings = parts.bookings || []
  const expenses = expensesAvailable ? parts.expenses || [] : null
  const weather = summarizeWeather(parts.weather, nowMs)
  const timezone = resolveTravelTimezone({
    destinationOffsetSeconds: parts.destinationOffsetSeconds ?? parts.weather?.payload?.timezoneOffset ?? null,
    destinationCached: Boolean(parts.destinationOffsetCached),
    deviceTimeZone: parts.deviceTimeZone,
    nowMs,
  })
  const sections = {
    schedule: "ok",
    bookings: bookingsAvailable ? "ok" : "unavailable",
    budget: expensesAvailable ? "ok" : "unavailable",
    documents: parts.documents ? "ok" : "unavailable",
    weather: weather.available ? "ok" : "unavailable",
  }
  const offsetMinutes = timezone.offsetMinutes
  const tripId = String(itinerary._id)
  const startYmd = tripStartYmd(itinerary.startDate)
  const totalDays = Math.max(1, Number(itinerary.totalDays) || itinerary.days?.length || 1)
  const endYmd = startYmd ? addDaysYmd(startYmd, totalDays - 1) : null
  const todayYmd = ymdFromMs(nowMs, offsetMinutes)

  const liveBookings = bookings.filter((b) => b.status !== "cancelled")
  const timeline = buildJourneyTimeline({ startDate: itinerary.startDate, days: itinerary.days || [], bookings: liveBookings, calendarLinks: [] })
  const entries = buildTravelEntries({
    timeline,
    days: itinerary.days || [],
    startYmd,
    offsetMinutes,
    destination: itinerary.destination || "",
  })
  const travelToday = segmentsTouchDay(transportSegments(entries), todayYmd, offsetMinutes)
  const phase = deriveTripPhase({ startYmd, totalDays, todayYmd, travelToday })
  const nowNext = selectNowNext(entries, { nowMs, todayYmd, offsetMinutes })
  const bookingSummary = summarizeBookings(bookings, { todayYmd, offsetMinutes, nowMs })
  const budget = summarizeTravelBudget(itinerary, expenses, bookings, { phase, todayYmd, offsetMinutes })
  const documents = summarizeDocuments(parts.documents, endYmd)

  const focusDays = [phase.currentDay, phase.currentDay ? phase.currentDay + 1 : null].filter(Boolean)
  const raw = [
    weatherAlert({ tripId, weather, entries, todayYmd, nowMs, offsetMinutes }),
    ...bookingAlerts({ bookings: bookingSummary.all, nowMs }),
    ...documentAlerts({ tripId, documents: parts.documents, phase, nowMs, tripEndYmd: endYmd }),
    ...(phase.status === "completed" ? [] : scheduleConflictAlerts({ entries, dayNumbers: focusDays, nowMs })),
    travelTimeAlert({ next: nowNext.next, travel: nowNext.travel, nowMs }),
    ...budgetAlerts({ tripId, budget, phase, nowMs, todayYmd }),
    ...missingInfoAlerts({ tripId, phase, untimedToday: nowNext.untimedToday, timezone, nowMs, todayYmd }),
  ].filter(Boolean)
  const alerts = dedupeAndRankAlerts(raw)
  const severity = headerSeverity(alerts.items)

  const readiness = buildReadiness({
    phase,
    documents: parts.documents,
    bookings: bookingSummary.all,
    entries,
    startYmd,
    totalDays,
    coveredNights: coveredNights(itinerary, bookings, startYmd, totalDays),
    staysKnown: bookingsAvailable,
  })

  const todayEntries = entries.filter((e) => e.date === todayYmd)
  const stay = todayEntries.find((e) => e.isStay) || null
  const localMinutes = minutesOfDay(nowMs, offsetMinutes)

  let completion = null
  if (phase.status === "completed") {
    const activities = entries.filter((e) => e.source === "itinerary" && !e.isStay)
    completion = {
      daysTravelled: totalDays,
      plannedItems: activities.length,
      skippedItems: activities.filter((e) => e.status === "skipped").length,
      bookings: bookingSummary.total,
      spent: budget.spent,
      currency: budget.currency,
    }
  }

  return {
    trip: {
      id: tripId,
      title: itinerary.title || "",
      destination: itinerary.destination || "",
      startDate: startYmd,
      endDate: endYmd,
      totalDays,
      coverImage:
        coverForDisplay(
          {
            destination: itinerary.destination,
            title: itinerary.title,
            highlights: itinerary.highlights,
            tags: itinerary.tags,
          },
          itinerary.coverImage,
        )?.url || null,
    },
    tripStatus: {
      status: phase.status,
      label: STATUS_LABEL[phase.status] || phase.status,
      severity,
      currentDay: phase.currentDay,
      totalDays,
      daysUntilStart: phase.daysUntilStart,
      daysSinceEnd: phase.daysSinceEnd,
      dayLabel: phase.currentDay ? `Day ${phase.currentDay} of ${totalDays}` : null,
      todayYmd,
      dateLabel: dateLabel(todayYmd),
      localTime: formatClock(localMinutes),
      timezone,
    },
    currentDay: phase.currentDay
      ? { dayNumber: phase.currentDay, date: todayYmd, items: todayEntries.map(publicEntry) }
      : null,
    currentActivity: publicEntry(nowNext.current),
    nextActivity: publicEntry(nowNext.next),
    upcomingActivities: nowNext.upcoming.map(publicEntry),
    untimedToday: nowNext.untimedToday.map(publicEntry),
    travelStatus: nowNext.travel,
    stay: publicEntry(stay),
    currentLocation: {
      source: "destination",
      label: itinerary.destination || null,
      note: "Device location stays on your device. Travel Mode uses the trip destination.",
    },
    destination: { name: itinerary.destination || "" },
    weather,
    bookings: {
      available: bookingsAvailable,
      total: bookingSummary.total,
      confirmedCount: bookingSummary.confirmedCount,
      pendingCount: bookingSummary.pendingCount,
      cancelledCount: bookingSummary.cancelledCount,
      today: bookingSummary.today,
      upcoming: bookingSummary.upcoming,
      pending: bookingSummary.pending,
    },
    requiredDocuments: documents,
    budget,
    alerts,
    readiness,
    recentChanges: recentChanges(itinerary, bookings, expenses),
    completion,
    sections,
    lastUpdated: new Date(nowMs).toISOString(),
  }
}

/** Owner or collaborator only. Missing or hidden trips are 404 so ids can't be probed. */
export function assertTravelModeAccess(found, userId) {
  if (found?.status !== "found" || !found.itinerary) throw statusError("Trip not found", 404)
  if (!canAccessTripData(found.itinerary, userId)) throw statusError("Not authorized for this trip", 403)
  return found.itinerary
}

/**
 * Travel Mode read model. Every query is scoped to the caller and the authorized trip.
 * @param {string} userId from the verified session, never from the request body
 * @param {string} tripId
 * @param {{ deviceTimeZone?: string|null, nowMs?: number }} [options]
 */
export async function getTravelMode(userId, tripId, options = {}) {
  if (!mongoose.Types.ObjectId.isValid(String(tripId || ""))) throw statusError("Invalid trip id", 400)
  const started = Date.now()

  const found = await findItineraryDocument(tripId, (query) =>
    query
      .select("title destination startDate totalDays numberOfNights days budget totalBudget ownerId collaborators createdBy isRecommended coverImage updatedAt")
      .populate({ path: "days", populate: { path: "activities" } })
      .lean(),
  )
  const itinerary = assertTravelModeAccess(found, userId)

  try {
    const [bookings, expenses, documents, destination] = await Promise.all([
      settle(
        Booking.find({ userId, tripId: itinerary._id })
          .select(BOOKING_FIELDS)
          .sort({ departureDate: 1, checkIn: 1 })
          .limit(MAX_BOOKINGS)
          .lean(),
      ),
      settle(
        TripExpense.find({ userId, itineraryId: itinerary._id })
          .select("amount currency category spentAt dayNumber createdAt")
          .sort({ spentAt: -1 })
          .limit(MAX_EXPENSES)
          .lean(),
      ),
      optional(getTripDocumentReadiness(userId, itinerary), null),
      withTimeout(loadDestinationContext(itinerary), WEATHER_TIMEOUT_MS + 1500, {
        weather: { payload: null, reason: "timeout" },
        offsetSeconds: null,
        offsetCached: false,
      }),
    ])

    const view = composeTravelMode(itinerary, {
      bookings: bookings.ok ? bookings.value : null,
      expenses: expenses.ok ? expenses.value : null,
      documents,
      weather: destination.weather,
      destinationOffsetSeconds: destination.offsetSeconds,
      destinationOffsetCached: destination.offsetCached,
      nowMs: options.nowMs ?? Date.now(),
      deviceTimeZone: options.deviceTimeZone || null,
    })
    recordTravelModeRead({ ok: true, durationMs: Date.now() - started, weatherAvailable: view.weather.available })
    return view
  } catch (err) {
    recordTravelModeRead({ ok: false, durationMs: Date.now() - started })
    throw err
  }
}

/**
 * Compact, sanitised context for AI replies about "now".
 * No coordinates, no device location, no document titles or contents, no booking references.
 */
export function travelModeAiContext(view) {
  if (!view) return null
  const brief = (entry) =>
    entry
      ? { title: entry.title, type: entry.type, time: entry.timeLabel, place: entry.location?.name || null, status: entry.status }
      : null
  return {
    destination: view.trip.destination,
    status: view.tripStatus.status,
    day: view.tripStatus.dayLabel,
    localTime: view.tripStatus.localTime,
    timezoneSource: view.tripStatus.timezone.source,
    current: brief(view.currentActivity),
    next: brief(view.nextActivity),
    travel: view.travelStatus
      ? { estimatedMinutes: view.travelStatus.estimatedMinutes, leaveBy: view.travelStatus.leaveByLabel, dataSource: view.travelStatus.dataSource }
      : null,
    weather: view.weather.available
      ? { condition: view.weather.condition, temperature: view.weather.temperature, dataSource: view.weather.dataSource }
      : { available: false },
    alerts: view.alerts.items.map((a) => ({ type: a.type, severity: a.severity, title: a.title })),
    budget: view.budget.available
      ? { currency: view.budget.currency, remaining: view.budget.remaining, todaySpent: view.budget.todaySpent }
      : { available: false },
    documentsMissing: view.requiredDocuments.requiredMissing.length,
    pendingBookings: view.bookings.pendingCount,
  }
}

/** Deterministic "what should I do now" reply built from the sanitised context. */
export function describeTravelNow(context) {
  if (!context) return "I couldn't load Travel Mode for this trip."
  const lines = []
  if (context.status === "unscheduled") return "This trip has no start date yet, so I can't tell what's next. Add dates to the trip first."
  if (context.status === "completed") return `Your ${context.destination} trip is complete. Open Insights to review it.`
  if (context.status === "upcoming") lines.push(`Your ${context.destination} trip hasn't started yet.`)
  else if (context.day) lines.push(`${context.day} in ${context.destination}, ${context.localTime}${context.timezoneSource === "assumed" ? " (UTC, destination time zone unknown)" : ""}.`)

  if (context.current) lines.push(`Now: ${context.current.title}${context.current.place ? ` at ${context.current.place}` : ""}.`)
  if (context.next) {
    const leave = context.travel?.leaveBy && context.travel.dataSource === "estimated"
      ? ` Leave by about ${context.travel.leaveBy} (estimate, not live traffic).`
      : ""
    lines.push(`Next: ${context.next.title} at ${context.next.time}${context.next.place ? `, ${context.next.place}` : ""}.${leave}`)
  } else if (!context.current) {
    lines.push("Nothing else is scheduled with a time today.")
  }
  if (context.weather?.available) lines.push(`Weather: ${context.weather.condition}, ${context.weather.temperature}°C.`)
  else lines.push("Weather is temporarily unavailable.")
  const urgent = context.alerts.filter((a) => a.severity === "critical" || a.severity === "action_required")
  if (urgent.length) lines.push(`Needs attention: ${urgent.map((a) => a.title).join("; ")}.`)
  lines.push("I haven't changed the itinerary.")
  return lines.join(" ")
}
