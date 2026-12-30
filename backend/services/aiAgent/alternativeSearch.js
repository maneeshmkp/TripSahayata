import { stayLock } from "./bookingGuard.js"

const MAX_CANDIDATES = 5
const DEFAULT_CANDIDATES = 3

const INDOOR = ["museum", "gallery", "mall", "market", "cinema", "theater", "theatre", "aquarium", "library"]
const OUTDOOR = ["beach", "park", "hike", "hiking", "garden", "trail", "viewpoint", "outdoor"]

export function classifySetting(item = {}) {
  const text = `${item.category || ""} ${item.name || ""} ${item.type || ""}`.toLowerCase()
  if (INDOOR.some((word) => text.includes(word))) return "indoor"
  if (OUTDOOR.some((word) => text.includes(word))) return "outdoor"
  return "unknown"
}

function haversineKm(a, b) {
  if (![a?.lat, a?.lng, b?.lat, b?.lng].every((n) => Number.isFinite(Number(n)))) return null
  const r = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * r * Math.asin(Math.min(1, Math.sqrt(h))) * 10) / 10
}

function pointOf(item) {
  const lat = Number(item?.location?.lat ?? item?.latitude)
  const lng = Number(item?.location?.lng ?? item?.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

export function bookingReplacement(bookings = [], type) {
  const lock = stayLock(bookings, type)
  if (!lock) return { allowed: true, status: null }
  if (lock.status === "confirmed" || lock.status === "completed") return { allowed: false, status: lock.status }
  return { allowed: true, status: "pending", needsConfirmation: true }
}

export function expenseWarning(expenses, name) {
  const items = expenses?.items || []
  const hit = items.find((row) => name && String(row.description || "").toLowerCase().includes(String(name).toLowerCase()))
  if (!hit) return null
  return "This item already has a recorded expense. Replacing the plan will not change or delete that expense."
}

function sameName(candidate, current) {
  return String(candidate.name || "").trim().toLowerCase() === String(current.name || "").trim().toLowerCase()
}

function livePrice(item) {
  const price = item?.price
  return price == null || price === "" ? null : Number(price)
}

export function rankAlternatives({ current, candidates = [], mode, setting, limit = DEFAULT_CANDIDATES }) {
  const cap = Math.min(MAX_CANDIDATES, Math.max(1, Number(limit) || DEFAULT_CANDIDATES))
  const currentPrice = current?.price == null ? null : Number(current.price)
  const currentPoint = pointOf(current)
  const priced = []
  const unpriced = []

  for (const candidate of candidates) {
    if (!candidate?.name || sameName(candidate, current)) continue
    const price = livePrice(candidate)
    const row = { ...candidate, price, currency: price == null ? null : candidate.currency || null }
    if (price == null) unpriced.push(row)
    else priced.push(row)
  }

  if (mode === "cheaper") {
    if (currentPrice == null || !Number.isFinite(currentPrice)) {
      return {
        candidates: [],
        reason: "missing_price",
        message: "The current item has no price, so a cheaper comparison cannot be made.",
      }
    }
    const cheaper = priced.filter((row) => row.price < currentPrice)
    if (!cheaper.length) {
      return {
        candidates: [],
        unpricedCount: unpriced.length,
        reason: unpriced.length ? "missing_candidate_price" : "none",
        message: unpriced.length
          ? "I found alternatives, but the provider did not return comparable prices."
          : "I couldn't find an option with a lower provider-reported price.",
      }
    }
    const ranked = cheaper
      .map((row) => {
        const distanceKm = haversineKm(currentPoint, pointOf(row))
        const reasons = ["Lower provider-reported price."]
        if (distanceKm != null) reasons.push("Distance is estimated from available coordinates.")
        return { ...row, distanceKm, reasons, priceDifference: Math.round((row.price - currentPrice) * 100) / 100 }
      })
      .sort((a, b) => a.price - b.price || (a.distanceKm ?? 999) - (b.distanceKm ?? 999))
      .slice(0, cap)
    return { candidates: ranked, reason: "ok", message: "These options have provider-reported prices lower than the current item." }
  }

  if (mode === "similar") {
    const category = String(current.category || current.type || "").toLowerCase()
    const matched = candidates.filter((row) => {
      if (!row?.name || sameName(row, current)) return false
      const text = `${row.category || ""} ${row.type || ""} ${row.name || ""}`.toLowerCase()
      return category && text.includes(category)
    })
    if (!matched.length) {
      return { candidates: [], reason: "none", message: "I couldn't find a similar option from the available category data." }
    }
    return {
      candidates: matched.slice(0, cap).map((row) => ({
        ...row,
        price: livePrice(row),
        reasons: ["Similar based on category. This is not an exact match."],
      })),
      reason: "ok",
      message: "Similar based on category, and rating or price only where the provider sent them.",
    }
  }

  if (mode === "weather") {
    const indoor = candidates.filter((row) => row?.name && !sameName(row, current) && classifySetting(row) === "indoor")
    if (!indoor.length) {
      return { candidates: [], reason: "none", message: "I couldn't find a suitable indoor alternative with the available data." }
    }
    return {
      candidates: indoor.slice(0, cap).map((row) => ({
        ...row,
        price: livePrice(row),
        setting: "indoor",
        reasons: ["Classified indoor from the name or category. Unknown places were not used."],
      })),
      reason: "ok",
      message: "These are indoor based on name or category. Prices are shown only when the provider sent one.",
    }
  }

  return { candidates: [], reason: "unsupported", message: "This alternative type is not supported." }
}

export function assessForecast(forecast) {
  if (!forecast) return { usable: false, demo: false, message: "I couldn't retrieve a reliable forecast, so I haven't changed the itinerary." }
  if (forecast.demo) {
    return { usable: false, demo: true, message: "Only a demo forecast is available, so I haven't changed the itinerary." }
  }
  return { usable: true, demo: false, condition: forecast.condition || forecast.summary || "" }
}

export function tripHotel(context, dayNumber) {
  const day = (context?.days || []).find((row) => Number(row.dayNumber) === Number(dayNumber)) || context?.days?.[0]
  if (!day?.hotel?.name) return null
  return {
    dayNumber: day.dayNumber,
    name: day.hotel.name,
    price: day.hotel.plannedCost == null ? null : Number(day.hotel.plannedCost),
    currency: day.hotel.currency || context.trip?.budget?.currency || null,
    location: day.hotel.location ? { name: day.hotel.location, lat: day.hotel.latitude, lng: day.hotel.longitude } : null,
  }
}

export function tripActivity(context, dayNumber, { outdoorOnly = false, match = "" } = {}) {
  const day = (context?.days || []).find((row) => Number(row.dayNumber) === Number(dayNumber)) || context?.days?.[0]
  const activities = day?.activities || []
  const picked = activities.find((activity) => {
    if (match && !String(activity.name).toLowerCase().includes(match)) return false
    if (outdoorOnly && classifySetting(activity) !== "outdoor") return false
    return true
  })
  if (!picked) return null
  return {
    dayNumber: day.dayNumber,
    id: picked.id,
    name: picked.name,
    category: picked.category,
    time: picked.time,
    price: picked.cost == null || Number(picked.cost) <= 0 ? null : Number(picked.cost),
    currency: context.trip?.budget?.currency || null,
    latitude: picked.latitude,
    longitude: picked.longitude,
  }
}

export function hotelStayOperations(dayNumbers, candidate) {
  const days = [...new Set((Array.isArray(dayNumbers) ? dayNumbers : [dayNumbers]).map(Number))]
    .filter((day) => Number.isInteger(day) && day > 0)
  return days.flatMap((dayNumber) => hotelOperations(dayNumber, candidate))
}

export function hotelOperations(dayNumber, candidate) {
  return [{
    action: "replace_hotel",
    dayNumber,
    hotel: {
      name: candidate.name,
      location: candidate.address || candidate.location?.name || candidate.name,
      plannedCost: candidate.price,
      currency: candidate.currency || "",
      discovery: {
        source: String(candidate.source || "").slice(0, 40),
        sourceId: String(candidate.sourceId || candidate.id || "").slice(0, 120),
        provider: String(candidate.source || "").slice(0, 40),
        url: String(candidate.bookingUrl || "").startsWith("https://") ? candidate.bookingUrl : "",
      },
    },
  }]
}

export function activityOperations(current, candidate) {
  return [
    { action: "remove_activity", activityId: current.id, activityName: current.name },
    {
      action: "add_activity",
      dayNumber: current.dayNumber,
      activity: {
        name: candidate.name,
        description: candidate.address || candidate.name,
        time: current.time || "10:00",
        location: candidate.address || candidate.location?.name || candidate.name,
        category: "sightseeing",
        cost: candidate.price == null ? undefined : candidate.price,
        discovery: {
          source: String(candidate.source || "").slice(0, 40),
          sourceId: String(candidate.sourceId || candidate.id || "").slice(0, 120),
          provider: String(candidate.source || "").slice(0, 40),
          url: "",
          currency: candidate.currency || "",
        },
      },
    },
  ]
}

export async function collectAlternatives({ search, current, mode, limit }) {
  let result
  try {
    result = await search()
  } catch (err) {
    const timeout = err?.statusCode === 504 || /timeout/i.test(err?.message || "")
    return {
      candidates: [],
      providerCalls: 1,
      reason: timeout ? "timeout" : "unavailable",
      message: timeout
        ? "The discovery provider timed out, so I haven't changed the itinerary."
        : "Discovery is unavailable, so I haven't changed the itinerary.",
    }
  }
  const ranked = rankAlternatives({
    current,
    candidates: result?.items || [],
    mode,
    limit,
  })
  return {
    ...ranked,
    providerCalls: 1,
    source: result?.source || null,
    demo: Boolean(result?.demo),
    cached: Boolean(result?.cached),
  }
}
