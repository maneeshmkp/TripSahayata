import { describe, expect, it } from "vitest"
import { resolveCopilotItineraryId, tripIdFromPath } from "./copilotTrip"

describe("copilot trip route", () => {
  it("reads the itinerary id from the trip page and ignores other routes", () => {
    expect(tripIdFromPath("/itineraries/6a41e93306e3c4bb2ce9fbec")).toBe("6a41e93306e3c4bb2ce9fbec")
    expect(tripIdFromPath("/itineraries/6a41e93306e3c4bb2ce9fbec/journey")).toBe("6a41e93306e3c4bb2ce9fbec")
    expect(tripIdFromPath("/chat")).toBe("")
    expect(tripIdFromPath("/premium")).toBe("")
  })

  it("uses the itinerary in the URL when an older copilot trip is still selected", () => {
    expect(resolveCopilotItineraryId({
      pathname: "/itineraries/69d88839b2d31519357a4b00",
      propId: "6a41e93306e3c4bb2ce9fbec",
      contextId: "6a41e93306e3c4bb2ce9fbec",
    })).toBe("69d88839b2d31519357a4b00")
  })
})
