import { describe, it } from "node:test"
import assert from "node:assert/strict"
import Booking from "../models/Booking.js"
import { buildJourneyTimeline } from "../services/trips/journeyTimeline.js"
import { buildTripCalendarEvents } from "../utils/calendarMapper.js"
import { normalizeBookingStatus } from "../constants/bookingStatuses.js"
import { canEditItinerary } from "../utils/itineraryAccess.js"
import { sanitizeBookingUrl } from "../utils/bookingUrlValidator.js"
import { assertTravelPlanDidNotReserve } from "../services/bookings/bookingProviders.js"
import {
  applyRecordedOutcome,
  buildInternalBookingPayload,
  createBookingFromPlan,
  isDuplicateKeyError,
  linkBookingDocument,
  locatePlannedItem,
  moneyOrNull,
  reconcileBookingPrice,
} from "../services/bookings/planBooking.js"

const owner = "64b000000000000000000001"
const stranger = "64b000000000000000000002"
const tripId = "64b0000000000000000000aa"

function plannedTrip() {
  return {
    _id: tripId,
    ownerId: owner,
    collaborators: [],
    startDate: new Date(2026, 5, 1),
    destination: "Lisbon",
    days: [
      {
        _id: "64b0000000000000000000d1",
        dayNumber: 1,
        hotel: {
          name: "Riverside",
          location: "Alfama",
          plannedCost: 12000,
          currency: "INR",
          discovery: { source: "serpapi", sourceId: "hotel-1", provider: "google", url: "https://www.booking.com/hotel/riverside" },
        },
        transfers: [
          {
            _id: "64b0000000000000000000f1",
            type: "airport",
            mode: "flight",
            from: "LIS",
            to: "OPO",
            plannedCost: 4500,
            currency: "INR",
            discovery: { source: "amadeus", sourceId: "flight-1", provider: "amadeus", url: "http://evil.example/flight" },
          },
        ],
        activities: [
          {
            _id: "64b0000000000000000000a1",
            name: "Museum",
            location: "Belem",
            category: "sightseeing",
            cost: 20,
            discovery: { source: "serpapi", sourceId: "act-1", provider: "google", currency: "EUR", url: "https://not-allowed.example/a" },
          },
        ],
      },
    ],
  }
}

