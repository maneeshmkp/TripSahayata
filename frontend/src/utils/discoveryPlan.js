export function shown(value) {
  if (value == null || value === "") return "Not provided"
  return String(value)
}

export function saveBody(item) {
  const verifiedGoogle = item?.type === "hotel" && item.googlePlaceId && Number(item.googleRating) >= 1 && Number(item.googleRating) <= 5
  return {
    type: item.type === "meal" ? "restaurant" : item.type || "activity",
    name: item.name,
    source: verifiedGoogle ? "google-places" : item.source || "discovery",
    sourceId: verifiedGoogle ? item.googlePlaceId : item.sourceId || item.id,
    image: item.images?.[0] || item.image || "",
    address: item.address || item.location?.name || "",
    location: item.location || null,
    rating: verifiedGoogle ? Number(item.googleRating) : item.type === "hotel" ? null : item.rating ?? null,
    reviewCount: verifiedGoogle ? item.googleReviewCount ?? null : item.type === "hotel" ? null : item.reviewCount ?? null,
    price: item.price ?? null,
    currency: item.currency || null,
    priceLevel: item.priceLevel || null,
    bookingUrl: item.bookingUrl || null,
    provider: item.provider || item.source || "",
  }
}

export function planBody(item, { dayNumber, time, allowDuplicate = false }) {
  return {
    type: item.type === "meal" ? "restaurant" : item.type,
    dayNumber,
    time,
    allowDuplicate,
    item: saveBody(item),
  }
}

export function planMessage(result) {
  if (result?.duplicate) return "This item is already planned on that day."
  if (result?.expenseCountUnchanged === false) return "Planned, but an expense count changed unexpectedly."
  return "Added to the trip as a plan, not a booking."
}
