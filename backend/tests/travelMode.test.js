import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  deriveTripPhase,
  isValidTimeZone,
  localTimeToMs,
  offsetMinutesForTimeZone,
  parseDurationMinutes,
  resolveTravelTimezone,
  tripStartYmd,
  ymdFromMs,
} from "../services/trips/travelMode/travelClock.js"
import { buildTravelEntries, selectNowNext } from "../services/trips/travelMode/travelSchedule.js"
import {
  dedupeAndRankAlerts,
  headerSeverity,
  scheduleConflictAlerts,
  weatherAlert,
} from "../services/trips/travelMode/travelAlerts.js"
import {
  assertTravelModeAccess,
  composeTravelMode,
  describeTravelNow,
  getTravelMode,
  loadDestinationContext,
  summarizeWeather,
  travelModeAiContext,
} from "../services/trips/travelMode/travelModeService.js"
import { handleTripSubscribe } from "../socket/index.js"
import { TRIP_SHARED_EVENTS, tripRoomMessage } from "../events/handlers/socketHandler.js"
import { assertActivityMutable } from "../services/aiAgent/bookingGuard.js"
import { buildJourneyTimeline } from "../services/trips/journeyTimeline.js"
import { parseAgentIntent } from "../services/aiAgent/agentIntent.js"

const TOKYO_OFFSET_SEC = 9 * 3600
const owner = "64b000000000000000000001"

function tokyoTrip(overrides = {}) {
  return {
    _id: "64b0000000000000000000aa",
    title: "Tokyo autumn",
    destination: "Tokyo",
    startDate: new Date("2026-10-03T00:00:00Z"),
    totalDays: 4,
    ownerId: owner,
    budget: { max: 1000, currency: "USD" },
    totalBudget: 600,
    updatedAt: new Date("2026-10-03T08:00:00Z"),
    days: [
      {
        _id: "d1",
        dayNumber: 1,
        hotel: { name: "Shinjuku Inn", location: "Shinjuku" },
        activities: [{ _id: "a0", name: "Arrive", time: "15:00", category: "relaxation" }],
      },
      {
        _id: "d2",
        dayNumber: 2,
        hotel: { name: "Shinjuku Inn", location: "Shinjuku" },
        activities: [
          { _id: "a1", name: "Senso-ji", time: "09:00", duration: "2 hours", category: "sightseeing", location: "Asakusa", latitude: 35.7148, longitude: 139.7967 },
          { _id: "a2", name: "Skipped walk", time: "11:00", category: "sightseeing", skipped: true },
          { _id: "a3", name: "Ramen lunch", time: "12:30", duration: "1 hour", category: "dining", location: "Ueno", latitude: 35.7138, longitude: 139.7773 },
          { _id: "a4", name: "Mori Museum", time: "14:00", duration: "1-2 hours", category: "cultural", location: "Roppongi", latitude: 35.6604, longitude: 139.7292 },
          { _id: "a5", name: "Evening stroll", category: "relaxation" },
        ],
      },
      { _id: "d3", dayNumber: 3, hotel: { name: "Shinjuku Inn" }, activities: [] },
      { _id: "d4", dayNumber: 4, activities: [] },
    ],
    ...overrides,
  }
}

function rainyWeather(nowMs) {
  return {
    payload: {
      timezoneOffset: TOKYO_OFFSET_SEC,
      snapshot: {
        available: true,
        condition: "Rain",
        description: "light rain",
        temperature: 18,
        rainProbability: 100,
        observedAt: new Date(nowMs - 5 * 60000).toISOString(),
      },
    },
  }
}