describe("booking from a planned item", () => {
  it("builds a pending booking record for an authorized trip item", () => {
    const trip = plannedTrip()
    const target = locatePlannedItem(trip, { kind: "activity", dayNumber: 1, activityId: "64b0000000000000000000a1" })
    const payload = buildInternalBookingPayload(owner, trip, target)
    assert.equal(payload.userId, owner)
    assert.equal(payload.status, "pending")
    assert.equal(payload.paymentStatus, "pending")
    assert.equal(payload.recordKind, "internal_record")
    assert.equal(payload.plannedCost, 20)
    assert.equal(payload.currency, "EUR")
    assert.equal(payload.price, undefined)
    assert.equal(payload.planLink.source, "serpapi")
    assert.equal(payload.planLink.sourceId, "act-1")
    assert.equal(payload.providerUrl, "")
    assert.match(payload.notes, /has not reserved/)
    assert.equal(assertTravelPlanDidNotReserve("internal_record").issued, false)
  })

  it("rejects a user id that does not match the caller and an invalid trip id", async () => {
    await assert.rejects(() => createBookingFromPlan(owner, "not-an-id", {}), (err) => err.statusCode === 400)
    await assert.rejects(
      () => createBookingFromPlan(owner, tripId, { userId: stranger, kind: "hotel", dayNumber: 1 }),
      (err) => err.statusCode === 400,
    )
    assert.equal(canEditItinerary(plannedTrip(), stranger), false)
    assert.equal(canEditItinerary({ ...plannedTrip(), ownerId: null }, owner), false)
  })

  it("rejects a missing planned item", () => {
    assert.throws(() => locatePlannedItem(plannedTrip(), { kind: "activity", dayNumber: 2, activityId: "64b0000000000000000000a1" }), (err) => err.statusCode === 404)
    assert.throws(() => locatePlannedItem(plannedTrip(), { kind: { $gt: "" }, dayNumber: 1 }), (err) => err.statusCode === 400)
  })

  it("treats a duplicate key as the same booking", () => {
    assert.equal(isDuplicateKeyError({ code: 11000 }), true)
    assert.equal(isDuplicateKeyError({ code: 50 }), false)
  })

  it("keeps the planned price when a confirmed price is recorded", () => {
    const outcome = applyRecordedOutcome(
      { plannedCost: 12000, actualBookingCost: null, status: "pending", price: 0, confirmationNumber: "", expenseId: null },
      { actualBookingCost: 11500, markConfirmed: true, confirmationNumber: "ABC123" },
    )
    assert.equal(outcome.plannedCost, 12000)
    assert.equal(outcome.actualBookingCost, 11500)
    assert.equal(outcome.price, 11500)
    assert.equal(outcome.status, "confirmed")
    assert.equal(outcome.expenseId, null)
    const diff = reconcileBookingPrice(outcome.plannedCost, outcome.actualBookingCost)
    assert.equal(diff.difference, -500)
  })

  it("leaves a missing price null", () => {
    assert.equal(moneyOrNull(null), null)
    assert.equal(moneyOrNull(""), null)
    assert.equal(reconcileBookingPrice(null, null).difference, null)
    const trip = plannedTrip()
    trip.days[0].activities[0].cost = 0
    trip.days[0].activities[0].discovery.currency = ""
    const target = locatePlannedItem(trip, { kind: "activity", dayNumber: 1, activityId: "64b0000000000000000000a1" })
    assert.equal(target.plannedCost, null)
    const payload = buildInternalBookingPayload(owner, trip, target)
    assert.equal(payload.plannedCost, undefined)
  })

  it("stores only an allowlisted provider url", () => {
    const hotel = buildInternalBookingPayload(owner, plannedTrip(), locatePlannedItem(plannedTrip(), { kind: "hotel", dayNumber: 1 }))
    assert.equal(hotel.recordKind, "provider_continuation")
    assert.equal(sanitizeBookingUrl(hotel.providerUrl) != null, true)
    assert.match(hotel.providerUrl, /^https:\/\/www\.booking\.com\//)
    const flight = buildInternalBookingPayload(owner, plannedTrip(), locatePlannedItem(plannedTrip(), { kind: "flight", dayNumber: 1, transferId: "64b0000000000000000000f1" }))
    assert.equal(flight.providerUrl, "")
    assert.equal(flight.status, "pending")
    assert.equal(flight.plannedCost, 4500)
  })

  it("shows one journey row after the planned flight becomes a booking record", () => {
    const trip = plannedTrip()
    const days = buildJourneyTimeline({
      startDate: trip.startDate,
      days: trip.days,
      bookings: [
        {
          _id: "book1",
          bookingType: "flight",
          status: "pending",
          recordKind: "internal_record",
          locationName: "LIS → OPO",
          provider: "amadeus",
          plannedCost: 4500,
          actualBookingCost: 5000,
          currency: "INR",
          planLink: { itemKey: "transfer:64b0000000000000000000f1", dayNumber: 1, kind: "flight" },
        },
      ],
    })
    const items = days.flatMap((day) => day.items)
    assert.equal(items.filter((item) => item.mode === "flight" || item.type === "flight").length, 1)
    const row = items.find((item) => item.id === "booking_book1")
    assert.equal(row.status, "pending")
    assert.equal(row.plannedCost, 4500)
    assert.equal(row.actualBookingCost, 5000)
    assert.equal(row.priceDifference, 500)
    assert.equal(row.issuedByTravelPlan, false)
  })

  it("does not put a pending internal record on the calendar", () => {
    const events = buildTripCalendarEvents(
      { _id: tripId, title: "Lisbon", days: [] },
      [{ _id: "book1", bookingType: "hotel", status: "pending", recordKind: "internal_record", provider: "google" }],
    )
    assert.equal(events.length, 0)
  })

  it("cancels a record without clearing the planned price or creating an expense", () => {
    const outcome = applyRecordedOutcome(
      { plannedCost: 12000, status: "pending", price: 0, confirmationNumber: "", expenseId: null },
      { cancel: true },
    )
    assert.equal(outcome.status, "cancelled")
    assert.equal(outcome.plannedCost, 12000)
    assert.equal(outcome.expenseId, null)
  })

  it("keeps the manual booking default status", () => {
    assert.equal(normalizeBookingStatus(undefined), "confirmed")
    assert.equal(Booking.schema.path("status").defaultValue, "confirmed")
    const indexes = Booking.schema.indexes()
    assert.equal(indexes.some((entry) => entry[0]["planLink.itemKey"] === 1 && entry[1].unique), true)
  })

  it("rejects an invalid document link before querying", async () => {
    await assert.rejects(() => linkBookingDocument(owner, "bad", "bad"), (err) => err.statusCode === 400)
  })

  it("does not issue a reservation when no booking provider is configured", () => {
    assert.equal(assertTravelPlanDidNotReserve("external_continuation").issued, false)
    assert.equal(assertTravelPlanDidNotReserve("missing").issued, false)
  })
})
