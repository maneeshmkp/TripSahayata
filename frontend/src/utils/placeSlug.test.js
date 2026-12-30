import { describe, expect, it } from "vitest"
import { placePath, placeSlug } from "./placeSlug.js"
import { findTimeConflict } from "./placeVisit.js"

describe("place routes", () => {
  it("keeps the provider id in the attraction path", () => {
    const path = placePath({ name: "Sagrada Familia", sourceId: "ChIJxyz12345", type: "attraction" }, "Barcelona")
    expect(path.startsWith("/discover/attractions/sagrada-familia--")).toBe(true)
    expect(path).toContain("id=ChIJxyz12345")
    expect(path).toContain("q=Barcelona")
    expect(placeSlug("Eiffel Tower", "")).toBe("eiffel-tower")
  })
})

describe("visit conflicts", () => {
  it("warns only when the chosen time matches an existing stop", () => {
    const activities = [{ name: "Museum visit", time: "10:00" }, "raw-id"]
    expect(findTimeConflict(activities, "10:00")?.name).toBe("Museum visit")
    expect(findTimeConflict(activities, "11:00")).toBe(null)
    expect(findTimeConflict(activities, "")).toBe(null)
  })
})
