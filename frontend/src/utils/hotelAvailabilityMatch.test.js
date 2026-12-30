import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { availabilityHotelRatingLabel, orderHotelsForDisplay } from "./hotelAvailabilityMatch"

const card = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../components/availability/TripAvailability.jsx"), "utf8")

describe("availability hotel rating", () => {
  it("shows a provider rating and leaves a missing rating blank", () => {
    const rated = { id: "a", name: "Provider Stay", rating: 4.5, nights: 2 }
    const missing = { id: "b", name: "Unrated Stay", rating: null, nights: 2 }
    expect(availabilityHotelRatingLabel(rated)).toBe(" · ★ 4.5")
    expect(availabilityHotelRatingLabel(missing)).toBe("")
    expect(availabilityHotelRatingLabel({ rating: undefined })).toBe("")
    expect(availabilityHotelRatingLabel({ rating: "" })).toBe("")
    expect(availabilityHotelRatingLabel(missing)).not.toContain("★")
    expect(availabilityHotelRatingLabel(missing)).not.toContain("4")

    const shown = orderHotelsForDisplay([], [missing, rated], 5)
    expect(shown.map((hotel) => hotel.name)).toEqual(["Unrated Stay", "Provider Stay"])
    expect(card).toContain("{h.name}")
    expect(card).toContain("availabilityHotelRatingLabel(h)")
  })
})
