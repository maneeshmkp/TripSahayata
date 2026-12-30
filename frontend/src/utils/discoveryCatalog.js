import {
  ATTRACTION_CATEGORIES,
  CATALOG_IMAGE_GAPS,
  CURATED_ATTRACTIONS,
  CURATED_DESTINATIONS,
  INTENTIONAL_SHARED_IMAGES,
  STAY_CATEGORIES,
  TRIP_IDEAS,
} from "../constants/discoveryCatalog"

/** A photograph is usable only when this catalog stored both a local URL and a caption. */
export function catalogImage(item) {
  const image = item?.image
  const url = typeof image?.url === "string" ? image.url.trim() : ""
  const alt = typeof image?.alt === "string" ? image.alt.trim() : ""
  const credit = typeof image?.credit === "string" ? image.credit.trim() : ""
  if (!url || !alt) return null
  return { url, alt, credit }
}

export function catalogItems() {
  return [...CURATED_DESTINATIONS, ...CURATED_ATTRACTIONS, ...STAY_CATEGORIES, ...TRIP_IDEAS]
}

/** One failed load stays on the labeled fallback. There is no second request. */
export function catalogPhotoState(image, failed) {
  if (!image?.url || !image?.alt || failed) return "fallback"
  return "photo"
}

export function unexpectedSharedImages(items = catalogItems()) {
  const owners = new Map()
  const shared = new Set(INTENTIONAL_SHARED_IMAGES.map((pair) => [...pair].sort().join("|")))
  const unexpected = []
  for (const item of items) {
    const image = catalogImage(item)
    if (!image) continue
    const previous = owners.get(image.url)
    if (!previous) {
      owners.set(image.url, item.id)
      continue
    }
    const key = [previous, item.id].sort().join("|")
    if (!shared.has(key)) unexpected.push([previous, item.id, image.url])
  }
  return unexpected
}

export const DISCOVERY_KINDS = ["destinations", "hotels", "activities", "restaurants", "flights", "attractions"]

export function discoveryHref({ destination = "", kind = "", q = "", stay = "" } = {}) {
  const params = new URLSearchParams()
  if (destination) params.set("destination", destination)
  if (kind) params.set("kind", kind)
  if (q) params.set("q", q)
  if (stay) params.set("stay", stay)
  const search = params.toString()
  return search ? `/discover?${search}` : "/discover"
}

/** The search box shows q when present, otherwise the destination card's place. */
export function discoveryStateFromSearch(params) {
  const read = (key) => {
    const value = typeof params?.get === "function" ? params.get(key) : params?.[key]
    return String(value || "").trim()
  }
  const kind = DISCOVERY_KINDS.includes(read("kind")) ? read("kind") : "destinations"
  const stay = read("stay")
  return {
    query: read("q") || read("destination"),
    kind,
    stay,
  }
}

const DISTINCT_CITIES = ["jammu", "katra", "srinagar", "manali", "jaipur", "agra", "goa", "rishikesh"]

/**
 * A curated photograph only when the card names one catalog city.
 * A combined label such as Jammu, Katra, and Srinagar does not receive any of those photos.
 */
export function catalogCoverForDestination(name) {
  const text = String(name || "").trim()
  const primary = text.split(",")[0].trim().toLowerCase()
  const hit = CURATED_DESTINATIONS.find((item) => item.name.toLowerCase() === primary)
  if (!hit) return null
  const mentioned = DISTINCT_CITIES.filter((city) => text.toLowerCase().includes(city))
  if (mentioned.length !== 1 || mentioned[0] !== primary) return null
  return catalogImage(hit)
}

export function filterDestinations(category = "") {
  if (!category) return CURATED_DESTINATIONS
  return CURATED_DESTINATIONS.filter((item) => item.category === category)
}

export function filterAttractions({ category = "", destination = "" } = {}) {
  return CURATED_ATTRACTIONS.filter((item) => {
    if (category && item.category !== category) return false
    if (destination && item.destination.toLowerCase() !== destination.toLowerCase()) return false
    return true
  })
}

export function filterStays(id = "") {
  if (!id) return STAY_CATEGORIES
  return STAY_CATEGORIES.filter((item) => item.id === id)
}

export function tripIdeaPrefill(idea) {
  const days = Number(idea?.days)
  const nights = Number.isInteger(days) && days > 1 ? days - 1 : null
  return {
    title: `${idea?.title || "Trip"} template`,
    destination: idea?.destination || "",
    numberOfNights: nights,
    description: `Template outline for ${idea?.title || "this trip"}. Not an AI-generated itinerary. ${days} days (${nights} nights).`,
    highlights: Array.isArray(idea?.highlights) ? idea.highlights : [],
    tags: [],
    days: [],
  }
}

export function attractionPrefill(place) {
  return {
    title: `${place?.destination || "Trip"} template`,
    destination: place?.destination || "",
    description: `Template outline. "${place?.name || "This place"}" is a suggestion to verify, not a booked stop.`,
    highlights: place?.name ? [place.name] : [],
    tags: [],
    days: [],
  }
}

export {
  ATTRACTION_CATEGORIES,
  CATALOG_IMAGE_GAPS,
  CURATED_ATTRACTIONS,
  CURATED_DESTINATIONS,
  INTENTIONAL_SHARED_IMAGES,
  STAY_CATEGORIES,
  TRIP_IDEAS,
}
