import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  activityOperations,
  assessForecast,
  bookingReplacement,
  classifySetting,
  collectAlternatives,
  expenseWarning,
  hotelOperations,
  rankAlternatives,
  tripActivity,
  tripHotel,
} from "../services/aiAgent/alternativeSearch.js"
import { assertOperations } from "../services/aiAgent/agentService.js"
import { assertStayMutable } from "../services/aiAgent/bookingGuard.js"
import { parseAgentIntent } from "../services/aiAgent/agentIntent.js"
import { signPreview, verifyPreview } from "../services/aiAgent/agentPreview.js"
import { claimPreviewNonce, resetPreviewClaims } from "../services/aiAgent/previewClaim.js"

const hotels = [
  { name: "Current Stay", price: 12000, currency: "INR", rating: 4.2, location: { lat: 15.5, lng: 73.8 } },
  { name: "Hotel A", price: 9500, currency: "INR", rating: 4.4, location: { lat: 15.51, lng: 73.81 }, source: "serpapi", sourceId: "a" },
  { name: "Hotel B", price: 10200, currency: "INR", rating: 4.6, location: { lat: 15.49, lng: 73.79 }, source: "amadeus", sourceId: "b" },
  { name: "No Price Inn", currency: "INR", source: "serpapi", sourceId: "c" },
  { name: "Pricier", price: 15000, currency: "INR", source: "serpapi", sourceId: "d" },
]

