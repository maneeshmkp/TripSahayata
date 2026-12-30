import { geocodePlace, isGoogleGeocodingConfigured } from "./geocodingService.js"
import { lookupDestinationCoordinates, normalizeDestination } from "../utils/geocodingQueryBuilder.js"

const PLACES_TEXT_SEARCH_URL = "https://maps.googleapis.com/maps/api/place/textsearch/json"

export function mapGooglePlace(place, { city, day } = {}) {
  const placeId = String(place?.place_id || "").trim()
  if (!placeId) return null
  const rating = Number(place?.rating)
  const reviews = Number(place?.user_ratings_total)
  return {
    id: placeId,
    name: place?.name || "Place",
    destination: city,
    day: day != null ? Number(day) : null,
    price: null,
    currency: null,
    availability: place?.business_status === "OPERATIONAL" ? "available" : "limited",
    availabilityLabel: place?.business_status === "OPERATIONAL" ? "Available" : "Check hours",
    slotsLeft: null,
    nextSlot: place?.opening_hours?.open_now ? "Open now" : null,
    instantConfirmation: false,
    description: place?.formatted_address || "",
    rating: Number.isFinite(rating) && rating >= 1 && rating <= 5 ? rating : null,
    reviewCount: Number.isFinite(reviews) && reviews >= 0 ? Math.round(reviews) : null,
    bookingLink: `https://www.google.com/maps/place/?q=place_id:${placeId}`,
    source: "google-places",
  }
}

export function isGooglePlacesConfigured() {
  if (process.env.GOOGLE_PLACES_API_KEY?.trim()) return true
  return (
    process.env.ENABLE_GOOGLE_PLACES === "true" && isGoogleGeocodingConfigured()
  )
}

function getGoogleApiKey() {
  return (
    process.env.GOOGLE_PLACES_API_KEY?.trim() ||
    process.env.GOOGLE_GEOCODING_API_KEY?.trim() ||
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    ""
  )
}

function destinationKeyword(destination) {
  const { primaryCity } = normalizeDestination(destination)
  return primaryCity || String(destination || "").split(",")[0].trim()
}

async function resolveCoords(destination) {
  const known = lookupDestinationCoordinates(destination)
  if (known) {
    return { latitude: known.latitude, longitude: known.longitude }
  }
  const geo = await geocodePlace(destination)
  if (geo) {
    return { latitude: geo.latitude, longitude: geo.longitude }
  }
  return null
}

/**
 * @param {{ destination: string, names?: string, day?: number, currency?: string }} params
 */
export async function fetchGooglePlacesActivities({ destination, names, day, currency = "USD" }) {
  const apiKey = getGoogleApiKey()
  if (!apiKey) {
    throw new Error("Google Places API key is not configured")
  }

  const city = destinationKeyword(destination)
  const coords = await resolveCoords(destination)
  const query = `tourist attractions in ${city}`

  const url = new URL(PLACES_TEXT_SEARCH_URL)
  url.searchParams.set("query", query)
  url.searchParams.set("key", apiKey)
  if (coords) {
    url.searchParams.set("location", `${coords.latitude},${coords.longitude}`)
    url.searchParams.set("radius", "50000")
  }

  const { fetchWithTimeout } = await import("./discovery/providerHttp.js")
  const res = await fetchWithTimeout(url.toString(), { timeoutMs: 12000, retries: 1 })
  const data = await res.json()

  if (data.status === "REQUEST_DENIED") {
    throw new Error(
      "Google Places API denied the request. Enable Places API (New) or Places API in Google Cloud for your key.",
    )
  }
  if (data.status !== "OK" && data.status !== "ZERO_RESULTS") {
    throw new Error(`Google Places search failed: ${data.status}`)
  }

  const requested = String(names || "")
    .split("|")
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean)

  let items = data.results || []

  if (requested.length > 0) {
    items = items.filter((place) => {
      const title = String(place.name || "").toLowerCase()
      return requested.some((name) => title.includes(name) || name.includes(title))
    })
  }

  return items.slice(0, 8).map((place) => mapGooglePlace(place, { city, day })).filter(Boolean)
}

/** Text search candidates for one hotel. The caller decides whether any candidate matches. */
export async function searchHotelPlaceCandidates(hotel) {
  const apiKey = getGoogleApiKey()
  if (!apiKey) throw new Error("Google Places API key is not configured")
  const name = String(hotel?.name || "").trim()
  const city = destinationKeyword(hotel?.destination || hotel?.location || "")
  if (!name) return []
  const url = new URL(PLACES_TEXT_SEARCH_URL)
  url.searchParams.set("query", city ? `${name} ${city}` : name)
  url.searchParams.set("key", apiKey)
  const point = hotel?.coordinates
  if (point && Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng))) {
    url.searchParams.set("location", `${point.lat},${point.lng}`)
    url.searchParams.set("radius", "2000")
  }
  const { fetchWithTimeout } = await import("./discovery/providerHttp.js")
  const res = await fetchWithTimeout(url.toString(), { timeoutMs: 12000, retries: 0 })
  const data = await res.json()
  if (data.status === "ZERO_RESULTS") return []
  if (data.status !== "OK") throw new Error(`Google Places search failed: ${data.status || res.status}`)
  return Array.isArray(data.results) ? data.results.slice(0, 5) : []
}
