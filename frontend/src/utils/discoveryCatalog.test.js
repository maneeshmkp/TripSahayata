import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  attractionPrefill,
  catalogCoverForDestination,
  catalogImage,
  catalogItems,
  catalogPhotoState,
  discoveryHref,
  discoveryStateFromSearch,
  filterAttractions,
  filterDestinations,
  filterStays,
  tripIdeaPrefill,
  unexpectedSharedImages,
  CATALOG_IMAGE_GAPS,
  CURATED_DESTINATIONS,
  STAY_CATEGORIES,
} from "./discoveryCatalog"

describe("curated discovery", () => {
  it("links a destination into Discover with that place selected", () => {
    expect(CURATED_DESTINATIONS.map((item) => item.name)).toEqual([
      "Manali",
      "Srinagar",
      "Jaipur",
      "Agra",
      "Goa",
      "Rishikesh",
    ])
    expect(catalogCoverForDestination("Srinagar, Kashmir, India")?.url).toBe("/discovery/srinagar-dal-lake.jpg")
    expect(catalogCoverForDestination("Manali, Himachal Pradesh")?.url).toBe("/discovery/manali-town.jpg")
    expect(catalogCoverForDestination("Jammu, Katra, Srinagar, Kashmir, India")).toBeNull()
    expect(catalogCoverForDestination("Katra")).toBeNull()
    expect(discoveryHref({ destination: "Manali", kind: "destinations" })).toBe(
      "/discover?destination=Manali&kind=destinations",
    )
    expect(discoveryHref({ destination: "Srinagar", kind: "hotels", stay: "houseboats" })).toBe(
      "/discover?destination=Srinagar&kind=hotels&stay=houseboats",
    )
    expect(discoveryStateFromSearch({ destination: "Jaipur", kind: "destinations" })).toEqual({
      query: "Jaipur",
      kind: "destinations",
      stay: "",
    })
    expect(discoveryStateFromSearch({ q: "Taj Mahal", destination: "Agra", kind: "attractions" }).query).toBe("Taj Mahal")
    expect(discoveryStateFromSearch({ kind: "not-a-kind" }).kind).toBe("destinations")
  })

  it("filters destinations and attractions by category", () => {
    expect(filterDestinations("culture").map((item) => item.name)).toEqual(["Jaipur", "Agra"])
    expect(filterAttractions({ category: "temples" }).map((item) => item.name)).toEqual(["Ganga riverbank"])
    expect(filterAttractions({ destination: "Jaipur" }).length).toBeGreaterThan(1)
    expect(filterStays("houseboats")[0].destination).toBe("Srinagar")
  })

  it("does not invent stay prices, ratings, or review counts", () => {
    for (const stay of STAY_CATEGORIES) {
      expect(stay.price).toBeUndefined()
      expect(stay.rating).toBeUndefined()
      expect(stay.reviewCount).toBeUndefined()
      expect(stay.description).toMatch(/not|only when the provider/i)
    }
  })

  it("prefills a template trip with nights equal to days minus one", () => {
    const jaipur = tripIdeaPrefill({
      title: "3-day Jaipur getaway",
      destination: "Jaipur",
      days: 3,
      highlights: ["Old city"],
    })
    expect(jaipur.numberOfNights).toBe(2)
    expect(jaipur.destination).toBe("Jaipur")
    expect(jaipur.description).toMatch(/not an AI-generated/i)
    expect(jaipur.days).toEqual([])
    const manali = tripIdeaPrefill({ title: "5-day Manali adventure", destination: "Manali", days: 5, highlights: [] })
    expect(manali.numberOfNights).toBe(4)
  })

  it("gives every card a local photograph or a documented gap, without unrelated reuse", () => {
    const items = catalogItems()
    for (const item of items) {
      const image = catalogImage(item)
      if (CATALOG_IMAGE_GAPS[item.id]) {
        expect(image).toBeNull()
        expect(item.imageFallback).toBe(CATALOG_IMAGE_GAPS[item.id])
      } else {
        expect(image?.url).toMatch(/^\/discovery\/[\w-]+\.jpg$/)
        expect(image?.alt.length).toBeGreaterThan(8)
      }
    }
    expect(unexpectedSharedImages(items)).toEqual([])
    const byId = Object.fromEntries(items.map((item) => [item.id, catalogImage(item)?.url]))
    expect(byId.agra).not.toBe(byId["taj-mahal"])
    expect(byId.jaipur).not.toBe(byId["amber-fort"])
    expect(byId.jaipur).not.toBe(byId["jaipur-3"])
    expect(byId.goa).not.toBe(byId.baga)
    expect(byId.srinagar).not.toBe(byId["dal-lake"])
    expect(byId.srinagar).not.toBe(byId.houseboats)
    expect(byId.manali).toBe(byId["manali-5"])
    expect(byId.manali).not.toBe(byId.solang)
    expect(byId["jaipur-food"]).toBe("/discovery/jaipur-food-vendor.jpg")
    expect(byId["jaipur-food"]).not.toBe(byId["jaipur-3"])
    expect(JSON.stringify(items)).not.toMatch(/images\.unsplash\.com|photo-1476514525535|photo-1469474968028|photo-1470071459604|photo-1464822759023/)
    expect(catalogImage({ image: { url: "/discovery/x.jpg", alt: "" } })).toBeNull()
    expect(catalogPhotoState(null, false)).toBe("fallback")
    expect(catalogPhotoState({ url: "/discovery/x.jpg", alt: "A place" }, false)).toBe("photo")
    expect(catalogPhotoState({ url: "/discovery/x.jpg", alt: "A place" }, true)).toBe("fallback")
    expect(STAY_CATEGORIES.find((item) => item.id === "houseboats").destination).toBe("Srinagar")
    expect(CURATED_DESTINATIONS.find((item) => item.id === "jaipur").image.alt).toMatch(/Hawa Mahal/)
  })

  it("shows a neutral photo fallback and keeps the section order", () => {
    const source = readFileSync(new URL("../components/discovery/TravelDiscoverySections.jsx", import.meta.url), "utf8")
    expect(source).toContain("Photograph not available")
    expect(source).toContain("setFailed(true)")
    expect(source).not.toContain("DestinationHeroImage")
    const home = readFileSync(new URL("../pages/Home.jsx", import.meta.url), "utf8")
    const discover = readFileSync(new URL("../pages/Discovery.jsx", import.meta.url), "utf8")
    expect(home).toContain("TravelDiscoverySections")
    expect(discover).toContain("TravelDiscoverySections")
    const destinations = source.indexOf('id="explore-destinations"')
    const attractions = source.indexOf('id="things-to-do"')
    const stays = source.indexOf('id="curated-stays"')
    const ideas = source.indexOf('id="trip-ideas"')
    expect(destinations).toBeLessThan(attractions)
    expect(attractions).toBeLessThan(stays)
    expect(stays).toBeLessThan(ideas)
  })

  it("adds an attraction as a suggestion for that destination only", () => {
    const draft = attractionPrefill({ name: "Taj Mahal", destination: "Agra" })
    expect(draft.destination).toBe("Agra")
    expect(draft.highlights).toEqual(["Taj Mahal"])
    expect(draft.description).toMatch(/not a booked stop/i)
    expect(draft.price).toBeUndefined()
  })
})
