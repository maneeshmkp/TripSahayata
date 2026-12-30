import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import Day from "../models/Day.js"
import { providerStayRating } from "../services/discovery/planDiscovery.js"
import { buildReplacementHotel } from "../services/copilot/itineraryMutations.js"

const scheduleService = readFileSync(new URL("../services/trips/scheduleService.js", import.meta.url), "utf8")

describe("lodging rating", () => {
  it("does not default a new day rating, and a new schedule day does not store one", () => {
    const rating = Day.schema.path("hotel.rating")
    assert.equal(rating.options.default, undefined)
    assert.equal(rating.options.min, 1)
    assert.equal(rating.options.max, 5)
    const createDay = scheduleService.slice(scheduleService.indexOf("async createDay"), scheduleService.indexOf("async updateDay"))
    assert.equal(createDay.includes("rating"), false)
  })

  it("keeps a provider rating and does not inherit an unrated stay's old number", () => {
    const unverified = { name: "typed lodging", rating: 4 }
    const previous = {
      name: "Old stay",
      rating: 4.2,
      discovery: { source: "serpapi", sourceId: "old-stay" },
    }
    assert.equal(providerStayRating({ source: "serpapi", sourceId: "new-stay", rating: 4.6 }, unverified), 4.6)
    assert.equal(providerStayRating({ source: "serpapi", sourceId: "new-stay" }, unverified), null)
    assert.equal(providerStayRating({ source: "serpapi", sourceId: "new-stay" }, previous), null)
    assert.equal(
      providerStayRating({ source: "serpapi", sourceId: "old-stay" }, previous),
      4.2,
    )
  })

  it("does not copy the previous hotel rating onto a replacement that has none", () => {
    const current = {
      name: "typed lodging",
      location: "typed area",
      rating: 4,
      discovery: { source: "serpapi", sourceId: "old-stay" },
    }
    const replaced = buildReplacementHotel(current, { name: "New stay", location: "New area" }, "Jaipur")
    assert.equal(replaced.name, "New stay")
    assert.equal(replaced.rating, undefined)
    assert.equal(replaced.discovery, undefined)

    const rated = buildReplacementHotel(
      current,
      { name: "Provider stay", rating: 4.6, discovery: { source: "serpapi", sourceId: "provider-stay" } },
      "Jaipur",
    )
    assert.equal(rated.rating, 4.6)
    assert.equal(rated.discovery.sourceId, "provider-stay")
  })
})
