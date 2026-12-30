import { afterEach, describe, it } from "node:test"
import assert from "node:assert/strict"
import Booking from "../models/Booking.js"
import Itinerary from "../models/Itinerary.js"
import { applyItineraryMutation } from "../services/copilot/itineraryMutations.js"

const originalFindById = Itinerary.findById
const originalBookingFind = Booking.find

afterEach(() => {
  Itinerary.findById = originalFindById
  Booking.find = originalBookingFind
})

describe("itinerary mutation authorization", () => {
  it("rejects users without edit access before loading bookings", async () => {
    const itinerary = {
      _id: "trip-1",
      ownerId: "owner-1",
      collaborators: [],
      days: [],
    }
    let bookingLookup = false
    Itinerary.findById = () => ({
      populate: async () => itinerary,
    })
    Booking.find = () => {
      bookingLookup = true
      throw new Error("Booking lookup should not run")
    }

    await assert.rejects(
      applyItineraryMutation("trip-1", { action: "remove_activity" }, { userId: "stranger" }),
      /Not authorized to modify this itinerary/,
    )
    assert.equal(bookingLookup, false)
  })
})
