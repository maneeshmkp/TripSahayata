import Itinerary from "../../models/Itinerary.js"
import { searchGoogleMaps, isSerpApiConfigured } from "../serpApiClient.js"
import { isAmadeusConfigured } from "../amadeusClient.js"
import { isGooglePlacesConfigured } from "../googlePlacesAvailabilityService.js"
import {
  getHotelsAvailability,
  getActivitiesAvailability,
  getFlightsAvailability,
  describeFlightSearchChain,
} from "../availabilityService.js"
import { geocodePlace } from "../geocodingService.js"
import { getWeatherForecast } from "../weatherService.js"
import { logExternal } from "../../logger/index.js"
import { recordDomainEvent } from "../monitoring/metricsStore.js"
import { withCache, RedisKeys, TTL, stableHash } from "../../utils/cacheHelpers.js"
import {
  paginate,
  parseDiscoveryQuery,
  discoveryCacheIdentity,
  normalizePlace,
  normalizeHotel,
  normalizeActivity,
  normalizeFlight,
} from "./normalize.js"
import { destinationMatchesQuery } from "./destinationMatch.js"

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function observe(endpoint, started, meta) {
  const latencyMs = Date.now() - started
  logExternal.info("discovery", { endpoint, latencyMs, ...meta })
  recordDomainEvent("discovery", meta.ok !== false, meta.error || null)
}

export function listDiscoveryProviders() {
  return {
    flights: describeFlightSearchChain(),
    hotels: isSerpApiConfigured() ? ["serpapi"] : isAmadeusConfigured() ? ["amadeus"] : ["unconfigured"],
    activities: isSerpApiConfigured()
      ? ["serpapi"]
      : isGooglePlacesConfigured()
        ? ["google-places"]
        : isAmadeusConfigured()
          ? ["amadeus"]
          : ["unconfigured"],
    places: isSerpApiConfigured() ? ["serpapi"] : ["unconfigured"],
    mockFallbackEnabled: false,
  }
}

export async function searchDestinations(query) {
  const started = Date.now()
  const { q, page, limit } = parseDiscoveryQuery(query)
  const identity = discoveryCacheIdentity("destination-place", { q, page, limit })
  const payload = await withCache(
    RedisKeys.discoverySearch("destination", stableHash(identity)),
    TTL.SEARCH,
    async () => {
      const rows = await Itinerary.aggregate([
        { $match: { destination: { $regex: escapeRegex(q), $options: "i" } } },
        { $group: { _id: "$destination", itineraryCount: { $sum: 1 } } },
        { $sort: { itineraryCount: -1 } },
        { $limit: 40 },
      ])
      const items = rows
        .filter((row) => row._id && destinationMatchesQuery(row._id, q))
        .map((row) => ({
          id: String(row._id),
          name: String(row._id),
          type: "destination",
          itineraryCount: row.itineraryCount,
          source: "itinerary",
          sourceId: String(row._id),
        }))
      return paginate(items, { page, limit })
    },
    { coalesce: true },
  )
  observe("destinations", started, { provider: "mongodb", cache: "shared", ok: true, count: payload.items.length })
  return { ...payload, source: "itinerary", demo: false }
}

export async function getDestinationSummary(name) {
  const started = Date.now()
  const { q } = parseDiscoveryQuery({ q: name })
  const [geo, weatherResult] = await Promise.all([
    geocodePlace(q).catch(() => null),
    getWeatherForecast(q, 3).catch(() => null),
  ])
  const weather = !weatherResult || weatherResult.demo
    ? { available: false }
    : {
        available: true,
        location: weatherResult.location || null,
        forecast: Array.isArray(weatherResult.forecast) ? weatherResult.forecast.slice(0, 3) : [],
      }
  observe("destination-summary", started, { provider: geo ? "geocode" : "none", ok: true, count: 1 })
  return {
    destination: {
      name: q,
      location: geo ? { lat: geo.latitude, lng: geo.longitude, address: geo.displayName || null } : null,
    },
    weather,
  }
}

async function searchAvailability(kind, query, loader, normalizer) {
  const started = Date.now()
  const { q, page, limit } = parseDiscoveryQuery(query)
  try {
    const result = await loader(q)
    const items = (result.data || []).map((item) => normalizer(item, result))
    const pageResult = paginate(items, { page, limit })
    observe(kind, started, {
      provider: result.source || "unconfigured",
      ok: true,
      count: pageResult.items.length,
      demo: Boolean(result.demo),
      fallback: result.source === "mock-fallback",
    })
    return {
      ...pageResult,
      source: result.source || null,
      demo: Boolean(result.demo),
      warning: result.warning || null,
    }
  } catch (err) {
    observe(kind, started, { provider: "unavailable", ok: false, error: err.message, count: 0 })
    if (err.statusCode === 503 || err.statusCode === 504) {
      return {
        items: [],
        page: 1,
        limit,
        total: 0,
        hasMore: false,
        source: null,
        demo: false,
        warning: err.message,
      }
    }
    throw err
  }
}

export function searchHotels(query) {
  return searchAvailability("hotels", query, (q) => getHotelsAvailability({
    destination: q,
    currency: query.currency || "USD",
    nights: Number(query.nights) || 1,
    checkIn: query.checkIn,
  }), normalizeHotel)
}

export function searchActivities(query) {
  return searchAvailability("activities", query, (q) => getActivitiesAvailability({
    destination: q,
    currency: query.currency || "USD",
  }), normalizeActivity)
}

export function searchFlights(query) {
  return searchAvailability("flights", query, (q) => getFlightsAvailability({
    destination: q,
    origin: query.origin,
    date: query.date,
    currency: query.currency || "USD",
    passengers: Number(query.passengers) || 1,
  }), normalizeFlight)
}

export async function searchPlaces(query, placeType) {
  const started = Date.now()
  const { q, page, limit } = parseDiscoveryQuery(query)
  const type = placeType === "restaurant" ? "restaurant" : "attraction"
  if (!isSerpApiConfigured()) {
    observe(type, started, { provider: "unconfigured", ok: true, count: 0 })
    return {
      ...paginate([], { page, limit }),
      source: null,
      demo: false,
      warning: "Place search requires SERPAPI_KEY. No results were invented.",
    }
  }

  const hl = query.hl === "es" || query.hl === "pt" ? query.hl : "en"
  const identity = discoveryCacheIdentity(type, { q, type, hl })
  const all = await withCache(
    RedisKeys.discoverySearch(type, stableHash(identity)),
    TTL.DISCOVERY_PLACES,
    async () => {
      const data = await searchGoogleMaps({
        q: `${type === "restaurant" ? "restaurants" : "attractions"} in ${q}`,
        hl,
      })
      return (data.local_results || []).map((row) => normalizePlace({ ...row, type }, "serpapi"))
    },
    { coalesce: true },
  )
  const pageResult = paginate(all, { page, limit })
  observe(type, started, { provider: "serpapi", ok: true, count: pageResult.items.length })
  return { ...pageResult, source: "serpapi", demo: false, warning: null }
}
