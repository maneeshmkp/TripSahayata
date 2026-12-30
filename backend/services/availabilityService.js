import { isAmadeusConfigured } from "./amadeusClient.js"
import { isSerpApiConfigured, isSerpApiNoResultsError } from "./serpApiClient.js"
import {
  fetchRealFlights as fetchAmadeusFlights,
  fetchRealHotels as fetchAmadeusHotels,
  fetchRealActivities as fetchAmadeusActivities,
} from "./amadeusAvailabilityService.js"
import {
  fetchSerpApiFlights,
  fetchSerpApiHotels,
  fetchSerpApiActivities,
} from "./serpApiAvailabilityService.js"
import {
  fetchGooglePlacesActivities,
  isGooglePlacesConfigured,
} from "./googlePlacesAvailabilityService.js"
import {
  getBusRecommendations,
  getTrainRecommendations,
} from "./transportRecommendationService.js"

export function isRealAvailabilityEnabled() {
  return isSerpApiConfigured() || isAmadeusConfigured()
}

export function getAvailabilityProviders() {
  const providers = ["recommendations"]
  if (isSerpApiConfigured()) providers.push("serpapi")
  if (isAmadeusConfigured()) providers.push("amadeus")
  if (!isSerpApiConfigured() && isGooglePlacesConfigured()) {
    providers.push("google-places")
  }
  return providers
}

function unavailableError(kind) {
  const err = new Error(
    `Real ${kind} requires SERPAPI_KEY in backend/.env (free signup at https://serpapi.com — 100 searches/month). ` +
      "Amadeus self-service signup is closing July 2026; use SerpAPI instead. " +
      "Restart the backend after adding your key.",
  )
  err.statusCode = 503
  return err
}

function activitiesUnavailableError() {
  const err = new Error(
    "Real activities require SERPAPI_KEY (recommended) or GOOGLE_GEOCODING_API_KEY with Places API enabled.",
  )
  err.statusCode = 503
  return err
}

/**
 * Flight search order: SerpAPI when configured, otherwise Amadeus, otherwise 503.
 * A provider failure is an error. It does not return substitute inventory.
 */
export function describeFlightSearchChain() {
  if (isSerpApiConfigured()) return ["serpapi"]
  if (isAmadeusConfigured()) return ["amadeus"]
  return ["unconfigured"]
}

export function resolveAvailabilityFailure(err) {
  if (isSerpApiNoResultsError(err)) {
    return { thrown: false, demo: false, source: "serpapi", data: [], warning: err.message }
  }
  if (String(err.message || "").toLowerCase().includes("geocode")) {
    return { thrown: false, demo: false, source: "serpapi", data: [], warning: err.message }
  }
  return { thrown: true }
}

async function withProviderResult(kind, params, fetcher) {
  try {
    return await fetcher(params)
  } catch (err) {
    console.warn(`[availability] ${kind} error:`, err.message)
    const resolved = resolveAvailabilityFailure(err)
    if (resolved.thrown) throw err
    const { thrown, ...result } = resolved
    return result
  }
}

export async function getHotelsAvailability(params) {
  const { withCache, RedisKeys, TTL, stableHash } = await import("../utils/cacheHelpers.js")
  return withCache(RedisKeys.bookingHotels(stableHash(params)), TTL.BOOKING_SEARCH, async () => {
    if (isSerpApiConfigured()) {
      return withProviderResult("SerpAPI hotels", params, async (p) => {
        const data = await fetchSerpApiHotels(p)
        const { enrichHotelsWithGoogleRatings } = await import("./discovery/hotelGoogleRating.js")
        const search = isGooglePlacesConfigured()
          ? (await import("./googlePlacesAvailabilityService.js")).searchHotelPlaceCandidates
          : null
        return { demo: false, source: "serpapi", data: await enrichHotelsWithGoogleRatings(data, { search }) }
      })
    }

    if (isAmadeusConfigured()) {
      return withProviderResult("Amadeus hotels", params, async (p) => {
        const data = await fetchAmadeusHotels(p)
        return { demo: false, source: "amadeus", data }
      })
    }

    throw unavailableError("hotels")
  }, { coalesce: true })
}

export async function getFlightsAvailability(params) {
  const { withCache, RedisKeys, TTL, stableHash } = await import("../utils/cacheHelpers.js")
  return withCache(RedisKeys.bookingFlights(stableHash(params)), TTL.BOOKING_SEARCH, async () => {
    if (isSerpApiConfigured()) {
      return withProviderResult("SerpAPI flights", params, async (p) => {
        const data = await fetchSerpApiFlights(p)
        return { demo: false, source: "serpapi", data }
      })
    }

    if (isAmadeusConfigured()) {
      return withProviderResult("Amadeus flights", params, async (p) => {
        const data = await fetchAmadeusFlights(p)
        return { demo: false, source: "amadeus", data }
      })
    }

    throw unavailableError("flights")
  }, { coalesce: true })
}

export async function getActivitiesAvailability(params) {
  const { withCache, RedisKeys, TTL, stableHash } = await import("../utils/cacheHelpers.js")
  return withCache(RedisKeys.bookingActivities(stableHash(params)), TTL.BOOKING_SEARCH, async () => {
    if (isSerpApiConfigured()) {
      return withProviderResult("SerpAPI activities", params, async (p) => {
        const data = await fetchSerpApiActivities(p)
        return { demo: false, source: "serpapi", data }
      })
    }

    if (isGooglePlacesConfigured()) {
      return withProviderResult("Google Places activities", params, async (p) => {
        const data = await fetchGooglePlacesActivities(p)
        return { demo: false, source: "google-places", data }
      })
    }

    if (isAmadeusConfigured()) {
      return withProviderResult("Amadeus activities", params, async (p) => {
        const data = await fetchAmadeusActivities(p)
        return { demo: false, source: "amadeus", data }
      })
    }

    throw activitiesUnavailableError()
  }, { coalesce: true })
}

export async function getTrainsAvailability(params) {
  const { withCache, RedisKeys, TTL, stableHash } = await import("../utils/cacheHelpers.js")
  return withCache(RedisKeys.bookingTrain(stableHash(params)), TTL.BOOKING_SEARCH, async () => ({
    demo: true,
    source: "recommendations",
    data: getTrainRecommendations(params),
    warning: undefined,
  }), { coalesce: true })
}

export async function getBusesAvailability(params) {
  const { withCache, RedisKeys, TTL, stableHash } = await import("../utils/cacheHelpers.js")
  return withCache(RedisKeys.bookingBus(stableHash(params)), TTL.BOOKING_SEARCH, async () => ({
    demo: true,
    source: "recommendations",
    data: getBusRecommendations(params),
    warning: undefined,
  }), { coalesce: true })
}
