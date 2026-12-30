import { describe, it, beforeEach } from "node:test"
import assert from "node:assert/strict"
import {
  clearHotelGoogleRatingCache,
  enrichHotelsWithGoogleRatings,
  matchHotelToGooglePlace,
} from "../services/discovery/hotelGoogleRating.js"
import { normalizeHotel } from "../services/discovery/normalize.js"

const manali = { lat: 32.2432, lng: 77.1892 }
const srinagar = { lat: 34.0837, lng: 74.7973 }

function hotel(overrides = {}) {
  return {
    id: "serp-hotel-1",
    name: "Snow Peak Resort",
    destination: "Manali",
    coordinates: manali,
    source: "serpapi",
    rating: 4.2,
    reviewCount: 80,
    ...overrides,
  }
}

function place(overrides = {}) {
  return {
    place_id: "ChIJmanaliSnowPeak",
    name: "Snow Peak Resort",
    formatted_address: "Manali, Himachal Pradesh",
    geometry: { location: { lat: 32.244, lng: 77.19 } },
    rating: 4.6,
    user_ratings_total: 1200,
    ...overrides,
  }
}

describe("hotel Google rating match", () => {
  beforeEach(() => clearHotelGoogleRatingCache())

  it("uses the Google rating only when one nearby place agrees", () => {
    const match = matchHotelToGooglePlace(hotel(), [place()])
    assert.equal(match.placeId, "ChIJmanaliSnowPeak")
    assert.equal(match.rating, 4.6)
    assert.equal(match.reviewCount, 1200)
  })

  it("rejects an ambiguous pair and a place in another city", () => {
    const nearby = place()
    const otherBranch = place({
      place_id: "ChIJotherBranch",
      geometry: { location: { lat: 32.246, lng: 77.191 } },
    })
    assert.equal(matchHotelToGooglePlace(hotel(), [nearby, otherBranch]), null)
    assert.equal(matchHotelToGooglePlace(hotel(), [place({ geometry: { location: srinagar }, formatted_address: "Srinagar" })]), null)
    assert.equal(matchHotelToGooglePlace(hotel(), [place({ place_id: hotel().id })]), null)
  })

  it("keeps the SerpAPI rating separate when Google has no rating or the request fails", async () => {
    const matched = await enrichHotelsWithGoogleRatings([hotel()], {
      search: async () => [place({ rating: null, user_ratings_total: 10 })],
    })
    assert.equal(matched[0].rating, 4.2)
    assert.equal(matched[0].googleRating, null)
    assert.equal(matched[0].googleReviewCount, null)
    clearHotelGoogleRatingCache()
    const failed = await enrichHotelsWithGoogleRatings([hotel()], {
      search: async () => {
        throw new Error("Places unavailable")
      },
    })
    assert.equal(failed[0].rating, 4.2)
    assert.equal(failed[0].googleRating, null)
    assert.equal(failed[0].source, "serpapi")
  })

  it("does not call Google again for the same hotel", async () => {
    let calls = 0
    const search = async () => {
      calls += 1
      return [place()]
    }
    const first = await enrichHotelsWithGoogleRatings([hotel()], { search })
    const second = await enrichHotelsWithGoogleRatings([hotel()], { search })
    assert.equal(calls, 1)
    assert.equal(first[0].googleRating, 4.6)
    assert.equal(first[0].googleReviewCount, 1200)
    assert.equal(second[0].googlePlaceId, "ChIJmanaliSnowPeak")
    const shown = normalizeHotel(first[0], { source: "serpapi", demo: false })
    assert.equal(shown.source, "serpapi")
    assert.equal(shown.rating, 4.2)
    assert.equal(shown.googleRating, 4.6)
    assert.equal(shown.reviewCount, 80)
    assert.equal(shown.googleReviewCount, 1200)
  })
})
