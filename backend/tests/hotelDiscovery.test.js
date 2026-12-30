import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { mapSerpApiHotelProperty } from "../services/serpApiAvailabilityService.js"
import {
  applyHotelPreference,
  compareHotels,
  detectHotelPreference,
  hotelReason,
  hotelSearchQuery,
} from "../services/copilot/hotelDiscovery.js"
import { resolveTravelRequest } from "../services/copilot/copilotTravelActions.js"

const PRICED = {
  name: "WelcomHeritage Grand, Srinagar",
  type: "hotel",
  overall_rating: 4.6,
  reviews: 427,
  extracted_hotel_class: 4,
  rate_per_night: { extracted_lowest: 8748 },
  total_rate: { extracted_lowest: 17496 },
  gps_coordinates: { latitude: 34.0837, longitude: 74.7973 },
  images: [{ thumbnail: "https://example.com/hotel.jpg" }],
  amenities: ["Free Wi-Fi"],
  link: "https://www.google.com/travel/hotels/welcomheritage",
}

function user(content) {
  return { role: "user", content }
}

describe("hotel discovery", () => {
  it("normalizes a priced SerpAPI stay and omits fields the provider did not send", () => {
    const hotel = mapSerpApiHotelProperty(PRICED, { checkIn: "2026-11-01", nights: 2, currency: "INR", destination: "Srinagar", adults: 2 })
    const bare = mapSerpApiHotelProperty({ name: "Dal Houseboat", overall_rating: 4.2, link: "https://www.google.com/travel/hotels/houseboat" }, { currency: "INR", destination: "Srinagar" })
    assert.equal(hotel.price, 8748)
    assert.equal(hotel.priceBasis, "per_night")
    assert.equal(hotel.reviewCount, 427)
    assert.equal(hotel.hotelClass, 4)
    assert.equal(hotel.image, "https://example.com/hotel.jpg")
    const sharper = mapSerpApiHotelProperty({
      name: "Grand",
      images: [{ thumbnail: "https://example.com/small.jpg", original_image: "https://example.com/large.jpg" }],
    }, { currency: "INR" })
    assert.equal(sharper.image, "https://example.com/large.jpg")
    const insecureOriginal = mapSerpApiHotelProperty({
      name: "Inn",
      images: [{ thumbnail: "https://example.com/ok.jpg", original_image: "http://example.com/insecure.jpg" }],
    }, { currency: "INR" })
    assert.equal(insecureOriginal.image, "https://example.com/ok.jpg")
    assert.deepEqual(hotel.coordinates, { lat: 34.0837, lng: 74.7973 })
    assert.equal(hotel.guests, 2)
    assert.equal(bare.price, null)
    assert.equal(bare.priceBasis, null)
    assert.equal(bare.image, null)
    assert.equal(bare.coordinates, null)
    assert.equal(bare.reviewCount, null)
  })

  it("keeps dates and guests when a preference follow-up arrives", () => {
    const request = resolveTravelRequest([
      user("What is the current hotel price in Srinagar?"),
      user("Check-in: 1 November 2026, check-out: 3 November 2026, guests: 2"),
      user("Houseboat"),
    ])
    assert.equal(request.destination, "Srinagar")
    assert.equal(request.checkIn, "2026-11-01")
    assert.equal(request.checkOut, "2026-11-03")
    assert.equal(request.guests, 2)
    assert.equal(request.preference, "houseboat")
    assert.deepEqual(request.missing, [])
    assert.equal(hotelSearchQuery(request.preference, request.destination), "houseboats in Srinagar")
    assert.equal(detectHotelPreference("Cheapest decent option"), "cheapest_decent")
  })

  it("ranks cheapest decent from ratings and does not invent a decent stay", () => {
    const stays = [
      { name: "Budget Inn", price: 1200, priceBasis: "per_night", currency: "INR", rating: 3.4 },
      { name: "Grand", price: 8748, priceBasis: "per_night", currency: "INR", rating: 4.6, reviewCount: 427 },
      { name: "Portico", price: 5893, priceBasis: "per_night", currency: "INR", rating: 4.3 },
    ]
    const decent = applyHotelPreference(stays, "cheapest_decent")
    assert.equal(decent.hotels.length, 1)
    assert.equal(decent.hotels[0].name, "Portico")
    assert.match(decent.limitation, /rated 4.3/)
    assert.match(decent.limitation, /Review count was not returned/)

    const unrated = applyHotelPreference([{ name: "No rating", price: 1000, currency: "INR" }], "cheapest_decent")
    assert.equal(unrated.hotels.length, 0)
    assert.match(unrated.limitation, /did not return ratings/)

    const boats = applyHotelPreference(stays, "houseboat")
    assert.equal(boats.hotels.length, 0)
    assert.match(boats.limitation, /houseboat/)
  })

  it("ranks available prices, ratings, and preference bands without inventing fields", () => {
    const stays = [
      { name: "Budget Inn", price: 1200, priceBasis: "per_night", currency: "INR", rating: 3.4, reviewCount: 20 },
      { name: "Portico", price: 5893, priceBasis: "per_night", currency: "INR", rating: 4.6, reviewCount: 40 },
      { name: "Grand", price: 8748, priceBasis: "per_night", currency: "INR", rating: 4.6, reviewCount: 427, hotelClass: 4 },
      { name: "Stay Total", totalPrice: 1000, priceBasis: "total_stay", currency: "INR", rating: 4.5 },
      { name: "Dal Hostel", price: 900, priceBasis: "per_night", currency: "INR", rating: 4.1, propertyType: "hostel" },
    ]
    const available = applyHotelPreference(stays, "cheapest_available")
    assert.equal(available.hotels[0].name, "Dal Hostel")
    assert.equal(available.hotels.some((hotel) => hotel.name === "Stay Total"), false)
    assert.match(available.limitation, /not the cheapest stay in the city/)
    assert.match(available.limitation, /nightly price/)

    const best = applyHotelPreference(stays, "best_rated")
    assert.equal(best.hotels[0].name, "Grand")
    assert.match(best.limitation, /Review count breaks a rating tie/)

    const budget = applyHotelPreference(stays, "budget")
    assert.ok(budget.hotels.every((hotel) => hotel.name !== "Grand"))
    assert.match(budget.limitation, /this search only/)

    const hostel = applyHotelPreference(stays, "hostel")
    assert.deepEqual(hostel.hotels.map((hotel) => hotel.name), ["Dal Hostel"])

    const location = applyHotelPreference(stays, "location")
    assert.equal(location.hotels.length, stays.length)
    assert.match(location.limitation, /did not return distances/)

    const value = applyHotelPreference([{ name: "Unrated", price: 1000, priceBasis: "per_night", currency: "INR" }], "value")
    assert.equal(value.hotels.length, 0)
    assert.match(value.limitation, /have not guessed/)

    const reason = hotelReason(
      { name: "Grand", price: 8748, priceBasis: "per_night", currency: "INR", rating: 4.6, reviewCount: 427 },
      "best_rated",
    )
    assert.match(reason, /From this search/)
    assert.match(reason, /4\.6/)
    assert.match(reason, /427/)
    assert.equal(/Matches this filter/.test(reason), false)

    assert.equal(detectHotelPreference("Budget stay"), "budget")
    assert.equal(detectHotelPreference("Cheapest available"), "cheapest_available")
    assert.equal(hotelSearchQuery("hostel", "Srinagar"), "hostels in Srinagar")
  })

  it("compares only fields the provider returned", () => {
    const table = compareHotels([
      { name: "Grand", price: 8748, priceBasis: "per_night", currency: "INR", rating: 4.6, reviewCount: 427, amenities: ["Wi-Fi"] },
      { name: "Inn", price: 1635, priceBasis: "per_night", currency: "INR", rating: 4.6 },
    ])
    const labels = table.rows.map((row) => row.label)
    assert.ok(labels.includes("Price"))
    assert.ok(labels.includes("Rating"))
    assert.ok(labels.includes("Reviews"))
    assert.equal(labels.includes("Type"), false)
    assert.equal(table.rows.find((row) => row.label === "Reviews").values[1], null)
  })
})