describe("alternative search", () => {
  it("classifies known phrases before the generic cheaper command", () => {
    assert.equal(parseAgentIntent("Find me a cheaper hotel").name, "find_cheaper_hotel")
    assert.equal(parseAgentIntent("Find a cheaper activity").name, "find_cheaper_activity")
    assert.equal(parseAgentIntent("Make this day cheaper without changing my hotel").name, "find_cheaper_activity")
    assert.equal(parseAgentIntent("Make my trip cheaper").name, "make_cheaper")
    assert.equal(parseAgentIntent("Find something similar nearby").name, "find_similar")
    assert.equal(parseAgentIntent("It's going to rain tomorrow").name, "find_weather_alternative")
    assert.equal(parseAgentIntent("What is the weather").name, "get_weather")
  })

  it("ranks cheaper hotels that have provider prices and caps the list", () => {
    const ranked = rankAlternatives({
      current: hotels[0],
      candidates: [
        ...hotels.slice(1),
        { name: "C", price: 1000, currency: "INR", source: "serpapi" },
        { name: "D", price: 1100, currency: "INR", source: "serpapi" },
        { name: "E", price: 1200, currency: "INR", source: "serpapi" },
        { name: "F", price: 1300, currency: "INR", source: "serpapi" },
      ],
      mode: "cheaper",
      limit: 5,
    })
    assert.equal(ranked.candidates.length, 5)
    assert.ok(ranked.candidates.every((row) => row.price < 12000))
    assert.equal(ranked.candidates[0].name, "C")
    assert.match(ranked.candidates.find((row) => row.name === "Hotel A").reasons.join(" "), /provider-reported price/i)
  })

  it("does not call a missing current price a cheaper comparison", () => {
    const ranked = rankAlternatives({
      current: { name: "Current Stay" },
      candidates: hotels.slice(1),
      mode: "cheaper",
    })
    assert.equal(ranked.candidates.length, 0)
    assert.equal(ranked.reason, "missing_price")
  })

  it("reports alternatives that have no comparable price", () => {
    const ranked = rankAlternatives({
      current: { name: "Museum", price: 2000 },
      candidates: [{ name: "Fort" }, { name: "Garden" }],
      mode: "cheaper",
    })
    assert.equal(ranked.reason, "missing_candidate_price")
    assert.match(ranked.message, /did not return comparable prices/)
  })

  it("does not claim a candidate is closer without coordinates", () => {
    const ranked = rankAlternatives({
      current: { name: "Museum", price: 2000 },
      candidates: [{ name: "Fort", price: 800, currency: "INR" }],
      mode: "cheaper",
    })
    assert.equal(ranked.candidates[0].distanceKm, null)
    assert.doesNotMatch(ranked.candidates[0].reasons.join(" "), /closer/i)
  })

  it("matches similar activities from category only", () => {
    const ranked = rankAlternatives({
      current: { name: "City Museum", category: "museum", price: 2000 },
      candidates: [
        { name: "Art Museum", category: "museum", rating: 4.5 },
        { name: "Beach Walk", category: "beach" },
      ],
      mode: "similar",
    })
    assert.equal(ranked.candidates.length, 1)
    assert.match(ranked.message, /category/)
  })

  it("keeps unknown settings unknown and only offers indoor weather alternatives", () => {
    assert.equal(classifySetting({ name: "City Museum", category: "sightseeing" }), "indoor")
    assert.equal(classifySetting({ name: "Beach", category: "relaxation" }), "outdoor")
    assert.equal(classifySetting({ name: "Lunch stop" }), "unknown")
    const ranked = rankAlternatives({
      current: { name: "Beach", category: "beach" },
      candidates: [
        { name: "Gallery", category: "gallery" },
        { name: "Mystery Tour" },
      ],
      mode: "weather",
    })
    assert.deepEqual(ranked.candidates.map((row) => row.name), ["Gallery"])
  })

  it("refuses itinerary changes for missing and demo forecasts", () => {
    assert.equal(assessForecast(null).usable, false)
    assert.match(assessForecast(null).message, /haven't changed the itinerary/)
    assert.equal(assessForecast({ demo: true, condition: "Rain" }).usable, false)
    assert.match(assessForecast({ demo: true }).message, /demo forecast/)
    assert.equal(assessForecast({ condition: "Rain" }).usable, true)
  })

  it("protects confirmed hotels and flights, and allows a pending stay only after confirmation", () => {
    const confirmedHotel = bookingReplacement([{ bookingType: "hotel", status: "confirmed" }], "hotel")
    assert.equal(confirmedHotel.allowed, false)
    assert.throws(
      () => assertStayMutable([{ bookingType: "hotel", status: "confirmed" }], "hotel", { userConfirmed: true }),
      /haven't changed it/,
    )
    const pending = bookingReplacement([{ bookingType: "hotel", status: "pending" }], "hotel")
    assert.equal(pending.needsConfirmation, true)
    assert.throws(
      () => assertStayMutable([{ bookingType: "hotel", status: "pending" }], "hotel", { userConfirmed: false }),
      /pending booking/,
    )
    assert.doesNotThrow(() => assertStayMutable([{ bookingType: "hotel", status: "pending" }], "hotel", { userConfirmed: true }))
    assert.equal(bookingReplacement([{ bookingType: "flight", status: "confirmed" }], "flight").allowed, false)
    assert.throws(
      () => assertStayMutable([{ bookingType: "flight", status: "confirmed" }], "flight"),
      /confirmed booking/,
    )
    assert.equal(bookingReplacement([{ bookingType: "hotel", status: "cancelled" }], "hotel").allowed, true)
    assert.equal(bookingReplacement([], "hotel").allowed, true)
  })

  it("warns about an existing expense without treating it as a planned-cost change", () => {
    const warning = expenseWarning({ items: [{ description: "Museum tickets", amount: 2000 }] }, "Museum")
    assert.match(warning, /will not change or delete/)
    assert.equal(expenseWarning({ items: [{ description: "Taxi" }] }, "Museum"), null)
  })

  it("signs a hotel replacement from the candidate and rejects another user", () => {
    const operations = hotelOperations(2, hotels[1])
    assertOperations(operations)
    assert.equal(operations[0].hotel.plannedCost, 9500)
    assert.equal(operations[0].hotel.discovery.sourceId, "a")
    const token = signPreview({ userId: "user-1", tripId: "trip-1", operations })
    const payload = verifyPreview(token, "user-1")
    assert.equal(payload.operations[0].action, "replace_hotel")
    assert.throws(() => verifyPreview(token, "user-2"), /authorized/)
  })

  it("signs an activity replacement and blocks a second apply", async () => {
    resetPreviewClaims()
    const operations = activityOperations(
      { id: "a1", name: "Museum", dayNumber: 2, time: "10:00" },
      { name: "Fort", price: 800, currency: "INR", source: "serpapi", sourceId: "fort" },
    )
    assertOperations(operations)
    assert.equal(operations[1].activity.cost, 800)
    const token = signPreview({ userId: "user-1", tripId: "trip-1", operations })
    const payload = verifyPreview(token, "user-1")
    const first = await claimPreviewNonce(payload.nonce, null)
    const second = await claimPreviewNonce(payload.nonce, null)
    assert.equal(first.claimed, true)
    assert.equal(second.claimed, false)
  })

  it("calls discovery once, keeps an empty result, and reports timeout or an unavailable provider", async () => {
    let calls = 0
    const found = await collectAlternatives({
      current: { name: "Current Stay", price: 12000 },
      mode: "cheaper",
      search: async () => {
        calls += 1
        return { items: hotels.slice(1, 3), source: "serpapi", cached: true }
      },
    })
    assert.equal(calls, 1)
    assert.equal(found.providerCalls, 1)
    assert.equal(found.cached, true)
    assert.equal(found.candidates.length, 2)

    const empty = await collectAlternatives({
      current: { name: "Current Stay", price: 1 },
      mode: "cheaper",
      search: async () => ({ items: [] }),
    })
    assert.equal(empty.candidates.length, 0)

    const timeout = await collectAlternatives({
      current: { name: "Current Stay", price: 10 },
      mode: "cheaper",
      search: async () => {
        const err = new Error("timeout")
        err.statusCode = 504
        throw err
      },
    })
    assert.equal(timeout.reason, "timeout")

    const down = await collectAlternatives({
      current: { name: "Current Stay", price: 10 },
      mode: "cheaper",
      search: async () => {
        throw new Error("unavailable")
      },
    })
    assert.equal(down.reason, "unavailable")
  })

  it("reads the planned hotel and outdoor activity from trip context", () => {
    const context = {
      trip: { destination: "Goa", budget: { currency: "INR" } },
      days: [{
        dayNumber: 2,
        hotel: { name: "Current Stay", plannedCost: 12000, currency: "INR" },
        activities: [
          { id: "a1", name: "Museum", category: "sightseeing", cost: 2000, time: "10:00" },
          { id: "a2", name: "Beach", category: "relaxation", cost: 500, time: "15:00" },
        ],
      }],
    }
    assert.equal(tripHotel(context, 2).price, 12000)
    assert.equal(tripActivity(context, 2, { outdoorOnly: true }).name, "Beach")
    assert.equal(tripHotel({ days: [{ dayNumber: 1, hotel: { name: "Stay" } }] }, 1).price, null)
  })
})
