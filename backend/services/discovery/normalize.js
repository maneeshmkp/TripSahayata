function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function providerRating(value) {
  const n = num(value)
  if (n == null || n < 1 || n > 5) return null
  return n
}

function positiveAmount(value) {
  const n = num(value)
  if (n == null || n <= 0) return null
  return n
}

function httpsUrl(value) {
  const url = String(value || "")
  return url.startsWith("https://") ? url : null
}

function collectImages(item, extra = []) {
  const images = []
  const push = (value) => {
    const url = httpsUrl(typeof value === "string" ? value : value?.original_image || value?.thumbnail)
    if (!url || images.includes(url) || images.length >= 4) return
    images.push(url)
  }
  extra.forEach(push)
  push(item?.image)
  push(item?.thumbnail)
  push(item?.airlineLogo)
  if (Array.isArray(item?.images)) item.images.forEach(push)
  return images
}

function livePrice(source, demo) {
  return demo !== true && (source === "serpapi" || source === "amadeus")
}

export function paginate(items, { page = 1, limit = 10 } = {}) {
  const size = Math.min(20, Math.max(1, Number(limit) || 10))
  const current = Math.min(50, Math.max(1, Number(page) || 1))
  const start = (current - 1) * size
  const list = Array.isArray(items) ? items : []
  return {
    items: list.slice(start, start + size),
    page: current,
    limit: size,
    total: list.length,
    hasMore: start + size < list.length,
  }
}

export function parseDiscoveryQuery(query = {}) {
  const q = String(query.q || query.destination || "").trim()
  if (q.length < 2 || q.length > 80) {
    const err = new Error("Search text must be between 2 and 80 characters")
    err.statusCode = 400
    throw err
  }
  if (/[\u0000-\u001f]/.test(q)) {
    const err = new Error("Search text contains invalid characters")
    err.statusCode = 400
    throw err
  }
  const page = Number(query.page)
  const limit = Number(query.limit)
  return {
    q,
    page: Number.isFinite(page) ? page : 1,
    limit: Number.isFinite(limit) ? limit : 10,
  }
}

const CACHE_FIELDS = ["q", "page", "limit", "type", "origin", "date", "nights", "checkIn", "currency", "passengers"]

/** Shared cache identity. User ids and credentials are never part of the key. */
export function discoveryCacheIdentity(kind, params = {}) {
  const safe = { kind }
  for (const key of CACHE_FIELDS) {
    if (params[key] != null && params[key] !== "") safe[key] = params[key]
  }
  return safe
}

function placeType(value) {
  if (Array.isArray(value)) {
    const labels = value.filter((item) => typeof item === "string" && item.trim()).slice(0, 3)
    return labels.length ? labels.join(" · ") : ""
  }
  return typeof value === "string" ? value.trim() : ""
}

function formatHours(hours) {
  if (!hours) return null
  if (typeof hours === "string") {
    const text = hours.trim()
    return text ? text.slice(0, 240) : null
  }
  if (!Array.isArray(hours)) return null
  const lines = hours
    .slice(0, 7)
    .map((row) => {
      if (typeof row === "string") return row.trim()
      if (row && row.day && row.hours) return `${row.day}: ${row.hours}`.trim()
      return ""
    })
    .filter(Boolean)
  return lines.length ? lines.join(" · ").slice(0, 240) : null
}

export function normalizePlace(raw = {}, source = "serpapi") {
  const lat = num(raw.gps_coordinates?.latitude ?? raw.latitude ?? raw.location?.lat)
  const lng = num(raw.gps_coordinates?.longitude ?? raw.longitude ?? raw.location?.lng)
  const images = []
  const pushImage = (value) => {
    const url = typeof value === "string" ? value : value?.thumbnail
    if (typeof url !== "string" || !url || images.includes(url) || images.length >= 8) return
    images.push(url)
  }
  pushImage(raw.thumbnail)
  if (Array.isArray(raw.images)) raw.images.forEach(pushImage)
  const description = typeof raw.description === "string" ? raw.description.trim().slice(0, 600) : ""
  return {
    id: String(raw.place_id || raw.data_id || raw.id || ""),
    name: raw.title || raw.name || "",
    type: placeType(raw.type) || "place",
    location: lat != null && lng != null ? { lat, lng } : null,
    address: raw.address || null,
    rating: providerRating(raw.rating),
    reviewCount: num(raw.reviews ?? raw.reviewCount),
    priceLevel: typeof raw.price === "string" ? raw.price : null,
    images,
    description: description || null,
    website: httpsUrl(raw.website),
    dataId: raw.data_id ? String(raw.data_id).slice(0, 160) : null,
    openingHours: formatHours(raw.hours || raw.open_state),
    source,
    sourceId: String(raw.place_id || raw.data_id || raw.id || ""),
  }
}