describe("travel clock", () => {
  it("prefers the destination offset over the device time zone", () => {
    const tz = resolveTravelTimezone({ destinationOffsetSeconds: TOKYO_OFFSET_SEC, deviceTimeZone: "America/New_York", nowMs: Date.UTC(2026, 9, 4) })
    assert.deepEqual(tz, { offsetMinutes: 540, source: "destination", timeZone: null, cached: false })
    const cached = resolveTravelTimezone({ destinationOffsetSeconds: TOKYO_OFFSET_SEC, destinationCached: true, deviceTimeZone: "America/New_York", nowMs: Date.UTC(2026, 9, 4) })
    assert.equal(cached.source, "destination")
    assert.equal(cached.cached, true)
  })

  it("falls back to a valid device zone, then to UTC marked as assumed", () => {
    const now = Date.UTC(2026, 9, 4)
    assert.equal(resolveTravelTimezone({ deviceTimeZone: "Asia/Kolkata", nowMs: now }).offsetMinutes, 330)
    assert.equal(resolveTravelTimezone({ deviceTimeZone: "Asia/Kolkata", nowMs: now }).source, "device")
    const assumed = resolveTravelTimezone({ deviceTimeZone: "Mars/Base", nowMs: now })
    assert.equal(assumed.source, "assumed")
    assert.equal(assumed.offsetMinutes, 0)
  })

  it("rejects malformed time zones and handles DST offsets", () => {
    assert.equal(isValidTimeZone("../../etc"), false)
    assert.equal(isValidTimeZone(""), false)
    assert.equal(offsetMinutesForTimeZone("America/New_York", Date.UTC(2026, 6, 1)), -240)
    assert.equal(offsetMinutesForTimeZone("America/New_York", Date.UTC(2026, 0, 15)), -300)
  })

  it("treats invalid start dates as unscheduled", () => {
    assert.equal(tripStartYmd("not a date"), null)
    assert.equal(deriveTripPhase({ startYmd: null, totalDays: 3, todayYmd: "2026-10-04" }).status, "unscheduled")
  })

  it("derives upcoming, active, completed, and travel day deterministically", () => {
    const base = { startYmd: "2026-10-03", totalDays: 4 }
    assert.equal(deriveTripPhase({ ...base, todayYmd: "2026-10-01" }).status, "upcoming")
    assert.equal(deriveTripPhase({ ...base, todayYmd: "2026-10-01" }).daysUntilStart, 2)
    const active = deriveTripPhase({ ...base, todayYmd: "2026-10-04" })
    assert.equal(active.status, "active")
    assert.equal(active.currentDay, 2)
    assert.equal(deriveTripPhase({ ...base, todayYmd: "2026-10-07" }).status, "completed")
    assert.equal(deriveTripPhase({ ...base, todayYmd: "2026-10-02", travelToday: true }).status, "travel_day")
  })

  it("rolls over the day at destination midnight, not UTC midnight", () => {
    const nowMs = Date.parse("2026-10-03T15:30:00Z")
    assert.equal(ymdFromMs(nowMs, 0), "2026-10-03")
    assert.equal(ymdFromMs(nowMs, 540), "2026-10-04")
  })

  it("parses activity durations and flags unknown ones as estimated", () => {
    assert.deepEqual(parseDurationMinutes("2-3 hours"), { minutes: 150, estimated: false })
    assert.deepEqual(parseDurationMinutes("90 min"), { minutes: 90, estimated: false })
    assert.deepEqual(parseDurationMinutes("half day"), { minutes: 240, estimated: false })
    assert.deepEqual(parseDurationMinutes(""), { minutes: 60, estimated: true })
    assert.deepEqual(parseDurationMinutes("a while"), { minutes: 60, estimated: true })
  })
})

