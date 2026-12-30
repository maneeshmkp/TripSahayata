const cache = new Map()
const CACHE_MS = 10 * 60 * 1000
const MAX_LOOKUPS = 5
const MAX_DISTANCE_KM = 1.5

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

function candidatePoint(candidate) {
  const lat = Number(candidate?.geometry?.location?.lat)
  const lng = Number(candidate?.geometry?.location?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

function namesAgree(hotelName, candidateName) {
  if (!hotelName || !candidateName) return false
  if (hotelName === candidateName) return true
  const shorter = Math.min(hotelName.length, candidateName.length)
  const longer = Math.max(hotelName.length, candidateName.length)
  if (shorter < 8 || shorter / longer < 0.8) return false
  return candidateName.includes(hotelName) || hotelName.includes(candidateName)
}

function cityAgrees(hotel, candidate) {
  const city = normalizeName(hotel.destination || hotel.location).split(" ")[0]
  if (!city || city.length < 3) return false
  const address = normalizeName(candidate?.formatted_address || candidate?.vicinity)
  return address.includes(city)
}

export function cacheKeyForHotel(hotel) {
  const lat = hotel?.coordinates?.lat ?? ""
  const lng = hotel?.coordinates?.lng ?? ""
  return `${normalizeName(hotel?.name)}|${normalizeName(hotel?.destination || hotel?.location)}|${lat}|${lng}`
}

/** Pick one Google Place only when the name and location agree. Ambiguous results match nothing. */
export function matchHotelToGooglePlace(hotel, candidates) {
  const hotelName = normalizeName(hotel?.name)
  if (!hotelName) return null
  const hotelPoint = hotel?.coordinates?.lat != null ? hotel.coordinates : null
  const accepted = []
  for (const candidate of candidates || []) {
    const placeId = String(candidate?.place_id || "").trim()
    if (!placeId || /\s/.test(placeId) || placeId === String(hotel?.id || "")) continue
    if (placeId.startsWith("mock")) continue
    if (!namesAgree(hotelName, normalizeName(candidate?.name))) continue
    const point = candidatePoint(candidate)
    let distanceKm = null
    if (hotelPoint && point) {
      distanceKm = haversineKm(hotelPoint, point)
      if (distanceKm > MAX_DISTANCE_KM) continue
    } else if (hotelPoint && !point) {
      continue
    } else if (!cityAgrees(hotel, candidate)) {
      continue
    }
    accepted.push({
      placeId,
      name: candidate.name,
      distanceKm,
      exact: normalizeName(candidate.name) === hotelName,
      rating: candidate.rating,
      reviewCount: candidate.user_ratings_total,
    })
  }
  if (accepted.length === 1) return accepted[0]
  if (accepted.length > 1) {
    const exact = accepted.filter((row) => row.exact && row.distanceKm != null)
    if (exact.length === 1) {
      const nearestOther = Math.min(
        ...accepted.filter((row) => row !== exact[0]).map((row) => row.distanceKm ?? MAX_DISTANCE_KM),
      )
      if (exact[0].distanceKm <= 0.3 && nearestOther - exact[0].distanceKm >= 0.6) return exact[0]
    }
  }
  return null
}

function validRating(value) {
  const rating = Number(value)
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return null
  return rating
}

function applyMatch(hotel, match) {
  const rating = match ? validRating(match.rating) : null
  const reviews = Number(match?.reviewCount)
  return {
    ...hotel,
    googlePlaceId: rating != null ? match.placeId : match?.placeId || null,
    googleRating: rating,
    googleReviewCount: rating != null && Number.isFinite(reviews) && reviews >= 0 ? Math.round(reviews) : null,
  }
}

export function clearHotelGoogleRatingCache() {
  cache.clear()
}

export async function enrichHotelsWithGoogleRatings(hotels, { search, limit = MAX_LOOKUPS } = {}) {
  const rows = Array.isArray(hotels) ? hotels : []
  const enriched = []
  let lookups = 0
  for (const hotel of rows) {
    if (typeof search !== "function" || lookups >= limit) {
      enriched.push(applyMatch(hotel, null))
      continue
    }
    const key = cacheKeyForHotel(hotel)
    const cached = cache.get(key)
    if (cached && Date.now() - cached.at < CACHE_MS) {
      enriched.push(applyMatch(hotel, cached.match))
      continue
    }
    lookups += 1
    try {
      const candidates = await search(hotel)
      const match = matchHotelToGooglePlace(hotel, candidates)
      cache.set(key, { at: Date.now(), match })
      enriched.push(applyMatch(hotel, match))
    } catch {
      cache.set(key, { at: Date.now(), match: null })
      enriched.push(applyMatch(hotel, null))
    }
  }
  return enriched
}
