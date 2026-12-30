const PUBLIC_PLACE_FIELDS = [
  "id",
  "name",
  "type",
  "location",
  "address",
  "rating",
  "reviewCount",
  "priceLevel",
  "images",
  "description",
  "website",
  "openingHours",
  "source",
  "sourceId",
]

export function publicPlace(place = {}) {
  const next = {}
  for (const key of PUBLIC_PLACE_FIELDS) {
    if (place[key] !== undefined) next[key] = place[key]
  }
  if (!next.type) next.type = "attraction"
  return next
}

export function addressParts(address) {
  if (typeof address !== "string" || !address.trim()) return []
  return address
    .split(",")
    .map((part) => part.replace(/\b\d{4,8}\b/g, "").trim())
    .filter((part) => part && !/^\d{3,8}$/.test(part))
    .slice(-3)
}

export function breadcrumbs(place) {
  const crumbs = [
    { label: "Discover", href: "/discover" },
    { label: "Attractions", href: "/discover/attractions" },
  ]
  for (const part of addressParts(place.address)) {
    crumbs.push({ label: part })
  }
  if (place.name) crumbs.push({ label: place.name })
  return crumbs
}

export function knowBefore(place) {
  const blocks = []
  if (place.openingHours) blocks.push({ id: "hours", label: "Opening hours", value: place.openingHours })
  if (place.address) blocks.push({ id: "address", label: "Address", value: place.address })
  if (place.priceLevel) blocks.push({ id: "price", label: "Price level", value: place.priceLevel })
  if (place.website) blocks.push({ id: "website", label: "Official site", value: place.website, href: place.website })
  if (place.description) blocks.push({ id: "notes", label: "From the provider", value: place.description })
  return blocks
}

export function groupExperiences(items = []) {
  const groups = new Map()
  for (const item of items) {
    const key = String(item?.type || "experience").slice(0, 40) || "experience"
    if (!groups.has(key)) groups.set(key, [])
    const list = groups.get(key)
    if (list.length < 8) list.push(item)
  }
  return [...groups.entries()].slice(0, 6).map(([category, rows]) => ({ category, items: rows }))
}

export function lowestListedPrice(items = []) {
  const priced = items.filter((item) => item?.price != null && item.currency)
  if (!priced.length) return null
  return priced.reduce((best, item) => (item.price < best.price ? item : best))
}

export function publicNearby(result, category) {
  if (!result || result.demo) {
    return {
      category,
      items: [],
      source: null,
      demo: false,
      warning: "Nearby places are not available from a live provider.",
    }
  }
  const items = (Array.isArray(result.data) ? result.data : []).slice(0, 6).map((row) => ({
    id: String(row.id || row.name || ""),
    name: row.name || "",
    category: row.category || category,
    rating: Number.isFinite(Number(row.rating)) ? Number(row.rating) : null,
    reviewCount: Number.isFinite(Number(row.reviews)) ? Number(row.reviews) : null,
    address: row.address || null,
    location:
      Number.isFinite(Number(row.latitude)) && Number.isFinite(Number(row.longitude))
        ? { lat: Number(row.latitude), lng: Number(row.longitude) }
        : null,
    distanceKm: Number.isFinite(Number(row.distanceKm)) ? Number(row.distanceKm) : null,
    mapsUrl: typeof row.mapsUrl === "string" && row.mapsUrl.startsWith("https://") ? row.mapsUrl : null,
    source: result.source || null,
  }))
  return {
    category,
    items,
    source: result.source || null,
    demo: false,
    warning: result.warning || null,
  }
}

export function placeEvidence(place = {}) {
  return {
    name: place.name || "",
    type: place.type || "attraction",
    address: place.address || null,
    rating: place.rating ?? null,
    reviewCount: place.reviewCount ?? null,
    openingHours: place.openingHours || null,
    priceLevel: place.priceLevel || null,
    description: place.description || null,
  }
}

export function evidenceIsSufficient(evidence) {
  if (!evidence?.name) return false
  return Boolean(evidence.description || evidence.openingHours || evidence.address)
}

function numbersIn(text) {
  return String(text || "").match(/\d+(?:[.,]\d+)?/g) || []
}

export function hasUnsupportedNumber(text, evidence) {
  const allowed = JSON.stringify(evidence ?? {})
  return numbersIn(text).some((value) => !allowed.includes(value))
}

export function sanitizePlaceSummary(parsed, evidence) {
  if (!evidenceIsSufficient(evidence)) {
    return {
      status: "insufficient",
      summary: null,
      highlights: [],
      generated: false,
      message: "Not enough recent information to determine this.",
    }
  }
  const highlights = []
  const rows = Array.isArray(parsed?.highlights) ? parsed.highlights : []
  for (const row of rows.slice(0, 6)) {
    const label = String(row?.label || "").trim().slice(0, 40)
    const value = String(row?.value || "").trim().slice(0, 80)
    if (!label || !value || hasUnsupportedNumber(value, evidence)) continue
    highlights.push({ label, value })
  }
  const summary = typeof parsed?.summary === "string" ? parsed.summary.trim().slice(0, 500) : ""
  if (!summary || hasUnsupportedNumber(summary, evidence)) {
    return {
      status: highlights.length ? "partial" : "insufficient",
      summary: null,
      highlights,
      generated: false,
      message: highlights.length ? null : "Not enough recent information to determine this.",
    }
  }
  return {
    status: "ok",
    summary,
    highlights,
    generated: true,
    message: null,
  }
}

export function providerHighlights(evidence) {
  const highlights = []
  if (evidence.address) highlights.push({ label: "Location", value: evidence.address.slice(0, 80) })
  if (evidence.openingHours) highlights.push({ label: "Hours", value: evidence.openingHours.slice(0, 80) })
  if (evidence.priceLevel) highlights.push({ label: "Price level", value: evidence.priceLevel })
  return highlights
}

export const EMPTY_REVIEWS = Object.freeze({
  available: false,
  reason: "place_reviews_are_not_stored",
  summary: null,
  distribution: null,
  items: [],
  mentions: [],
})
