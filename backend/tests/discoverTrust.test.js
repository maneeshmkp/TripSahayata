import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { resolveAvailabilityFailure } from "../services/availabilityService.js"
import { mapSingleFlightOffer } from "../services/serpApiAvailabilityService.js"
import { mapGooglePlace } from "../services/googlePlacesAvailabilityService.js"
import { normalizeFlight, normalizeHotel } from "../services/discovery/normalize.js"
import { normalizePlanItem } from "../services/discovery/planDiscovery.js"
import { normalizeSavedItem } from "../services/discovery/savedDiscoveryService.js"

describe("discover trust", () => {
  it("keeps a provider failure as a failure when the old mock flag is on", () => {
    const previous = process.env.ALLOW_MOCK_AVAILABILITY
    process.env.ALLOW_MOCK_AVAILABILITY = "true"
    const failed = resolveAvailabilityFailure(new Error("upstream timeout"))
    assert.equal(failed.thrown, true)
    const empty = resolveAvailabilityFailure(Object.assign(new Error("No results"), { code: "SERPAPI_NO_RESULTS" }))
    assert.equal(empty.thrown, false)
    assert.deepEqual(empty.data, [])
    if (previous == null) delete process.env.ALLOW_MOCK_AVAILABILITY
    else process.env.ALLOW_MOCK_AVAILABILITY = previous
  })

  it("does not turn a missing flight fare into zero", () => {
    const context = { departure_id: "DEL", arrival_id: "KUU", outbound_date: "2026-11-01", adults: 1, currency: "INR" }
    const missing = mapSingleFlightOffer({ flights: [{ airline: "IndiGo", flight_number: "6E-123" }] }, 0, context)
    assert.equal(missing.price, null)
    assert.equal(missing.pricePerPassenger, null)
    const invalid = mapSingleFlightOffer({ price: 0, flights: [{ airline: "IndiGo" }] }, 0, context)
    assert.equal(invalid.price, null)
    const priced = mapSingleFlightOffer({ price: 4500, flights: [{ airline: "IndiGo", airline_logo: "https://example.com/6e.png", departure_airport: { id: "DEL" }, arrival_airport: { id: "KUU" } }] }, 0, context)
    assert.equal(priced.price, 4500)
    assert.equal(priced.currency, "INR")
    assert.equal(priced.airlineLogo, "https://example.com/6e.png")
    const shownLogo = normalizeFlight({ ...priced, source: "serpapi" }, { source: "serpapi", demo: false })
    assert.deepEqual(shownLogo.images, ["https://example.com/6e.png"])
    assert.equal(shownLogo.originCode, "DEL")
    assert.equal(shownLogo.destinationCode, "KUU")
    const shown = normalizeFlight({ ...missing, source: "serpapi" }, { source: "serpapi", demo: false })
    assert.equal(shown.price, null)
    const shortcut = normalizeFlight({ airline: "Search on Google Flights", price: 4500, isSearchFallback: true, source: "serpapi" }, { source: "serpapi", demo: false })
    assert.equal(shortcut.price, null)
    assert.equal(shortcut.isSearchFallback, true)
  })

  it("keeps a Google Places rating only for a place id, and does not relabel a search rating", () => {
    const place = mapGooglePlace({ place_id: "ChIJ123", name: "Hadimba Temple", rating: 4.6, user_ratings_total: 1200 })
    assert.equal(place.rating, 4.6)
    assert.equal(place.reviewCount, 1200)
    assert.equal(place.price, null)
    assert.equal(place.source, "google-places")
    assert.equal(mapGooglePlace({ name: "Unmatched temple", rating: 4.6 }), null)
    assert.equal(mapGooglePlace({ place_id: "ChIJ123", rating: "nope" }).rating, null)
    const search = normalizeHotel(
      { id: "h1", name: "Riverside", totalPrice: 180, currency: "EUR", rating: 4.4, source: "serpapi" },
      { source: "serpapi", demo: false },
    )
    assert.equal(search.rating, 4.4)
    assert.equal(search.source, "serpapi")
    assert.equal(search.price, 180)
    const unpriced = normalizeHotel({ id: "h2", name: "Inn", totalPrice: 0, rating: 0, source: "serpapi" }, { source: "serpapi", demo: false })
    assert.equal(unpriced.price, null)
    assert.equal(unpriced.rating, null)
  })

  it("rejects a mock stay for planning and saving", () => {
    assert.throws(
      () => normalizePlanItem({ type: "hotel", dayNumber: 1, item: { name: "Demo Inn", source: "mock-fallback", sourceId: "mock-hotel-1" } }),
      (err) => err.statusCode === 400,
    )
    assert.throws(
      () => normalizeSavedItem({ type: "hotel", name: "Demo Inn", source: "serpapi", sourceId: "mock-hotel-1" }),
      (err) => err.statusCode === 400,
    )
  })
})
