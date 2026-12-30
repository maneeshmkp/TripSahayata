const VERIFIED_SOURCES = new Set(["google-places", "serpapi", "amadeus"])

function ratingValue(rating) {
  const value = typeof rating === "number" ? rating : Number(rating)
  if (!Number.isFinite(value) || value < 1 || value > 5) return null
  return value
}

/** A rating label only when the source is the provider that supplied it. */
export function ratingAttribution(source, rating) {
  const value = ratingValue(rating)
  if (source === "google-places" && value == null) {
    return { label: "Google rating unavailable", value: null }
  }
  if (value == null || !VERIFIED_SOURCES.has(source)) return { label: null, value: null }
  const label = source === "google-places" ? "Google rating" : source === "serpapi" ? "Search rating" : "Provider rating"
  return { label, value }
}

function reviewCount(value) {
  const count = Number(value)
  if (!Number.isFinite(count) || count < 0) return null
  return Math.round(count)
}

/** Hotel cards keep the Google rating separate from a SerpAPI search rating. */
export function hotelRatingDisplay(hotel) {
  const googleValue = ratingValue(hotel?.googleRating)
  const verified = Boolean(hotel?.googlePlaceId) && googleValue != null
  return {
    google: verified
      ? { label: "Google rating", value: googleValue, reviewCount: reviewCount(hotel.googleReviewCount) }
      : { label: "Google rating unavailable", value: null, reviewCount: null },
    search: ratingAttribution("serpapi", hotel?.rating).value != null
      ? { label: "Search rating", value: ratingAttribution("serpapi", hotel.rating).value, reviewCount: reviewCount(hotel.reviewCount) }
      : null,
  }
}
