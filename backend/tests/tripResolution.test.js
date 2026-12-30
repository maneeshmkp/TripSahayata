import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { parseAgentIntent } from "../services/aiAgent/agentIntent.js"
import { hotelTargetForDays, selectCheaperHotelDays } from "../services/aiAgent/hotelStays.js"
import { bookingReplacement, collectAlternatives, hotelStayOperations, tripHotel } from "../services/aiAgent/alternativeSearch.js"
import { compactTripContext } from "../services/aiAgent/tripContext.js"
import { findItineraryDocument, resolveAgentTripAccess } from "../utils/itineraryVisibility.js"

const viewer = { _id: "69d482f870d9c337708bf9b0" }
const tenantId = "6a571e92c438de9680d23dfe"
const jammuId = "69d88839b2d31519357a4b00"

function hotel(name, sourceId) {
  return { name, location: "Kashmir, India", plannedCost: 5000, currency: "INR", discovery: { source: "catalog", sourceId, provider: "catalog" } }
}

function multiStayContext() {
  return compactTripContext({
    itinerary: {
      _id: jammuId,
      destination: "Jammu, Katra, Srinagar, Kashmir, India",
      startDate: "2026-11-10",
      totalDays: 6,
      budget: { max: 40000, currency: "INR" },
      days: [
        { dayNumber: 1, hotel: hotel("Hotel A", "stay-a"), activities: [] },
        { dayNumber: 2, hotel: hotel("Hotel A", "stay-a"), activities: [] },
        { dayNumber: 3, hotel: hotel("Hotel B", "stay-b"), activities: [] },
        { dayNumber: 4, hotel: hotel("Hotel B", "stay-b"), activities: [] },
        { dayNumber: 5, hotel: hotel("Hotel A", "stay-a-later"), activities: [] },
        { dayNumber: 6, hotel: hotel("Hotel A", "stay-a-later"), activities: [] },
      ],
    },
  })
}

describe("trip resolution and day-specific hotels", () => {
  it("rejects a malformed itinerary id before querying", async () => {
    const found = await findItineraryDocument("not-a-trip")
    assert.equal(found.status, "invalid")
    assert.equal(resolveAgentTripAccess(found, viewer, tenantId).statusCode, 400)
  })

  it("uses the itinerary page access rules for a catalog trip and a private trip", () => {
    const catalog = resolveAgentTripAccess({
      status: "found",
      itinerary: { _id: jammuId, createdBy: "System", ownerId: null, tenantId: null, isRecommended: false, collaborators: [] },
    }, viewer, tenantId)
    assert.equal(catalog.statusCode, 200)
    assert.equal(catalog.access, "view")

    const owned = resolveAgentTripAccess({
      status: "found",
      itinerary: { _id: "6a41e93306e3c4bb2ce9fbec", createdBy: "System", ownerId: viewer._id, tenantId, collaborators: [] },
    }, viewer, tenantId)
    assert.equal(owned.access, "edit")

    const stranger = resolveAgentTripAccess({
      status: "found",
      itinerary: {
        createdBy: "User",
        ownerId: "64b000000000000000000099",
        tenantId: "64b000000000000000000088",
        isRecommended: false,
        collaborators: [],
      },
    }, viewer, tenantId)
    assert.equal(stranger.statusCode, 403)
    assert.equal(stranger.message, "Not authorized for this trip")
    assert.equal(resolveAgentTripAccess({ status: "missing" }, viewer, tenantId).statusCode, 404)
  })

  it("reads destination, budget, and the hotel for a requested day range", () => {
    const destination = parseAgentIntent("What is my destination?")
    const budget = parseAgentIntent("What is my trip budget?")
    const hotelRead = parseAgentIntent("What hotel is currently planned for this trip?")
    const days = parseAgentIntent("What hotel is planned for days 3 and 4?")
    assert.equal(destination.name, "get_destination")
    assert.equal(budget.name, "get_budget")
    assert.equal(hotelRead.name, "get_hotel")
    assert.equal(hotelRead.dayNumber, null)
    assert.equal(days.name, "get_hotel")
    assert.equal(days.dayNumber, 3)
    assert.equal(days.dayEnd, 4)
    const context = multiStayContext()
    const targeted = hotelTargetForDays(context, 3, 4)
    assert.equal(targeted.kind, "stay")
    assert.equal(targeted.stay.hotelName, "Hotel B")
    assert.deepEqual(targeted.dayNumbers, [3, 4])
  })

  it("targets days 3–4 and keeps a later repeat of the same hotel separate", () => {
    const context = multiStayContext()
    const request = parseAgentIntent("Find a cheaper hotel for days 3 and 4.")
    assert.equal(request.name, "find_cheaper_hotel")
    const selected = selectCheaperHotelDays(context, request.dayNumber, request.dayEnd)
    assert.equal(selected.stay.hotelName, "Hotel B")
    assert.deepEqual(selected.dayNumbers, [3, 4])
    const current = tripHotel(context, selected.anchorDay)
    assert.equal(current.name, "Hotel B")
    assert.equal(current.price, 5000)
    const whole = selectCheaperHotelDays(context, null, null)
    assert.equal(whole.stay.hotelName, "Hotel A")
    assert.deepEqual(whole.dayNumbers, [1, 2])
    const later = selectCheaperHotelDays(context, 5, 6)
    assert.equal(later.stay.hotelName, "Hotel A")
    assert.deepEqual(later.dayNumbers, [5, 6])
    assert.notEqual(later.stay.startDay, whole.stay.startDay)
    const ops = hotelStayOperations(selected.dayNumbers, { name: "Other", price: 3000, currency: "INR", source: "amadeus", sourceId: "h2" })
    assert.deepEqual(ops.map((operation) => operation.dayNumber), [3, 4])
    assert.equal(ops.every((operation) => operation.action === "replace_hotel"), true)
  })

  it("does not invent a hotel when the requested days have none", () => {
    const context = multiStayContext()
    context.days[2].hotel = null
    context.days[3].hotel = null
    const targeted = hotelTargetForDays(context, 3, 4)
    assert.equal(targeted.kind, "missing")
    assert.match(targeted.reply, /Days 3–4 don't have a planned hotel yet/)
    const split = hotelTargetForDays(multiStayContext(), 2, 3)
    assert.equal(split.kind, "ambiguous")
    assert.match(split.reply, /more than one hotel stay/)
    assert.match(split.reply, /Hotel A/)
    assert.match(split.reply, /Hotel B/)
  })

  it("keeps discovery timeout, empty results, and confirmed booking protection", async () => {
    const timeout = await collectAlternatives({
      current: { name: "Hotel B", price: 5000, currency: "INR" },
      mode: "cheaper",
      search: async () => {
        const err = new Error("timeout")
        err.statusCode = 504
        throw err
      },
    })
    assert.equal(timeout.reason, "timeout")
    assert.match(timeout.message, /timed out/)
    const empty = await collectAlternatives({
      current: { name: "Hotel B", price: 5000, currency: "INR" },
      mode: "cheaper",
      search: async () => ({ items: [] }),
    })
    assert.equal(empty.candidates.length, 0)
    assert.match(empty.message, /couldn't find an option with a lower provider-reported price/)
    assert.equal(bookingReplacement([{ bookingType: "hotel", status: "confirmed" }], "hotel").allowed, false)
    assert.equal(bookingReplacement([{ bookingType: "hotel", status: "pending" }], "hotel").needsConfirmation, true)
  })
})
