import { describe, expect, it } from "vitest"
import { bookingReferenceLabel, bookingRouteLabel, visibleBookingFields } from "./bookingPresentation"

describe("booking presentation", () => {
  it("shows a flight route and PNR without hotel fields", () => {
    const booking = {
      bookingType: "flight",
      provider: "IndiGo",
      status: "confirmed",
      originCode: "DEL",
      destinationCode: "BOM",
      confirmationNumber: "ABC123",
      flightNumber: "6E123",
      gate: "B2",
    }
    expect(bookingRouteLabel(booking)).toBe("DEL → BOM")
    expect(bookingReferenceLabel(booking)).toBe("PNR: ABC123")
    expect(visibleBookingFields(booking)).toContain("flightNumber")
    expect(visibleBookingFields(booking)).not.toContain("checkIn")
  })

  it("keeps a legacy manual booking readable", () => {
    const booking = { bookingType: "other", provider: "Front desk", status: "confirmed", recordKind: "manual", locationName: "Museum" }
    expect(bookingRouteLabel(booking)).toBe("Museum")
    expect(bookingReferenceLabel(booking)).toBe("")
    expect(visibleBookingFields(booking)).toEqual(["locationName"])
  })
})