export function normalizeHotel(item = {}, meta = {}) {
  const source = item.source || meta.source || null
  const priced = livePrice(source, meta.demo)
  return {
    id: String(item.id || ""),
    name: item.name || "",
    location: typeof item.location === "string" ? { name: item.location } : item.location || null,
    rating: providerRating(item.rating),
    reviewCount: num(item.reviewCount),
    price: priced ? positiveAmount(item.totalPrice ?? item.price) : null,
    currency: priced && positiveAmount(item.totalPrice ?? item.price) != null ? item.currency || null : null,
    priceBasis: item.priceBasis === "per_night" || item.priceBasis === "total_stay" ? item.priceBasis : null,
    images: collectImages(item),
    amenities: Array.isArray(item.amenities) ? item.amenities : [],
    cancellationPolicy: item.cancellationPolicy || null,
    bookingUrl: httpsUrl(item.bookingLink || item.bookingUrl),
    source,
    sourceId: String(item.id || ""),
    type: "hotel",
    coordinates: item.coordinates || null,
    googlePlaceId: item.googlePlaceId || null,
    googleRating: providerRating(item.googleRating),
    googleReviewCount: providerRating(item.googleRating) != null ? num(item.googleReviewCount) : null,
  }
}

export function normalizeActivity(item = {}, meta = {}) {
  const source = item.source || meta.source || null
  const priced = livePrice(source, meta.demo) && item.priceIsProvider === true
  const lat = num(item.latitude ?? item.location?.lat)
  const lng = num(item.longitude ?? item.location?.lng)
  return {
    id: String(item.id || ""),
    name: item.name || "",
    type: item.type || "activity",
    location: lat != null && lng != null ? { lat, lng, name: item.address || item.location || null } : item.destination ? { name: item.destination } : null,
    rating: providerRating(item.rating),
    reviewCount: num(item.reviewCount ?? item.reviews),
    price: priced ? positiveAmount(item.price) : null,
    currency: priced ? item.currency || null : null,
    priceLevel: typeof item.priceLevel === "string" && item.priceLevel.trim() ? item.priceLevel.trim().slice(0, 40) : null,
    duration: item.duration || null,
    images: collectImages(item),
    openingHours: item.nextSlot || null,
    bookingUrl: httpsUrl(item.bookingLink || item.bookingUrl),
    source,
    sourceId: String(item.id || ""),
  }
}

export function normalizeFlight(item = {}, meta = {}) {
  const source = item.source || meta.source || null
  const priced = livePrice(source, meta.demo)
  return {
    id: String(item.id || ""),
    name: item.airline || item.name || "Flight",
    type: "flight",
    origin: item.origin || item.originCode || null,
    originCode: item.originCode || null,
    destination: item.destination || item.destinationCode || null,
    destinationCode: item.destinationCode || null,
    departure: item.departure || null,
    arrival: item.arrival || null,
    servedPlace: item.servedPlace || null,
    airportNote: item.airportNote || null,
    price: priced && !item.isSearchFallback ? positiveAmount(item.price) : null,
    currency: priced && !item.isSearchFallback && positiveAmount(item.price) != null ? item.currency || null : null,
    bookingUrl: httpsUrl(item.bookingLink || item.bookingUrl),
    source,
    sourceId: String(item.id || ""),
    isSearchFallback: Boolean(item.isSearchFallback),
    images: collectImages(item),
  }
}

export function normalizeTransport(item = {}, meta = {}) {
  return {
    id: String(item.id || ""),
    name: item.name || item.operator || item.provider || "Transport",
    type: meta.kind || item.type || "transport",
    price: null,
    currency: null,
    duration: item.duration || null,
    bookingUrl: httpsUrl(item.bookingLink || item.bookingUrl),
    source: meta.source || item.source || "recommendations",
    sourceId: String(item.id || ""),
    demo: true,
  }
}
