import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { aggregateHotelStays, describeHotelStays, readHotelStays } from "../services/aiAgent/hotelStays.js"
import { compactTripContext } from "../services/aiAgent/tripContext.js"
import { bookingReplacement, hotelOperations, tripHotel } from "../services/aiAgent/alternativeSearch.js"
import { resolveAgainstSet } from "../services/aiAgent/candidateFollowUp.js"

function day(dayNumber, hotel) {
  return { dayNumber, hotel }
}

function goa(name = "Goa Central Hotel", extra = {}) {
  return { name, location: "Goa, India", plannedCost: 4500, currency: "INR", ...extra }
}

function context(days, { startDate = "2026-11-10", totalDays = days.length } = {}) {
  return compactTripContext({
    itinerary: {
      _id: "6a41e93306e3c4bb2ce9fbec",
      destination: "Goa, India",
      startDate,
      totalDays,
      budget: { max: 20000, currency: "INR" },
      days,
    },
  })
}

describe("hotel stay presentation", () => {
  it("collapses the same hotel on consecutive days into one stay", () => {
    const read = readHotelStays(context([1, 2, 3, 4].map((n) => day(n, goa()))))
    assert.equal(read.stays.length, 1)
    assert.equal(read.stays[0].hotelName, "Goa Central Hotel")
    assert.equal(read.stays[0].startDay, 1)
    assert.equal(read.stays[0].endDay, 4)
    assert.equal(read.stays[0].plannedCost, 4500)
    assert.match(read.reply, /Your planned hotel is Goa Central Hotel in Goa, India, for your 4-day trip/)
    assert.match(read.reply, /Nov 10/)
    assert.match(read.reply, /Nov 13/)
    assert.doesNotMatch(read.reply, /Day 1: Goa Central Hotel/)
    assert.doesNotMatch(read.reply, /Day 2:/)
  })

  it("keeps two different consecutive hotels as two stays", () => {
    const read = readHotelStays(
      context([
        day(1, goa("Hotel A")),
        day(2, goa("Hotel A")),
        day(3, goa("Hotel B")),
        day(4, goa("Hotel B")),
      ]),
    )
    assert.equal(read.stays.length, 2)
    assert.deepEqual(
      read.stays.map((stay) => [stay.hotelName, stay.startDay, stay.endDay]),
      [
        ["Hotel A", 1, 2],
        ["Hotel B", 3, 4],
      ],
    )
    assert.match(read.reply, /two hotel stays/)
    assert.match(read.reply, /Nov 10–Nov 11: Hotel A/)
    assert.match(read.reply, /Nov 12–Nov 13: Hotel B/)
  })

  it("does not merge the same hotel when another stay is in between", () => {
    const { stays } = aggregateHotelStays([
      day(1, goa("Hotel A")),
      day(2, goa("Hotel B")),
      day(3, goa("Hotel A")),
    ])
    assert.equal(stays.length, 3)
    assert.deepEqual(
      stays.map((stay) => stay.hotelName),
      ["Hotel A", "Hotel B", "Hotel A"],
    )
  })

  it("says when no hotel is planned", () => {
    const read = readHotelStays(context([day(1, null), day(2, null)], { totalDays: 4 }))
    assert.deepEqual(read.stays, [])
    assert.equal(read.reply, "This trip doesn't have a planned hotel yet.")
    assert.doesNotMatch(read.reply, /which city|check-in/i)
  })

  it("falls back when a hotel record has no name", () => {
    const aggregated = aggregateHotelStays([day(1, { location: "Goa, India", plannedCost: 1000 })])
    assert.equal(aggregated.stays.length, 0)
    assert.equal(aggregated.incomplete, true)
    assert.equal(describeHotelStays(aggregated), "I couldn't determine a complete hotel stay from the current itinerary.")
  })

  it("does not merge the same hotel when stay metadata differs", () => {
    const { stays } = aggregateHotelStays(
      [1, 2, 3, 4].map((n) =>
        day(n, goa("Goa Central Hotel", n > 2 ? { discovery: { source: "amadeus", sourceId: "other-stay" } } : { discovery: { source: "amadeus", sourceId: "stay-1" } })),
      ),
    )
    assert.equal(stays.length, 2)
    assert.equal(stays[0].endDay, 2)
    assert.equal(stays[1].startDay, 3)
  })

  it("still exposes the structured current hotel used by cheaper search", () => {
    const ctx = context([1, 2, 3, 4].map((n) => day(n, goa())))
    const current = tripHotel(ctx, 1)
    assert.equal(current.name, "Goa Central Hotel")
    assert.equal(current.dayNumber, 1)
    assert.equal(current.price, 4500)
    assert.equal(current.currency, "INR")
    assert.equal(current.location.name, "Goa, India")
    const ops = hotelOperations(current.dayNumber, { name: "Other", price: 3000, currency: "INR", source: "amadeus", sourceId: "h2" })
    assert.equal(ops[0].action, "replace_hotel")
    assert.equal(ops[0].dayNumber, 1)
    assert.equal(ops[0].hotel.name, "Other")
  })

  it("leaves confirmed and pending hotel booking decisions unchanged", () => {
    assert.deepEqual(bookingReplacement([{ bookingType: "hotel", status: "confirmed" }], "hotel"), { allowed: false, status: "confirmed" })
    assert.deepEqual(bookingReplacement([{ bookingType: "hotel", status: "completed" }], "hotel"), { allowed: false, status: "completed" })
    assert.equal(bookingReplacement([{ bookingType: "hotel", status: "pending" }], "hotel").allowed, true)
    assert.equal(bookingReplacement([{ bookingType: "hotel", status: "pending" }], "hotel").needsConfirmation, true)
    assert.equal(bookingReplacement([{ bookingType: "hotel", status: "cancelled" }], "hotel").allowed, true)
  })

  it("still resolves a candidate replacement without using the stay sentence", () => {
    const set = {
      candidateSetId: "s",
      targetType: "hotel",
      dayNumber: 1,
      current: { name: "Goa Central Hotel", price: 4500, currency: "INR" },
      selectedPosition: 2,
      candidates: [
        { position: 1, name: "A", price: 4000, currency: "INR" },
        { position: 2, name: "B", price: 3000, currency: "INR" },
      ],
    }
    assert.equal(resolveAgainstSet("Replace my hotel with it", set).action, "preview")
    assert.equal(resolveAgainstSet("the second one", set).candidate.name, "B")
  })
})
