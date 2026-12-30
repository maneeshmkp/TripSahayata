import { describe, expect, it } from "vitest"
import { hotelRatingDisplay, ratingAttribution } from "./ratingAttribution"
import { saveBody } from "./discoveryPlan"

describe("rating attribution", () => {
  it("labels a Google Places rating and leaves other sources unlabeled as Google", () => {
    expect(ratingAttribution("google-places", 4.6)).toEqual({ label: "Google rating", value: 4.6 })
    expect(ratingAttribution("google-places", null).label).toBe("Google rating unavailable")
    expect(ratingAttribution("serpapi", 4.4).label).toBe("Search rating")
    expect(ratingAttribution("serpapi", 4.4).label).not.toMatch(/google/i)
    expect(ratingAttribution("mock-fallback", 4)).toEqual({ label: null, value: null })
    for (const value of [null, undefined, "", 0, 6, "n/a"]) {
      expect(ratingAttribution("serpapi", value)).toEqual({ label: null, value: null })
    }
  })

  it("shows a verified Google hotel rating without relabeling the search rating", () => {
    const shown = hotelRatingDisplay({
      type: "hotel",
      rating: 4.2,
      reviewCount: 80,
      googlePlaceId: "ChIJmanaliSnowPeak",
      googleRating: 4.6,
      googleReviewCount: 1200,
    })
    expect(shown.google).toEqual({ label: "Google rating", value: 4.6, reviewCount: 1200 })
    expect(shown.search).toEqual({ label: "Search rating", value: 4.2, reviewCount: 80 })
    expect(shown.search.label).not.toMatch(/google/i)
    const saved = saveBody({
      type: "hotel",
      id: "serp-1",
      source: "serpapi",
      sourceId: "serp-1",
      name: "Snow Peak Resort",
      rating: 4.2,
      reviewCount: 80,
      googlePlaceId: "ChIJmanaliSnowPeak",
      googleRating: 4.6,
      googleReviewCount: 1200,
    })
    expect(saved.source).toBe("google-places")
    expect(saved.sourceId).toBe("ChIJmanaliSnowPeak")
    expect(saved.rating).toBe(4.6)
    expect(saved.reviewCount).toBe(1200)
    const unmatched = hotelRatingDisplay({ type: "hotel", rating: 4.2, reviewCount: 80 })
    expect(unmatched.google.label).toBe("Google rating unavailable")
    expect(saveBody({ type: "hotel", id: "serp-1", source: "serpapi", sourceId: "serp-1", name: "Inn", rating: 4.2 }).rating).toBeNull()
  })
})
