import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  buildTemplateItinerary,
  normalizeGeneratedItinerary,
} from "../utils/aiItineraryNormalizer.js"

function activityNames(itinerary) {
  return itinerary.days.flatMap((day) => day.activities.map((activity) => activity.name))
}

function assertLength(nights) {
  const itinerary = normalizeGeneratedItinerary(
    { destination: "Kanpur", days: [] },
    { numberOfNights: nights, destination: "Kanpur", travelStyle: "solo", budget: { min: 50, max: 100, currency: "USD" } },
  )
  assert.equal(itinerary.numberOfNights, nights)
  assert.equal(itinerary.totalDays, nights + 1)
  assert.equal(itinerary.days.length, nights + 1)
  assert.equal(itinerary.days.at(-1).dayLabel, "Departure")
  assert.equal(itinerary.budget.min, 50)
  assert.equal(itinerary.budget.max, 100)
  return itinerary
}

describe("itinerary duration", () => {
  it("uses nights + 1 days for 1, 2, 3, and 5 nights", () => {
    for (const nights of [1, 2, 3, 5]) assertLength(nights)
  })

  it("trims an AI itinerary that returns too many days and keeps the selected nights", () => {
    const days = Array.from({ length: 8 }, (_, index) => ({
      dayLabel: `Sightseeing ${index + 1}`,
      activities: [{ name: `Stop ${index + 1}`, description: "From the model", time: "10:00", location: "Kanpur", category: "sightseeing", cost: 0 }],
    }))
    const itinerary = normalizeGeneratedItinerary(
      { destination: "Kanpur", numberOfNights: 8, days },
      { numberOfNights: 2, destination: "Kanpur", budget: { min: 50, max: 100, currency: "USD" } },
    )
    assert.equal(itinerary.numberOfNights, 2)
    assert.equal(itinerary.totalDays, 3)
    assert.equal(itinerary.days.length, 3)
    assert.deepEqual(activityNames(itinerary).slice(0, 2), ["Stop 1", "Stop 2"])
    assert.equal(itinerary.days[2].dayLabel, "Departure")
    assert.equal(activityNames(itinerary).filter((name) => name === "Stop 8").length, 0)
    assert.equal(itinerary.highlights.some((item) => /top experiences/i.test(item)), false)
    assert.equal(itinerary.bestTimeToVisit, "")
    assert.match(itinerary.description, /suggestions to verify/i)
  })

  it("pads a short AI itinerary without copying or inventing destination stops", () => {
    const itinerary = normalizeGeneratedItinerary(
      {
        destination: "Kanpur",
        numberOfNights: 2,
        days: [{
          dayLabel: "Old town",
          activities: [{ name: "Kanpur fort walk", description: "Model stop", time: "10:00", location: "Kanpur", category: "sightseeing", cost: 0 }],
        }],
      },
      { numberOfNights: 2, destination: "Kanpur" },
    )
    assert.equal(itinerary.days.length, 3)
    assert.equal(itinerary.totalDays, 3)
    const names = activityNames(itinerary)
    assert.equal(names.filter((name) => name === "Kanpur fort walk").length, 1)
    assert.equal(names.filter((name) => /explore kanpur/i.test(name)).length, 0)
    assert.equal(itinerary.days[1].activities[0].name, "Open time")
    assert.equal(itinerary.days[2].activities[0].name, "Check out and depart")
    assert.equal(itinerary.days.every((day) => day.hotel.rating == null), true)
  })

  it("keeps a provider lodging rating and drops a rating with no provider source", () => {
    const itinerary = normalizeGeneratedItinerary(
      {
        destination: "Jaipur",
        days: [
          {
            hotel: {
              name: "Provider stay",
              location: "Jaipur",
              rating: 4.6,
              discovery: { source: "serpapi", sourceId: "provider-stay" },
            },
            activities: [{ name: "Arrival", location: "Jaipur" }],
          },
          {
            hotel: { name: "Typed lodging", location: "Jaipur", rating: 4 },
            activities: [{ name: "Open time", location: "Jaipur" }],
          },
        ],
      },
      { numberOfNights: 1, destination: "Jaipur" },
    )
    assert.equal(itinerary.days[0].hotel.rating, 4.6)
    assert.equal(itinerary.days[0].hotel.discovery.sourceId, "provider-stay")
    assert.equal(itinerary.days[1].hotel.rating, undefined)
  })

  it("keeps a supplied season and does not invent highlights", () => {
    const kept = normalizeGeneratedItinerary(
      { destination: "Jaipur", bestTimeToVisit: "November", highlights: ["Old city"], days: [] },
      { numberOfNights: 2, destination: "Jaipur" },
    )
    assert.equal(kept.bestTimeToVisit, "November")
    assert.deepEqual(kept.highlights, ["Old city"])
    assert.equal(kept.days.length, 3)
    assert.equal(kept.days[1].activities[0].name, "Open time")
  })

  it("builds a template with the same night and day counts", () => {
    for (const nights of [1, 2, 3, 5]) {
      const template = buildTemplateItinerary({
        destination: "Kanpur",
        numberOfNights: nights,
        travelStyle: "solo",
        interests: ["temples", "food & street eats"],
        budget: { min: 50, max: 100, currency: "USD" },
      })
      const normalized = normalizeGeneratedItinerary(template, {
        numberOfNights: nights,
        destination: "Kanpur",
        travelStyle: "solo",
        budget: { min: 50, max: 100, currency: "USD" },
      })
      assert.equal(template.totalDays, nights + 1)
      assert.equal(template.days.length, nights + 1)
      assert.equal(normalized.days.length, template.days.length)
      assert.equal(normalized.totalDays, normalized.days.length)
      assert.equal(normalized.numberOfNights, nights)
      assert.equal(normalized.days.at(-1).dayLabel, "Departure")
      const names = activityNames(normalized)
      const content = names.filter((name) => name !== "Open time" && name !== "Check out and depart")
      assert.equal(new Set(content).size, content.length)
      assert.equal(names.filter((name) => name === "Check out and depart").length, 1)
      assert.equal(names.filter((name) => name === "Local lunch" || name === "Sunset viewpoint" || /block$/i.test(name)).length, 0)
      assert.match(template.description, /template outline/i)
      assert.match(template.description, /not an AI-generated/i)
      assert.equal(template.days.some((day) => /hotel$/i.test(day.hotel?.name || "")), false)
      assert.equal(template.days.every((day) => day.hotel.rating == null), true)
      assert.equal(normalized.days.every((day) => day.hotel.rating == null), true)
      if (nights >= 2) assert.equal(names.includes("Choose a nearby temple"), true)
    }
  })
})