describe("now and next", () => {
  function entriesAt(trip, offsetMinutes, bookings = []) {
    const timeline = buildJourneyTimeline({ startDate: trip.startDate, days: trip.days, bookings, calendarLinks: [] })
    return buildTravelEntries({ timeline, days: trip.days, startYmd: "2026-10-03", offsetMinutes, destination: trip.destination })
  }

  it("places destination wall-clock times at the right instant", () => {
    const entries = entriesAt(tokyoTrip(), 540)
    const sensoji = entries.find((e) => e.id === "activity_a1")
    assert.equal(sensoji.startMs, localTimeToMs("2026-10-04", 9 * 60, 540))
    assert.equal(new Date(sensoji.startMs).toISOString(), "2026-10-04T00:00:00.000Z")
    assert.equal(sensoji.timeLabel, "9:00 AM")
  })

  it("selects the current and next activity and skips skipped items", () => {
    const entries = entriesAt(tokyoTrip(), 540)
    const nowMs = Date.parse("2026-10-04T01:30:00Z")
    const result = selectNowNext(entries, { nowMs, todayYmd: "2026-10-04", offsetMinutes: 540 })
    assert.equal(result.current.title, "Senso-ji")
    assert.equal(result.next.title, "Ramen lunch")
    assert.ok(result.upcoming.every((e) => e.title !== "Skipped walk"))
    assert.deepEqual(result.untimedToday.map((e) => e.title), ["Evening stroll"])
    assert.equal(result.travel.dataSource, "estimated")
    assert.match(result.travel.note, /not|Check Maps/i)
  })

  it("does not estimate a leave-by time from tonight's last stop to tomorrow's first", () => {
    const trip = tokyoTrip()
    trip.days[2] = {
      _id: "d3",
      dayNumber: 3,
      activities: [{ _id: "a9", name: "Tsukiji breakfast", time: "08:00", category: "dining", latitude: 35.6655, longitude: 139.7707 }],
    }
    const entries = entriesAt(trip, 540)
    const nowMs = Date.parse("2026-10-04T12:00:00Z")
    const result = selectNowNext(entries, { nowMs, todayYmd: "2026-10-04", offsetMinutes: 540 })
    assert.equal(result.next.title, "Tsukiji breakfast")
    assert.equal(result.travel.dataSource, "unavailable")
    assert.equal(result.travel.leaveBy, null)
  })

  it("keeps an overnight flight current across midnight", () => {
    const flight = {
      _id: "f1",
      bookingType: "flight",
      flightNumber: "NH10",
      status: "confirmed",
      departureDate: new Date("2026-10-06T13:00:00Z"),
      arrivalDate: new Date("2026-10-06T21:00:00Z"),
    }
    const entries = entriesAt(tokyoTrip(), 540, [flight])
    const nowMs = Date.parse("2026-10-06T16:00:00Z")
    const result = selectNowNext(entries, { nowMs, todayYmd: "2026-10-07", offsetMinutes: 540 })
    assert.equal(result.current?.bookingId, "f1")
  })
})

describe("alerts", () => {
  it("raises a weather alert only when outdoor plans remain", () => {
    const nowMs = Date.parse("2026-10-04T01:30:00Z")
    const entries = [
      { id: "x", title: "Park", date: "2026-10-04", category: "sightseeing", status: "planned", timeKnown: true, endMs: nowMs + 3600_000 },
    ]
    const weather = { available: true, condition: "Rain", description: "", rainProbability: 90 }
    const hit = weatherAlert({ tripId: "t", weather, entries, todayYmd: "2026-10-04", nowMs, offsetMinutes: 540 })
    assert.equal(hit.type, "weather")
    assert.equal(hit.action.type, "find_alternatives")
    assert.equal(weatherAlert({ tripId: "t", weather, entries: [], todayYmd: "2026-10-04", nowMs, offsetMinutes: 540 }), null)
    assert.equal(weatherAlert({ tripId: "t", weather: { available: false }, entries, todayYmd: "2026-10-04", nowMs, offsetMinutes: 540 }), null)
  })

  it("dedupes by key and ranks critical before action required before warning", () => {
    const make = (dedupeKey, severity) => ({ dedupeKey, severity })
    const ranked = dedupeAndRankAlerts([
      make("b", "warning"),
      make("a", "info"),
      make("b", "critical"),
      make("c", "action_required"),
    ])
    assert.deepEqual(ranked.items.map((a) => `${a.dedupeKey}:${a.severity}`), ["b:critical", "c:action_required", "a:info"])
    assert.equal(headerSeverity(ranked.items), "critical")
    assert.equal(headerSeverity([]), "healthy")
  })

  it("does not report conflicts from estimated durations", () => {
    const nowMs = 0
    const a = { id: "a", title: "A", timeLabel: "9", dayNumber: 1, timeKnown: true, startMs: 1000, endMs: 5000, durationEstimated: true, status: "planned" }
    const b = { id: "b", title: "B", timeLabel: "9:30", dayNumber: 1, timeKnown: true, startMs: 3000, endMs: 6000, durationEstimated: false, status: "planned" }
    assert.equal(scheduleConflictAlerts({ entries: [a, b], dayNumbers: [1], nowMs }).length, 0)
    const known = { ...a, durationEstimated: false }
    assert.equal(scheduleConflictAlerts({ entries: [known, b], dayNumbers: [1], nowMs }).length, 1)
  })
})

