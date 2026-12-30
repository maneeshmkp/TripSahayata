import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { TRIP_IDEAS } from "./discoveryCatalog"
import { PLANNER_AD_SLOTS_ENABLED, PLANNER_DESTINATIONS, PLANNER_TEMPLATES } from "../constants/plannerCatalog"
import {
  TRAVEL_MOODS,
  applyTravelMood,
  filterPlannerDestinations,
  plannerPhotoState,
  templateFormPatch,
  templateLength,
  visibleTemplates,
} from "./aiPlanner"
import { discoveryHref } from "./discoveryCatalog"

const root = dirname(fileURLToPath(import.meta.url))
const page = readFileSync(join(root, "../pages/AiPersonalizedItinerary.jsx"), "utf8")

describe("global planner catalog", () => {
  it("includes international cities and the existing Indian destinations", () => {
    const names = PLANNER_DESTINATIONS.map((place) => place.name)
    for (const name of ["Bangkok", "Singapore", "Tokyo", "Dubai", "Paris", "New York City", "Sydney", "Cape Town", "Marrakech", "Manali", "Srinagar", "Jaipur", "Agra", "Goa", "Rishikesh"]) {
      expect(names).toContain(name)
    }
    expect(filterPlannerDestinations({ region: "southeast-asia" }).map((place) => place.name)).toEqual([
      "Bangkok",
      "Phuket",
      "Singapore",
      "Bali",
      "Kuala Lumpur",
      "Hanoi",
    ])
    expect(filterPlannerDestinations({ region: "east-asia" }).map((place) => place.name)).toEqual(["Tokyo"])
    const beaches = filterPlannerDestinations({ theme: "beaches" }).map((place) => place.name)
    expect(beaches).toEqual(expect.arrayContaining(["Phuket", "Bali", "Goa"]))
    expect(beaches).not.toContain("Paris")
  })

  it("searches city and country names without mixing India and Indonesia", () => {
    expect(filterPlannerDestinations({ query: "Thailand" }).map((place) => place.name)).toEqual(["Bangkok", "Phuket"])
    expect(filterPlannerDestinations({ query: "France" }).map((place) => place.name)).toEqual(["Paris"])
    expect(filterPlannerDestinations({ query: "New York" }).map((place) => place.name)).toEqual(["New York City"])
    expect(filterPlannerDestinations({ query: "United States" }).map((place) => place.name)).toEqual(["New York City", "Los Angeles"])
    expect(filterPlannerDestinations({ query: "India" }).every((place) => place.country === "India")).toBe(true)
    expect(filterPlannerDestinations({ query: "India" }).map((place) => place.name)).not.toContain("Bali")
  })

  it("prefills every template with nights that keep the departure day", () => {
    expect(PLANNER_TEMPLATES).toHaveLength(10)
    for (const idea of PLANNER_TEMPLATES) {
      const length = templateLength(idea)
      const patch = templateFormPatch(idea)
      expect(length.days).toBe(patch.numberOfNights + 1)
      expect(patch.destination.length).toBeGreaterThan(1)
      expect(patch.interests.length).toBeGreaterThan(0)
      expect(patch.price).toBeUndefined()
    }
    expect(templateFormPatch(PLANNER_TEMPLATES.find((idea) => idea.id === "bangkok-3"))).toMatchObject({
      destination: "Bangkok, Thailand",
      numberOfNights: 2,
    })
    expect(templateFormPatch(PLANNER_TEMPLATES.find((idea) => idea.id === "manali-5"))).toMatchObject({
      destination: "Manali",
      numberOfNights: 4,
    })
    expect(templateFormPatch(TRIP_IDEAS.find((idea) => idea.id === "jaipur-3")).destination).toBe("Jaipur")
  })

  it("updates a mood without changing destination, nights, or budget", () => {
    const beach = TRAVEL_MOODS.find((mood) => mood.id === "beach")
    const weekend = TRAVEL_MOODS.find((mood) => mood.id === "weekend")
    const current = { destination: "Jaipur", budgetMin: "500", budgetMax: "1200", interests: ["temples"], numberOfNights: 5, travelStyle: "cultural" }
    const next = applyTravelMood(current, beach)
    expect(next.destination).toBe("Jaipur")
    expect(next.numberOfNights).toBe(5)
    expect(next.budgetMin).toBe("500")
    expect(next.budgetMax).toBe("1200")
    expect(next.travelStyle).toBe("beach")
    expect(next.interests).toEqual(["temples", "beaches"])
    expect(applyTravelMood(current, weekend).numberOfNights).toBe(5)
    expect(visibleTemplates("weekend").every((idea) => idea.days <= 3)).toBe(true)
  })

  it("links a catalog city into Discover and keeps ad slots off", () => {
    const nyc = PLANNER_DESTINATIONS.find((place) => place.id === "new-york-city")
    expect(discoveryHref({ destination: nyc.discoverQuery, kind: "destinations" })).toBe(
      "/discover?destination=New+York+City&kind=destinations",
    )
    expect(plannerPhotoState(null, false)).toBe("fallback")
    expect(plannerPhotoState({ url: "https://example.com/a.jpg", alt: "A place" }, true)).toBe("fallback")
    expect(PLANNER_AD_SLOTS_ENABLED).toBe(false)
    expect(page).not.toMatch(/googlesyndication|doubleclick/i)
    const planner = readFileSync(join(root, "../components/planner/PlannerDiscovery.jsx"), "utf8")
    const credit = readFileSync(join(root, "../components/planner/PhotoCredit.jsx"), "utf8")
    expect(planner).toContain("PhotoCredit")
    expect(planner).not.toMatch(/4\.8|reviewCount|Top rated/)
    expect(credit).toContain("image.source")
    expect(credit).toContain("absolute inset-x-0 bottom-0")
    const home = readFileSync(join(root, "../pages/Home.jsx"), "utf8")
    expect(home).not.toContain("<Star")
    expect(home).toContain("discovery.tripOne")
    for (const place of PLANNER_DESTINATIONS) {
      expect(place.price).toBeUndefined()
      expect(place.rating).toBeUndefined()
      expect(place.image.alt.length).toBeGreaterThan(8)
      expect(place.image.credit.length).toBeGreaterThan(3)
      expect(place.image.url).toMatch(/^(\/discovery\/|https:\/\/thumb\.wikimedia\.org\/)/)
    }
  })
})
