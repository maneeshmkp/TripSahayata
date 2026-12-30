import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { amadeusHotelRating, mapAmadeusHotelOffer } from "../services/amadeusAvailabilityService.js"

const context = {
  destination: "Jaipur",
  cityCode: "JAI",
  checkInDate: "2026-11-01",
  nightCount: 2,
}

function offer(rating) {
  return {
    hotel: { hotelId: "JAIHTL", name: "Provider Stay", cityCode: "JAI", rating },
    offers: [
      {
        id: "offer-1",
        price: { total: "180.00", currency: "USD" },
        roomQuantity: 2,
        room: { description: { text: "Quiet room" } },
        self: "https://example.com/offer",
      },
    ],
  }
}

describe("Amadeus hotel rating", () => {
  it("preserves a valid provider rating and the rest of the offer", () => {
    const mapped = mapAmadeusHotelOffer(offer("4"), context)
    assert.equal(mapped.rating, 4)
    assert.equal(mapped.name, "Provider Stay")
    assert.equal(mapped.totalPrice, 180)
    assert.equal(mapped.pricePerNight, 90)
    assert.equal(mapped.currency, "USD")
    assert.equal(mapped.availability, "limited")
    assert.equal(mapped.availabilityLabel, "Limited")
    assert.equal(mapped.roomsLeft, 2)
    assert.equal(mapped.source, "amadeus")
    assert.equal(mapped.bookingLink, "https://example.com/offer")
    assert.deepEqual(mapped.amenities, ["Quiet room"])
    assert.equal(amadeusHotelRating(4.5), 4.5)
  })

  it("leaves a missing rating missing", () => {
    const mapped = mapAmadeusHotelOffer(offer(undefined), context)
    assert.equal(mapped.rating, null)
    assert.equal(mapped.name, "Provider Stay")
    assert.equal(mapped.totalPrice, 180)
  })

  it("does not turn null, empty, or invalid ratings into 4", () => {
    for (const value of [null, "", " ", "n/a", "abc", 0, -1, 6, true, false]) {
      assert.equal(amadeusHotelRating(value), null, `rating ${String(value)}`)
      assert.equal(mapAmadeusHotelOffer(offer(value), context).rating, null)
    }
  })
})