describe("travel mode view", () => {
  const nowMs = Date.parse("2026-10-04T01:30:00Z")
  const bookings = [
    { _id: "b-pending", bookingType: "hotel", locationName: "Park Hotel", status: "pending", checkIn: new Date("2026-10-05T00:00:00Z") },
    { _id: "b-cancel", bookingType: "flight", flightNumber: "JL1", status: "cancelled", departureDate: new Date("2026-10-04T03:00:00Z") },
    { _id: "b-train", bookingType: "train", locationName: "Shinkansen", status: "confirmed", departureDate: new Date("2026-10-05T01:00:00Z"), actualBookingCost: 120, currency: "USD" },
  ]
  const documents = {
    isInternational: true,
    missing: [{ documentType: "visa", label: "Visa" }],
    documents: [{ id: "doc1", documentType: "passport", label: "Passport", title: "My passport", expiryDate: new Date("2027-05-01"), expiryStatus: "valid" }],
    total: 1,
  }

  function view(overrides = {}) {
    return composeTravelMode(tokyoTrip(), {
      bookings,
      expenses: [
        { amount: 40, currency: "USD", spentAt: new Date("2026-10-04T00:45:00Z"), category: "food" },
        { amount: 100, currency: "USD", spentAt: new Date("2026-10-03T05:00:00Z"), category: "transport" },
        { amount: 900, currency: "JPY", spentAt: new Date("2026-10-04T00:50:00Z"), category: "food" },
      ],
      documents,
      weather: rainyWeather(nowMs),
      nowMs,
      ...overrides,
    })
  }

  it("builds the header, now/next, and live context", () => {
    const v = view()
    assert.equal(v.tripStatus.status, "active")
    assert.equal(v.tripStatus.dayLabel, "Day 2 of 4")
    assert.equal(v.tripStatus.localTime, "10:30 AM")
    assert.equal(v.tripStatus.timezone.source, "destination")
    assert.equal(v.currentActivity.title, "Senso-ji")
    assert.equal(v.nextActivity.title, "Ramen lunch")
    assert.equal(v.weather.dataSource, "live")
    assert.ok(v.lastUpdated)
  })

  it("excludes cancelled bookings, protects confirmed ones, and flags pending ones", () => {
    const v = view()
    assert.equal(v.bookings.total, 2)
    assert.equal(v.bookings.cancelledCount, 1)
    assert.equal(v.bookings.pendingCount, 1)
    assert.ok(v.bookings.upcoming.every((b) => b.status !== "cancelled"))
    assert.ok(v.alerts.items.some((a) => a.type === "booking" && a.relatedEntity.id === "b-pending"))
    assert.ok(!JSON.stringify(v).includes("b-cancel"))
    assert.equal(v.tripStatus.status, "active", "a cancelled flight must not make today a travel day")
  })

  it("keeps planned budget, booked cost, and actual spend separate", () => {
    const v = view()
    assert.equal(v.budget.budget, 1000)
    assert.equal(v.budget.plannedItineraryCost, 600)
    assert.equal(v.budget.bookedCost, 120)
    assert.equal(v.budget.spent, 140)
    assert.equal(v.budget.todaySpent, 40)
    assert.equal(v.budget.otherCurrencyCount, 1)
  })

  it("reports weather as unavailable instead of inventing values", () => {
    const v = view({ weather: { payload: null, reason: "provider_unavailable" } })
    assert.equal(v.weather.available, false)
    assert.equal(v.weather.message, "Weather temporarily unavailable")
    assert.equal(v.weather.temperature, undefined)
    assert.ok(!v.alerts.items.some((a) => a.type === "weather"))
    assert.equal(v.tripStatus.timezone.source, "assumed")
  })

  it("raises a weather alert linked to the alternatives flow", () => {
    const alert = view().alerts.items.find((a) => a.type === "weather")
    assert.ok(alert)
    assert.equal(alert.action.type, "find_alternatives")
  })

  it("lists document readiness without contents or storage details", () => {
    const v = view()
    const json = JSON.stringify(v)
    assert.equal(v.requiredDocuments.status, "action_needed")
    assert.deepEqual(v.requiredDocuments.requiredMissing.map((d) => d.label), ["Visa"])
    for (const secret of ["storageKey", "ocrText", "fileUrl", "documentNumber", "s3"]) {
      assert.ok(!json.includes(secret), `payload must not include ${secret}`)
    }
  })

  it("keeps working when bookings or expenses fail to load", () => {
    const v = view({ bookings: null, expenses: null })
    assert.equal(v.sections.bookings, "unavailable")
    assert.equal(v.sections.budget, "unavailable")
    assert.equal(v.sections.schedule, "ok")
    assert.equal(v.bookings.available, false)
    assert.equal(v.budget.available, false)
    assert.equal(v.budget.spent, null)
    assert.equal(v.budget.remaining, null)
    assert.equal(v.currentActivity.title, "Senso-ji")
    assert.ok(!v.alerts.items.some((a) => a.type === "budget"), "a failed expense query must not look like zero spend")
    assert.ok(!v.readiness.items.some((i) => i.kind === "stay"), "unknown bookings must not produce a missing-stay warning")
    assert.deepEqual(travelModeAiContext(v).budget, { available: false })
  })

  it("marks documents unavailable instead of claiming they are ready", () => {
    const v = view({ documents: null })
    assert.equal(v.sections.documents, "unavailable")
    assert.equal(v.requiredDocuments.status, "unavailable")
  })

  it("reports planned booking cost separately and never as an expense", () => {
    const v = view({
      bookings: [
        ...bookings,
        { _id: "b-tour", bookingType: "activity", locationName: "Tour", status: "confirmed", plannedCost: 80, currency: "USD" },
      ],
    })
    assert.equal(v.budget.plannedBookingCost, 80)
    assert.equal(v.budget.bookedCost, 120)
    assert.equal(v.budget.spent, 140)
  })

  it("never puts a user-entered document title into alerts", () => {
    const expired = {
      ...documents,
      documents: [{ id: "doc2", documentType: "passport", label: "Passport", title: "Passport no. X1234567", expiryDate: new Date("2026-01-01"), expiryStatus: "expired" }],
    }
    const v = view({ documents: expired })
    const alert = v.alerts.items.find((a) => a.dedupeKey === "documents:expiry:doc2")
    assert.ok(alert)
    assert.ok(!JSON.stringify(v.alerts).includes("X1234567"))
    assert.match(alert.message, /Passport expired on 2026-01-01/)
  })

  it("uses a cached destination offset when live weather is down", () => {
    const v = view({ weather: { payload: null, reason: "timeout" }, destinationOffsetSeconds: TOKYO_OFFSET_SEC, destinationOffsetCached: true, deviceTimeZone: "America/New_York" })
    assert.equal(v.weather.available, false)
    assert.equal(v.tripStatus.timezone.source, "destination")
    assert.equal(v.tripStatus.timezone.cached, true)
    assert.equal(v.tripStatus.localTime, "10:30 AM")
  })

  it("scopes the weather alternatives prompt to today's trip day", () => {
    const alert = view().alerts.items.find((a) => a.type === "weather")
    assert.match(alert.action.prompt, /day 2/)
    const intent = parseAgentIntent(alert.action.prompt)
    assert.equal(intent.name, "find_weather_alternative")
  })

  it("offers only navigation or prompt actions, never direct mutations", () => {
    const allowed = new Set(["open_tab", "find_alternatives", "navigate"])
    for (const a of view().alerts.items) {
      if (a.action) assert.ok(allowed.has(a.action.type), `unexpected action ${a.action.type}`)
    }
  })

  it("counts readiness items before departure", () => {
    const v = view({ nowMs: Date.parse("2026-09-30T03:00:00Z"), weather: rainyWeather(Date.parse("2026-09-30T03:00:00Z")) })
    assert.equal(v.tripStatus.status, "upcoming")
    assert.ok(v.readiness.count >= 2)
    assert.match(v.readiness.summary, /to fix before departure/)
  })

  it("marks a completed trip and summarises it", () => {
    const later = Date.parse("2026-10-10T03:00:00Z")
    const v = view({ nowMs: later, weather: rainyWeather(later) })
    assert.equal(v.tripStatus.status, "completed")
    assert.equal(v.completion.daysTravelled, 4)
  })

  it("treats an overnight return that lands after the last day as a travel day", () => {
    const flight = {
      _id: "ret",
      bookingType: "flight",
      flightNumber: "NH10",
      status: "confirmed",
      departureDate: new Date("2026-10-06T13:00:00Z"),
      arrivalDate: new Date("2026-10-06T21:00:00Z"),
    }
    const after = Date.parse("2026-10-07T00:00:00Z")
    const v = composeTravelMode(tokyoTrip(), { bookings: [flight], weather: rainyWeather(after), nowMs: after })
    assert.equal(v.tripStatus.status, "travel_day")
  })

  it("rolls into Day 2 just after destination midnight", () => {
    const justAfter = Date.parse("2026-10-03T15:30:00Z")
    const v = view({ nowMs: justAfter, weather: rainyWeather(justAfter) })
    assert.equal(v.tripStatus.currentDay, 2)
    assert.equal(v.tripStatus.localTime, "12:30 AM")
  })
})

