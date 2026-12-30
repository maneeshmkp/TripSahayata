import { describe, expect, it } from "vitest"
import { applyDiscoveryResponse, itemsForKind } from "./discoveryCategory"
import { discoveryStateFromSearch } from "./discoveryCatalog"
import { discoveryCacheKey, readDiscoveryCache, writeDiscoveryCache } from "./discoveryResultCache"
import { sortDiscoveryItems } from "./discoveryHome"

const manali = {
  destination: { id: "d1", type: "destination", name: "Manali, Himachal Pradesh" },
  hotel: { id: "h1", type: "hotel", name: "Himalayan Heights Manali", price: 2469, rating: 4.8 },
  restaurant: { id: "r1", type: "restaurant", name: "Cafe Manali" },
  attraction: { id: "a1", type: "attraction", name: "Hadimba Temple" },
  flight: { id: "f1", type: "flight", name: "IndiGo", price: 4500 },
  experience: { id: "e1", type: "activity", name: "Solang Valley" },
}

function panelsFor(place, rows) {
  const panels = {}
  for (const [kind, item] of Object.entries(rows)) {
    const key = discoveryCacheKey({ query: place, kind, page: 1, language: "en" })
    panels[key] = { items: [item] }
  }
  return panels
}

function visible(panels, place, kind) {
  const key = discoveryCacheKey({ query: place, kind, page: 1, language: "en" })
  return itemsForKind(panels[key]?.items || [], kind)
}

describe("discover category isolation", () => {
  const stored = panelsFor("Manali", {
    destinations: manali.destination,
    hotels: manali.hotel,
    restaurants: manali.restaurant,
    attractions: manali.attraction,
    flights: manali.flight,
    activities: manali.experience,
  })

  it("shows only the selected Manali category", () => {
    expect(visible(stored, "Manali", "destinations").map((item) => item.type)).toEqual(["destination"])
    expect(visible(stored, "Manali", "hotels").map((item) => item.name)).toEqual(["Himalayan Heights Manali"])
    expect(visible(stored, "Manali", "restaurants").map((item) => item.type)).toEqual(["restaurant"])
    expect(visible(stored, "Manali", "attractions").map((item) => item.type)).toEqual(["attraction"])
    expect(visible(stored, "Manali", "flights").map((item) => item.type)).toEqual(["flight"])
    expect(visible(stored, "Manali", "activities").map((item) => item.type)).toEqual(["activity"])
    expect(visible(stored, "Manali", "destinations").some((item) => item.type === "hotel")).toBe(false)
  })

  it("drops a destination card that was mixed into a hotel response", () => {
    const mixed = itemsForKind([manali.destination, manali.hotel], "hotels")
    expect(mixed).toEqual([manali.hotel])
  })

  it("keeps Srinagar separate from Manali", () => {
    const srinagar = panelsFor("Srinagar", { hotels: { id: "s1", type: "hotel", name: "Dal View" } })
    expect(visible(srinagar, "Srinagar", "hotels").map((item) => item.name)).toEqual(["Dal View"])
    expect(visible(stored, "Srinagar", "hotels")).toEqual([])
    expect(visible(srinagar, "Manali", "hotels")).toEqual([])
  })

  it("ignores a slow response after the category has changed", () => {
    const hotelsKey = discoveryCacheKey({ query: "Manali", kind: "hotels", page: 1, language: "en" })
    const flightsKey = discoveryCacheKey({ query: "Manali", kind: "flights", page: 1, language: "en" })
    const next = applyDiscoveryResponse(stored, {
      responseKey: hotelsKey,
      activeKey: flightsKey,
      data: { items: [manali.hotel, manali.destination] },
    })
    expect(next).toBe(stored)
    const applied = applyDiscoveryResponse(stored, {
      responseKey: flightsKey,
      activeKey: flightsKey,
      data: { items: [] },
    })
    expect(applied[flightsKey].items).toEqual([])
    expect(visible(applied, "Manali", "flights")).toEqual([])
    expect(visible(applied, "Manali", "hotels").map((item) => item.type)).toEqual(["hotel"])
  })

  it("reads the category and destination from the URL for back, forward, and refresh", () => {
    const destinations = discoveryStateFromSearch(new URLSearchParams("kind=destinations&destination=Manali"))
    const hotels = discoveryStateFromSearch(new URLSearchParams("kind=hotels&destination=Manali"))
    const back = discoveryStateFromSearch(new URLSearchParams("kind=destinations&destination=Manali"))
    const srinagar = discoveryStateFromSearch(new URLSearchParams("kind=restaurants&destination=Srinagar"))
    expect(destinations).toEqual({ query: "Manali", kind: "destinations", stay: "" })
    expect(hotels).toEqual({ query: "Manali", kind: "hotels", stay: "" })
    expect(back).toEqual(destinations)
    expect(srinagar).toEqual({ query: "Srinagar", kind: "restaurants", stay: "" })
    expect(discoveryStateFromSearch(new URLSearchParams("kind=nope&destination=Manali")).kind).toBe("destinations")
  })

  it("does not reuse a cached category for a different search and still sorts the active list", () => {
    const cache = new Map()
    const hotelsKey = discoveryCacheKey({ query: "Manali", kind: "hotels", page: 1, language: "en" })
    writeDiscoveryCache(cache, hotelsKey, { items: [manali.hotel] }, 1_000)
    expect(readDiscoveryCache(cache, hotelsKey, 2_000)).toEqual({ items: [manali.hotel] })
    expect(readDiscoveryCache(cache, discoveryCacheKey({ query: "Manali", kind: "flights", page: 1, language: "en" }), 2_000)).toBeNull()
    expect(readDiscoveryCache(cache, discoveryCacheKey({ query: "Srinagar", kind: "hotels", page: 1, language: "en" }), 2_000)).toBeNull()
    const sorted = sortDiscoveryItems(
      [
        { id: "a", type: "hotel", name: "A", price: 3000 },
        { id: "b", type: "hotel", name: "B", price: 1000 },
      ],
      "price",
    )
    expect(itemsForKind(sorted, "hotels").map((item) => item.name)).toEqual(["B", "A"])
  })
})
