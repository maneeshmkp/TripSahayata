import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { buildJourneyTimeline } from "../services/trips/journeyTimeline.js"
import { composeJourneyView, getTripJourney, journeyAccessStatus } from "../services/trips/journeyService.js"

const owner = "64b000000000000000000001"
const stranger = "64b000000000000000000002"
const start = new Date(2026, 5, 1)

function trip(overrides = {}) {
  return {
    _id: "64b0000000000000000000aa",
    title: "Lisbon week",
    destination: "Lisbon",
    startDate: start,
    totalDays: 2,
    ownerId: owner,
    budget: { max: 200, currency: "USD" },
    totalBudget: 200,
    days: [],
    ...overrides,
  }
}

describe("journey authorization", () => {
  it("hides a missing trip", () => {
    assert.equal(journeyAccessStatus(null, owner), 404)
  })

  it("rejects a user who does not own the trip", () => {
    assert.equal(journeyAccessStatus(trip(), stranger), 403)
  })

  it("allows the owner and a collaborator", () => {
    assert.equal(journeyAccessStatus(trip(), owner), 200)
    assert.equal(
      journeyAccessStatus(trip({ collaborators: [{ userId: stranger }] }), stranger),
      200,
    )
  })

  it("rejects an invalid trip id before querying", async () => {
    await assert.rejects(() => getTripJourney(owner, "not-an-id"), (err) => {
      assert.equal(err.statusCode, 400)
      return true
    })
  })
})

describe("journey timeline", () => {
  it("returns an empty trip without throwing", () => {
    const view = composeJourneyView(trip(), {})
    assert.equal(view.trip.destination, "Lisbon")
    assert.equal(view.summary.plannedActivities, 0)
    assert.equal(view.summary.bookings, 0)
    assert.equal(view.expenses.total, 0)
    assert.deepEqual(view.documents, [])
    assert.deepEqual(view.alerts, [])
  })

  it("places activities, meals, and bookings in chronological order", () => {
    const days = buildJourneyTimeline({
      startDate: start,
      days: [
        {
          _id: "day1",
          dayNumber: 1,
          hotel: { name: "Riverside", location: "Alfama", checkIn: "18:30" },
          meals: [{ type: "breakfast", restaurant: "Cafe", time: "08:00" }],
          activities: [
            {
              _id: "act1",
              name: "Museum",
              time: "10:00",
              location: "Belem",
              category: "sightseeing",
            },
          ],
          transfers: [],
        },
      ],
      bookings: [
        {
          _id: "train1",
          bookingType: "train",
          locationName: "Lisbon to Sintra",
          departureDate: new Date(2026, 5, 1, 15, 0, 0),
          status: "confirmed",
        },
      ],
    })

    const titles = days[0].items.map((item) => item.title)
    assert.deepEqual(titles, ["Cafe", "Museum", "Lisbon to Sintra", "Riverside"])
    assert.equal(days[0].items[1].type, "activity")
    assert.equal(days[0].items[2].source, "booking")
    assert.equal(days[0].items[2].id, "booking_train1")
  })

  it("does not duplicate a booking that is also linked on the calendar or repeated", () => {
    const days = buildJourneyTimeline({
      startDate: start,
      days: [
        {
          _id: "day1",
          dayNumber: 1,
          hotel: { name: "Riverside", location: "Alfama", checkIn: "18:30" },
          meals: [],
          activities: [
            {
              _id: "act1",
              name: "Museum",
              time: "10:00",
              location: "Belem",
              category: "sightseeing",
            },
          ],
          transfers: [],
        },
      ],
      bookings: [
        {
          _id: "hotel1",
          bookingType: "hotel",
          locationName: "Riverside",
          checkIn: new Date(2026, 5, 1, 18, 30, 0),
          status: "confirmed",
        },
        {
          _id: "hotel1",
          bookingType: "hotel",
          locationName: "Riverside",
          checkIn: new Date(2026, 5, 1, 18, 30, 0),
          status: "confirmed",
        },
        {
          _id: "actbook",
          bookingType: "activity",
          locationName: "Museum",
          eventDate: new Date(2026, 5, 1, 10, 0, 0),
          status: "confirmed",
        },
      ],
      calendarLinks: [
        { sourceType: "booking", sourceId: "hotel1" },
        { sourceType: "activity", sourceId: "act1" },
      ],
    })

    const ids = days.flatMap((day) => day.items.map((item) => item.id))
    assert.equal(ids.filter((id) => id === "booking_hotel1").length, 1)
    assert.equal(ids.includes("hotel_day1"), false)
    assert.equal(ids.includes("activity_act1"), false)
    assert.equal(ids.includes("booking_actbook"), true)
    const hotel = days.flatMap((day) => day.items).find((item) => item.id === "booking_hotel1")
    assert.equal(hotel.calendarLinked, true)
  })

  it("includes expenses and survives missing optional sections", () => {
    const view = composeJourneyView(trip({ days: undefined, budget: { max: 100, currency: "EUR" } }), {
      expenses: [
        {
          _id: "exp1",
          category: "food",
          description: "Lunch",
          amount: 25,
          currency: "EUR",
          dayNumber: 1,
          spentAt: new Date(2026, 5, 1),
        },
      ],
    })

    assert.equal(view.expenses.total, 25)
    assert.equal(view.expenses.budget, 100)
    assert.equal(view.expenses.remaining, 75)
    assert.equal(view.expenses.currency, "EUR")
    assert.equal(view.expenses.categoryTotals.food, 25)
    assert.equal(view.expenses.items[0].dayNumber, 1)
    assert.equal(view.summary.expenses, 1)
    assert.equal(view.summary.documents, 0)
    assert.equal(view.calendar.linkedCount, 0)
    assert.ok(Array.isArray(view.days))
  })

  it("counts planned activities on a trip that has them", () => {
    const view = composeJourneyView(
      trip({
        days: [
          {
            _id: "day1",
            dayNumber: 1,
            hotel: { name: "Stay", location: "Center" },
            activities: [
              { _id: "a1", name: "Walk", time: "09:00", location: "Center", category: "sightseeing" },
              { _id: "a2", name: "Skip", time: "11:00", location: "Center", category: "sightseeing", skipped: true },
            ],
          },
        ],
      }),
      {
        bookings: [
          {
            _id: "b1",
            bookingType: "bus",
            provider: "Rede Expressos",
            departureDate: new Date(2026, 5, 1, 13, 0, 0),
            status: "confirmed",
          },
        ],
      },
    )

    assert.equal(view.summary.plannedActivities, 1)
    assert.equal(view.summary.bookings, 1)
    assert.equal(view.bookings[0].type, "bus")
  })
})
