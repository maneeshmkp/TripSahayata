import { describe, expect, it } from "vitest"
import { notificationPath } from "./notificationPath.js"

describe("notificationPath", () => {
  it("opens a ready trip story on that itinerary's story tab", () => {
    expect(
      notificationPath({
        type: "STORY_READY",
        title: "Your trip story is ready",
        message: "Your Jammu story was created with AI from your itinerary and memories.",
        actionUrl: "/itineraries/jammu1#story",
        trip: "jammu1",
      }),
    ).toBe("/itineraries/jammu1#story")
  })

  it("keeps the story tab when the stored link is an absolute app URL", () => {
    expect(
      notificationPath({
        type: "STORY_READY",
        actionUrl: "http://localhost:3000/itineraries/jammu1#story",
        trip: "jammu1",
      }),
    ).toBe("/itineraries/jammu1#story")
  })

  it("opens the document vault section for a saved document", () => {
    expect(
      notificationPath({
        type: "DOCUMENT_UPLOADED",
        actionUrl: "http://localhost:3000/itineraries/trip9#documents",
        trip: "trip9",
      }),
    ).toBe("/itineraries/trip9#documents")
  })

  it("opens the AI planner when a generated itinerary was not saved yet", () => {
    expect(
      notificationPath({
        type: "AI_REMINDER",
        title: "AI itinerary ready",
        actionUrl: "",
      }),
    ).toBe("/ai-itinerary")
  })

  it("falls back to the story tab when a story notification has a trip but no link", () => {
    expect(notificationPath({ type: "STORY_READY", trip: "jammu1", actionUrl: "" })).toBe(
      "/itineraries/jammu1#story",
    )
  })
})