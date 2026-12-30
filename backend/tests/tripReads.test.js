import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { parseAgentIntent } from "../services/aiAgent/agentIntent.js"
import { isCandidateFollowUp, resolveAgainstSet } from "../services/aiAgent/candidateFollowUp.js"
import { compactTripContext } from "../services/aiAgent/tripContext.js"
import {
  describeDestination,
  describePlannedHotel,
  describeUnplannedHotelSearch,
} from "../services/aiAgent/agentService.js"

function trip(hotel) {
  return compactTripContext({
    itinerary: {
      _id: "64b0000000000000000000aa",
      destination: "Goa",
      startDate: "2026-11-01",
      totalDays: 4,
      budget: { max: 20000, currency: "INR" },
      days: [
        {
          dayNumber: 1,
          hotel: hotel || null,
          activities: [],
        },
      ],
    },
  })
}

describe("trip-aware copilot routing", () => {
  it("reads the planned hotel, destination, and budget without a hotel search", () => {
    assert.equal(parseAgentIntent("What hotel is currently planned for this trip?").name, "get_hotel")
    assert.equal(parseAgentIntent("Does this trip have a hotel?").name, "get_hotel")
    assert.equal(parseAgentIntent("What is my destination?").name, "get_destination")
    assert.equal(parseAgentIntent("What is my trip budget?").name, "get_budget")
    assert.equal(parseAgentIntent("What hotel is currently planned for this trip?").mode, "read")
    const withHotel = trip({ name: "Beach House", location: "Calangute", plannedCost: 8000, currency: "INR" })
    assert.match(describePlannedHotel(withHotel), /Beach House/)
    assert.match(describePlannedHotel(withHotel), /8000/)
    assert.match(describePlannedHotel(trip(null)), /doesn't have a planned hotel/)
    assert.equal(describeDestination(trip(null)), "This trip is to Goa.")
  })

  it("keeps cheaper search, follow-ups, and comparison on their own paths", () => {
    assert.equal(parseAgentIntent("Find me a cheaper hotel").name, "find_cheaper_hotel")
    assert.equal(parseAgentIntent("Find me a cheaper hotel").mode, "suggest")
    assert.equal(parseAgentIntent("Find a cheaper activity").name, "find_cheaper_activity")
    assert.equal(isCandidateFollowUp("Find me a cheaper hotel"), false)
    assert.equal(isCandidateFollowUp("the second one"), true)
    assert.equal(isCandidateFollowUp("How much cheaper is it?"), true)
    assert.equal(isCandidateFollowUp("Replace my hotel with it"), true)
    const set = {
      candidateSetId: "s",
      targetType: "hotel",
      dayNumber: 1,
      current: { name: "Beach House", price: 8000, currency: "INR" },
      selectedPosition: 2,
      candidates: [
        { position: 1, name: "A", price: 7000, currency: "INR" },
        { position: 2, name: "B", price: 6000, currency: "INR" },
      ],
    }
    assert.equal(resolveAgainstSet("the second one", set).candidate.position, 2)
    assert.equal(resolveAgainstSet("How much cheaper is it?", set).action, "compare")
    assert.equal(resolveAgainstSet("Replace my hotel with it", set).action, "preview")
  })

  it("uses the trip destination when no hotel is planned", () => {
    const reply = describeUnplannedHotelSearch({
      destination: "Goa",
      startDate: "2026-11-01",
      totalDays: 4,
      items: [{ name: "Sample Stay", price: 4500, currency: "INR" }],
    })
    assert.match(reply, /doesn't have a planned hotel/)
    assert.match(reply, /Goa/)
    assert.match(reply, /2026-11-01/)
    assert.match(reply, /INR 4500/)
    assert.doesNotMatch(reply, /which city/i)
    const empty = describeUnplannedHotelSearch({ destination: "Goa", items: [], warning: "Discovery is unavailable." })
    assert.match(empty, /Discovery is unavailable/)
  })
})
