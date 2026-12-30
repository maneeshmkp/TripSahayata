import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { buildJourneyTimeline } from "../services/trips/journeyTimeline.js"
import {
  addDiscoveryToTrip,
  findPlannedDuplicate,
  normalizePlanItem,
  tripPlanAccess,
} from "../services/discovery/planDiscovery.js"
import { normalizeSavedItem, paginateSaved } from "../services/discovery/savedDiscoveryService.js"
import { canEditItinerary } from "../utils/itineraryAccess.js"

const owner = "64b000000000000000000001"
const stranger = "64b000000000000000000002"

function planInput(overrides = {}) {
  return {
    type: "activity",
    dayNumber: 1,
    item: {
      name: "Museum",
      source: "serpapi",
      sourceId: "place-1",
      price: 20,
      currency: "EUR",
      bookingUrl: "https://example.com/museum",
      ...overrides.item,
    },
    ...overrides,
    item: { name: "Museum", source: "serpapi", sourceId: "place-1", ...overrides.item },
  }
}

describe("discovery planning", () => {
  it("rejects an unauthorized editor and a missing trip", () => {
    const trip = { ownerId: owner, collaborators: [] }
    assert.equal(tripPlanAccess(trip, stranger), 403)
    assert.equal(canEditItinerary(trip, stranger), false)
    assert.equal(tripPlanAccess(trip, owner), 200)
    assert.equal(tripPlanAccess(null, owner), 404)
  })

  it("rejects an invalid trip id before querying", async () => {
    await assert.rejects(() => addDiscoveryToTrip(owner, "not-an-id", planInput()), (err) => err.statusCode === 400)
  })

  it("keeps provider metadata and drops a non-https link", () => {
    const plan = normalizePlanItem(planInput({ item: { bookingUrl: "http://evil.example/x", price: null } }))
    assert.equal(plan.item.source, "serpapi")
    assert.equal(plan.item.sourceId, "place-1")
    assert.equal(plan.item.url, "")
    assert.equal(plan.item.price, null)
  })

  it("detects a duplicate activity and allows an intentional second add to be requested", () => {
    const day = {
      activities: [{ name: "Museum", discovery: { source: "serpapi", sourceId: "place-1" } }],
      transfers: [],
      hotel: {},
    }
    const plan = normalizePlanItem(planInput())
    assert.ok(findPlannedDuplicate(day, plan))
    const again = normalizePlanItem(planInput({ allowDuplicate: true }))
    assert.equal(again.allowDuplicate, true)
    assert.ok(findPlannedDuplicate(day, again))
  })

  it("detects a duplicate hotel stay and a duplicate flight", () => {
    const day = {
      activities: [],
      hotel: { name: "Riverside", discovery: { source: "serpapi", sourceId: "hotel-1" } },
      transfers: [{ mode: "flight", discovery: { source: "serpapi", sourceId: "flight-1" } }],
    }
    const hotel = normalizePlanItem({
      type: "hotel",
      dayNumber: 1,
      item: { name: "Riverside", source: "serpapi", sourceId: "hotel-1" },
    })
    const flight = normalizePlanItem({
      type: "flight",
      dayNumber: 1,
      item: { name: "TP 101", source: "serpapi", sourceId: "flight-1", origin: "LIS", destination: "OPO" },
    })
    assert.equal(findPlannedDuplicate(day, hotel).name, "Riverside")
    assert.equal(findPlannedDuplicate(day, flight).mode, "flight")
  })

  it("shows the planned activity on the journey timeline", () => {
    const days = buildJourneyTimeline({
      startDate: new Date(2026, 5, 1),
      days: [
        {
          _id: "day1",
          dayNumber: 1,
          hotel: { name: "Stay", location: "Center" },
          activities: [
            {
              _id: "act1",
              name: "Museum",
              time: "10:00",
              location: "Belem",
              category: "sightseeing",
              discovery: { source: "serpapi", sourceId: "place-1" },
            },
          ],
          transfers: [
            { from: "LIS", to: "OPO", time: "08:00", mode: "flight", discovery: { source: "serpapi", sourceId: "flight-1" } },
          ],
        },
      ],
    })
    const titles = days[0].items.map((item) => item.title)
    assert.ok(titles.includes("Museum"))
    assert.ok(titles.some((title) => title.includes("LIS")))
  })

  it("rejects missing provider identity", () => {
    assert.throws(
      () => normalizePlanItem({ type: "activity", dayNumber: 1, item: { name: "Museum" } }),
      (err) => err.statusCode === 400,
    )
  })
})

describe("saved discovery", () => {
  it("stores a lightweight item and ignores an unsafe image url", () => {
    const saved = normalizeSavedItem({
      type: "hotel",
      name: "Riverside",
      source: "serpapi",
      sourceId: "hotel-1",
      image: "http://example.com/a.jpg",
      price: null,
    })
    assert.equal(saved.image, "")
    assert.equal(saved.price, undefined)
    assert.equal(saved.userId, undefined)
  })

  it("paginates and filters by type", () => {
    const page = paginateSaved({ page: 2, limit: 100, type: "flight" })
    assert.equal(page.limit, 20)
    assert.equal(page.page, 2)
    assert.equal(page.type, "flight")
    assert.equal(paginateSaved({ type: "nope" }).type, "")
  })

  it("rejects an invalid saved id shape through pagination bounds", () => {
    assert.throws(() => normalizeSavedItem({ type: "hotel", name: "A", source: "serpapi", sourceId: "" }), (err) => err.statusCode === 400)
  })
})