describe("travel mode AI context", () => {
  it("strips coordinates, device location, and document details", () => {
    const nowMs = Date.parse("2026-10-04T01:30:00Z")
    const v = composeTravelMode(tokyoTrip(), {
      documents: { missing: [{ documentType: "visa", label: "Visa" }], documents: [{ id: "d", label: "Passport", title: "Passport A1234567", expiryStatus: "valid" }], total: 1 },
      weather: rainyWeather(nowMs),
      nowMs,
    })
    const ctx = travelModeAiContext(v)
    const json = JSON.stringify(ctx)
    assert.ok(!/latitude|longitude|139\.|35\.7/.test(json))
    assert.ok(!json.includes("A1234567"))
    assert.equal(ctx.documentsMissing, 1)

    const reply = describeTravelNow(ctx)
    assert.match(reply, /Now: Senso-ji/)
    assert.match(reply, /Next: Ramen lunch/)
    assert.match(reply, /haven't changed the itinerary/)
  })

  it("routes 'what should I do now' to the travel_now read intent", () => {
    assert.equal(parseAgentIntent("What should I do now?").name, "travel_now")
    assert.equal(parseAgentIntent("what's next").mode, "read")
    assert.equal(parseAgentIntent("It's raining, find an indoor activity").name, "find_weather_alternative")
  })

  it("summarises weather freshness from the observation time", () => {
    const nowMs = Date.parse("2026-10-04T01:30:00Z")
    const stale = summarizeWeather(
      { payload: { snapshot: { available: true, condition: "Clear", observedAt: new Date(nowMs - 60 * 60000).toISOString() } } },
      nowMs,
    )
    assert.equal(stale.dataSource, "cached")
  })
})

describe("travel mode access", () => {
  const collaborator = "64b000000000000000000002"
  const stranger = "64b000000000000000000003"
  const shared = () => ({ status: "found", itinerary: tokyoTrip({ collaborators: [{ userId: collaborator, role: "editor" }] }) })

  it("rejects an invalid trip id before querying", async () => {
    await assert.rejects(() => getTravelMode(owner, "not-an-id"), (err) => err.statusCode === 400)
  })

  it("allows the owner and collaborators, rejects other users", () => {
    assert.equal(assertTravelModeAccess(shared(), owner)._id, "64b0000000000000000000aa")
    assert.equal(assertTravelModeAccess(shared(), collaborator)._id, "64b0000000000000000000aa")
    assert.throws(() => assertTravelModeAccess(shared(), stranger), (err) => err.statusCode === 403)
  })

  it("returns 404 for a missing or hidden trip", () => {
    assert.throws(() => assertTravelModeAccess({ status: "not_found" }, owner), (err) => err.statusCode === 404)
    assert.throws(() => assertTravelModeAccess(null, owner), (err) => err.statusCode === 404)
  })

  it("requires authentication on the travel-mode route", async () => {
    const { default: express } = await import("express")
    const { default: tripRoutes } = await import("../routes/tripRoutes.js")
    const app = express()
    app.use("/api/trips", tripRoutes)
    app.use((err, _req, res, _next) => res.status(err.statusCode || err.status || 500).json({ message: err.message }))
    const server = app.listen(0)
    try {
      const { port } = server.address()
      const res = await fetch(`http://127.0.0.1:${port}/api/trips/64b0000000000000000000aa/travel-mode`)
      assert.equal(res.status, 401)
    } finally {
      server.close()
    }
  })
})

describe("destination time zone and weather failure", () => {
  function withoutRedis(fn) {
    const saved = { url: process.env.REDIS_URL, uri: process.env.REDIS_URI }
    process.env.REDIS_URL = ""
    process.env.REDIS_URI = ""
    return Promise.resolve(fn()).finally(() => {
      if (saved.url === undefined) delete process.env.REDIS_URL
      else process.env.REDIS_URL = saved.url
      if (saved.uri === undefined) delete process.env.REDIS_URI
      else process.env.REDIS_URI = saved.uri
    })
  }

  it("returns the live offset with weather", () =>
    withoutRedis(async () => {
      const ctx = await loadDestinationContext(tokyoTrip(), {
        fetchWeather: async () => ({ timezoneOffset: TOKYO_OFFSET_SEC, snapshot: { available: true, condition: "Clear" } }),
      })
      assert.equal(ctx.offsetSeconds, TOKYO_OFFSET_SEC)
      assert.equal(ctx.offsetCached, false)
      assert.equal(ctx.weather.reason, null)
    }))

  it("degrades to unavailable when the provider throws and Redis is down", () =>
    withoutRedis(async () => {
      const ctx = await loadDestinationContext(tokyoTrip(), {
        fetchWeather: async () => {
          throw new Error("provider down")
        },
      })
      assert.equal(ctx.weather.payload, null)
      assert.equal(ctx.offsetSeconds, null)
    }))

  it("times out a slow provider instead of hanging", () =>
    withoutRedis(async () => {
      const started = Date.now()
      const ctx = await loadDestinationContext(tokyoTrip(), {
        timeoutMs: 50,
        fetchWeather: () => new Promise((resolve) => setTimeout(() => resolve(null), 2000).unref()),
      })
      assert.equal(ctx.weather.reason, "timeout")
      assert.ok(Date.now() - started < 1500)
    }))
})

describe("trip socket rooms", () => {
  const tripId = "64b0000000000000000000aa"
  const collaborator = "64b000000000000000000002"
  function fakeSocket(userId, rooms = []) {
    const joined = new Set([`user:${userId}`, ...rooms])
    return { userId, rooms: joined, join: async (room) => joined.add(room) }
  }
  const loadTrip = async () => ({ ownerId: owner, collaborators: [{ userId: collaborator }] })

  it("lets the owner and collaborators join", async () => {
    for (const userId of [owner, collaborator]) {
      const socket = fakeSocket(userId)
      assert.deepEqual(await handleTripSubscribe(socket, tripId, { loadTrip }), { ok: true })
      assert.ok(socket.rooms.has(`trip:${tripId}`))
    }
  })

  it("rejects other users, invalid ids, missing trips, and catalog trips", async () => {
    const stranger = fakeSocket("64b000000000000000000003")
    assert.equal((await handleTripSubscribe(stranger, tripId, { loadTrip })).error, "forbidden")
    assert.ok(!stranger.rooms.has(`trip:${tripId}`))
    assert.equal((await handleTripSubscribe(fakeSocket(owner), "trip-1", { loadTrip })).error, "invalid_trip")
    assert.equal((await handleTripSubscribe(fakeSocket(owner), tripId, { loadTrip: async () => null })).error, "forbidden")
    assert.equal(
      (await handleTripSubscribe(fakeSocket(owner), tripId, { loadTrip: async () => ({ ownerId: null, collaborators: [] }) })).error,
      "forbidden",
    )
    assert.equal(
      (await handleTripSubscribe(fakeSocket(owner), tripId, { loadTrip: async () => { throw new Error("db down") } })).error,
      "unavailable",
    )
  })

  it("caps the number of trip rooms per socket", async () => {
    const rooms = Array.from({ length: 10 }, (_, i) => `trip:64b0000000000000000000${String(i).padStart(2, "0")}`)
    const socket = fakeSocket(owner, rooms)
    assert.equal((await handleTripSubscribe(socket, tripId, { loadTrip })).error, "too_many_rooms")
  })

  it("shares only itinerary events, with no actor details", () => {
    assert.ok(TRIP_SHARED_EVENTS.has("TripUpdated"))
    assert.ok(!TRIP_SHARED_EVENTS.has("BookingCreated"))
    assert.ok(!TRIP_SHARED_EVENTS.has("ExpenseAdded"))
    const msg = tripRoomMessage("TripUpdated", { eventId: "e1", publishedAt: "now", userId: owner }, tripId)
    assert.deepEqual(msg.payload, { tripId, shared: true })
    assert.ok(!JSON.stringify(msg).includes(owner))
  })
})

describe("booking protection", () => {
  it("blocks AI changes to confirmed and completed bookings", () => {
    const activity = { _id: "a1", name: "Senso-ji" }
    for (const status of ["confirmed", "completed"]) {
      assert.throws(
        () => assertActivityMutable(activity, [{ _id: "b1", status, planLink: { activityId: "a1" } }]),
        (err) => err.statusCode === 409,
      )
    }
    assert.doesNotThrow(() => assertActivityMutable(activity, [{ _id: "b1", status: "cancelled", planLink: { activityId: "a1" } }]))
  })
})
