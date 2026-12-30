import { isSerpApiConfigured, searchGoogleMapsPlace } from "../serpApiClient.js"
import { searchActivities, searchHotels, searchPlaces } from "../discovery/discoveryService.js"
import { normalizePlace } from "../discovery/normalize.js"
import { getNearbyPlaces } from "../nearbyPlacesService.js"
import { withCache, RedisKeys, TTL, stableHash } from "../../utils/cacheHelpers.js"
import { logExternal } from "../../logger/index.js"
import { recordDomainEvent, recordPlaceMetric } from "../monitoring/metricsStore.js"
import { llmChatJson } from "../aiService.js"
import { cleanPlaceId, parsePlaceSlug, placeCacheIdentity, placeSlug } from "./placeIdentity.js"
import {
  EMPTY_REVIEWS,
  breadcrumbs,
  evidenceIsSufficient,
  groupExperiences,
  knowBefore,
  lowestListedPrice,
  placeEvidence,
  providerHighlights,
  publicNearby,
  publicPlace,
  sanitizePlaceSummary,
} from "./placeView.js"

function fail(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function languageOf(value) {
  return value === "es" || value === "pt" ? value : "en"
}

function matchPlace(items, { id, tail, query }) {
  const byId = items.find((item) => id && (item.id === id || item.sourceId === id))
  if (byId) return byId
  const byTail = items.find((item) => tail && String(item.id || "").replace(/[^a-z0-9]/gi, "").toLowerCase().endsWith(tail))
  if (byTail) return byTail
  const needle = String(query || "").trim().toLowerCase()
  if (!needle) return null
  return (
    items.find((item) => String(item.name || "").toLowerCase() === needle) ||
    items.find((item) => String(item.name || "").toLowerCase().includes(needle)) ||
    null
  )
}

async function placeFromProvider({ id, query, hl }) {
  if (!id || !isSerpApiConfigured()) return null
  const dataId = id.startsWith("0x") ? id : ""
  const placeId = dataId ? "" : id
  try {
    const data = await searchGoogleMapsPlace({ placeId, dataId, hl })
    const raw = data?.place_results
    if (!raw || typeof raw !== "object" || !raw.title) return null
    const place = publicPlace(normalizePlace({ ...raw, type: raw.type || "attraction" }, "serpapi"))
    if (!place.name) return null
    return place
  } catch (err) {
    logExternal.warn("place detail provider failed", { message: String(err?.message || "provider").slice(0, 160) })
    return null
  }
}

async function placeFromSearch({ id, tail, query, nameQuery, hl }) {
  const searches = [...new Set([query, nameQuery].map((value) => String(value || "").trim()).filter((value) => value.length >= 2))]
  for (const search of searches) {
    const page = await searchPlaces({ q: search, page: 1, limit: 20, hl }, "attraction")
    const match = matchPlace(page.items || [], { id, tail, query: nameQuery || search })
    if (match) return publicPlace({ ...match, type: "attraction" })
  }
  return null
}

async function loadPlaceRecord({ id, tail, query, nameQuery, hl }) {
  const identity = placeCacheIdentity({ id, q: `${query}|${nameQuery || ""}`, hl })
  return withCache(
    RedisKeys.placeExperience(stableHash(identity)),
    TTL.DISCOVERY_PLACES,
    async () => {
      const detailed = await placeFromProvider({ id, query, hl })
      if (detailed) return detailed
      return placeFromSearch({ id, tail, query, nameQuery, hl })
    },
    { coalesce: true },
  )
}

async function loadExperiences(name, hl) {
  if (!name || name.length < 2) {
    return { items: [], groups: [], page: 1, limit: 8, total: 0, hasMore: false, warning: null, error: false }
  }
  try {
    const page = await searchActivities({ q: name.slice(0, 80), page: 1, limit: 8, hl })
    const items = Array.isArray(page.items) ? page.items.slice(0, 8) : []
    return {
      items,
      groups: groupExperiences(items),
      page: page.page || 1,
      limit: page.limit || 8,
      total: page.total || items.length,
      hasMore: Boolean(page.hasMore),
      warning: page.warning || null,
      source: page.source || null,
      error: false,
    }
  } catch (err) {
    logExternal.warn("place experiences failed", { message: String(err?.message || "provider").slice(0, 160) })
    return {
      items: [],
      groups: [],
      page: 1,
      limit: 8,
      total: 0,
      hasMore: false,
      warning: "We couldn't load experiences right now.",
      error: true,
    }
  }
}

async function loadHotels(name) {
  if (!name || name.length < 2) return { items: [], warning: null, error: false }
  try {
    const page = await searchHotels({ q: name.slice(0, 80), page: 1, limit: 4 })
    return {
      items: Array.isArray(page.items) ? page.items.slice(0, 4) : [],
      warning: page.warning || null,
      source: page.source || null,
      error: false,
    }
  } catch (err) {
    logExternal.warn("place hotels failed", { message: String(err?.message || "provider").slice(0, 160) })
    return { items: [], warning: "We couldn't load nearby stays right now.", error: true }
  }
}

async function loadNearby(place) {
  const lat = place.location?.lat
  const lng = place.location?.lng
  if (lat == null || lng == null) {
    const empty = (category) => ({ category, items: [], source: null, demo: false, warning: null })
    return { restaurants: empty("restaurant"), attractions: empty("attraction") }
  }
  const base = {
    latitude: lat,
    longitude: lng,
    destination: place.name,
    locationSource: "trip",
    limit: 6,
    maxRadiusKm: 8,
  }
  const [restaurants, attractions] = await Promise.all([
    getNearbyPlaces({ ...base, type: "restaurant" }).catch(() => null),
    getNearbyPlaces({ ...base, type: "attraction" }).catch(() => null),
  ])
  return {
    restaurants: publicNearby(restaurants, "restaurant"),
    attractions: publicNearby(attractions, "attraction"),
  }
}

function seoFor(place) {
  const where = place.address ? ` — ${place.address}` : ""
  const description = (place.description || `${place.name}${where}`).slice(0, 180)
  return {
    title: place.name,
    description,
  }
}

function readPlaceQuery({ slug, id, q, hl }) {
  const parsed = parsePlaceSlug(slug)
  const placeId = cleanPlaceId(id)
  if (q && (String(q).length < 2 || String(q).length > 80 || /[\u0000-\u001f]/.test(String(q)))) {
    throw fail("Search text must be between 2 and 80 characters", 400)
  }
  const nameQuery = parsed.nameQuery.slice(0, 80)
  const query = String(q || nameQuery || "").trim().slice(0, 80)
  return { parsed, placeId, query, nameQuery, language: languageOf(hl) }
}

async function resolvePlace({ slug, id, q, hl }) {
  const { parsed, placeId, query, nameQuery, language } = readPlaceQuery({ slug, id, q, hl })
  const place = await loadPlaceRecord({ id: placeId, tail: parsed.tail, query, nameQuery, hl: language })
  if (!place?.name) throw fail("This place is not available from the current providers.", 404)
  return { place, language }
}

export async function getPlaceExperience({ slug, id, q, hl } = {}) {
  const started = Date.now()
  recordPlaceMetric("requests")
  let place
  let language
  try {
    const resolved = await resolvePlace({ slug, id, q, hl })
    place = resolved.place
    language = resolved.language
  } catch (err) {
    recordDomainEvent("place", false, err?.message)
    logExternal.warn("place page failed", {
      latencyMs: Date.now() - started,
      message: String(err?.message || "unknown").slice(0, 180),
    })
    throw err.statusCode ? err : fail("This place could not be loaded.", 502)
  }

  const [experiences, hotels, nearby] = await Promise.all([
    loadExperiences(place.name, language),
    loadHotels(place.name),
    loadNearby(place),
  ])
  const partial = Boolean(experiences.error || hotels.error)
  if (partial) recordPlaceMetric("partial")
  recordDomainEvent("place", true)
  logExternal.info("place page", {
    event: partial ? "place_page_partial_failure" : "place_page_success",
    latencyMs: Date.now() - started,
  })

  const fromPrice = lowestListedPrice(experiences.items)
  return {
    slug: placeSlug(place.name, place.sourceId || place.id),
    place,
    breadcrumbs: breadcrumbs(place),
    know: knowBefore(place),
    fromPrice: fromPrice ? { amount: fromPrice.price, currency: fromPrice.currency } : null,
    experiences,
    hotels,
    nearby,
    reviews: EMPTY_REVIEWS,
    photos: {
      provider: Array.isArray(place.images) ? place.images.slice(0, 8) : [],
      travelers: [],
      travelerUpload: false,
    },
    tips: [],
    questions: [],
    seo: seoFor(place),
    partial,
  }
}

const SUMMARY_SYSTEM = `You write a short traveler note from the JSON evidence only.
Output JSON: {"summary":"string","highlights":[{"label":"string","value":"string"}]}
Rules:
- Use only facts present in the evidence.
- Do not invent prices, ratings, review counts, opening hours, awards, durations, crowd levels, or travel times.
- If a fact is null, omit it.
- Do not present the note as an official fact. The summary is an AI restatement.
- If the evidence is too thin, return {"summary":"","highlights":[]}.`

export async function getPlaceSummary({ slug, id, q, hl, language } = {}) {
  const { place } = await resolvePlace({ slug, id, q, hl })
  const evidence = placeEvidence(place)
  if (!evidenceIsSufficient(evidence)) {
    recordPlaceMetric("aiSummaryFail")
    return {
      status: "insufficient",
      summary: null,
      highlights: [],
      generated: false,
      message: "Not enough recent information to determine this.",
      evidence,
    }
  }
  try {
    const result = await llmChatJson({
      system: SUMMARY_SYSTEM,
      user: JSON.stringify(evidence),
      language: languageOf(language || hl),
    })
    if (result?.demo || !result?.parsed) {
      recordPlaceMetric("aiSummaryFail")
      return {
        status: "unavailable",
        summary: null,
        highlights: providerHighlights(evidence),
        generated: false,
        message: "AI summary is unavailable. These lines are provider fields, not a generated summary.",
        evidence,
      }
    }
    const clean = sanitizePlaceSummary(result.parsed, evidence)
    recordPlaceMetric(clean.generated ? "aiSummaryOk" : "aiSummaryFail")
    return { ...clean, evidence }
  } catch (err) {
    recordPlaceMetric("aiSummaryFail")
    logExternal.warn("place summary failed", { message: String(err?.message || "ai").slice(0, 160) })
    return {
      status: "unavailable",
      summary: null,
      highlights: providerHighlights(evidence),
      generated: false,
      message: "AI summary is unavailable. These lines are provider fields, not a generated summary.",
      evidence,
    }
  }
}
