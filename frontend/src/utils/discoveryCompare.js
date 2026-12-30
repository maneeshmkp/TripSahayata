const STORAGE_KEY = "travelplan-discovery-compare"
const MAX_ITEMS = 3

export function compareType(item) {
  if (item?.type === "meal") return "restaurant"
  return item?.type || "activity"
}

export function canCompare(current, item) {
  if (!item?.sourceId && !item?.id) return false
  if (!current.length) return true
  return compareType(current[0]) === compareType(item)
}

export function toggleCompare(current, item) {
  const id = item.sourceId || item.id
  const exists = current.some((row) => (row.sourceId || row.id) === id)
  if (exists) return current.filter((row) => (row.sourceId || row.id) !== id)
  if (!canCompare(current, item)) {
    const err = new Error("Compare items of the same type")
    err.code = "COMPARE_TYPE"
    throw err
  }
  if (current.length >= MAX_ITEMS) {
    const err = new Error("Compare up to 3 items")
    err.code = "COMPARE_LIMIT"
    throw err
  }
  return [
    ...current,
    {
      id: item.id || id,
      sourceId: item.sourceId || item.id,
      source: item.source || "",
      type: compareType(item),
      name: item.name || "",
      price: item.price ?? null,
      currency: item.currency || null,
      rating: item.rating ?? null,
      reviewCount: item.reviewCount ?? null,
      priceLevel: item.priceLevel || null,
      address: item.address || item.location?.name || "",
      location: item.location || null,
      bookingUrl: item.bookingUrl || null,
      amenities: Array.isArray(item.amenities) ? item.amenities.slice(0, 6) : [],
      cancellationPolicy: item.cancellationPolicy || null,
      duration: item.duration || null,
      image: item.images?.[0] || item.image || "",
    },
  ]
}

export function readCompare() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ITEMS) : []
  } catch {
    return []
  }
}

export function writeCompare(items) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)))
  } catch {
    /* private mode */
  }
}
