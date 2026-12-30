import { describe, expect, it } from "vitest"
import {
  bookingActionLabel,
  bookingStateLabel,
  duplicateBookingMessage,
  priceReconciliation,
  safeProviderUrl,
  openExternalProvider,
} from "./bookingIntent"

describe("booking intent", () => {
  it("labels a plan before a booking record exists", () => {
    expect(bookingStateLabel({ source: "itinerary", status: "planned" })).toBe("Planned")
    expect(bookingActionLabel({})).toBe("Create booking record")
  })

  it("does not call an initiated record confirmed", () => {
    expect(bookingStateLabel({ source: "booking", status: "pending", recordKind: "internal_record" })).toBe(
      "Booking initiated",
    )
    expect(bookingStateLabel({ source: "booking", status: "confirmed", recordKind: "manual" })).toBe("Confirmed")
  })

  it("keeps a provider link only when it is https", () => {
    expect(bookingActionLabel({ providerUrl: "https://www.booking.com/hotel/x" })).toBe("Continue to provider")
    expect(safeProviderUrl("https://www.booking.com/hotel/x")).toMatch(/^https:\/\//)
    expect(safeProviderUrl("http://evil.example")).toBe("")
    expect(openExternalProvider("http://evil.example")).toBe(false)
  })

  it("reconciles planned and booked prices and leaves gaps empty", () => {
    expect(priceReconciliation({ plannedCost: 12000, actualBookingCost: 11500 }).difference).toBe(-500)
    expect(priceReconciliation({ plannedCost: 12000, actualBookingCost: 14000 }).difference).toBe(2000)
    expect(priceReconciliation({}).difference).toBeNull()
  })

  it("explains a duplicate click without claiming a reservation", () => {
    expect(duplicateBookingMessage({ duplicate: true })).toMatch(/already exists/)
    expect(duplicateBookingMessage({ duplicate: false })).toMatch(/not a confirmed reservation/)
  })
})