const STYLE_LABELS = {
  beach: "Beach",
  mountain: "Mountains",
  cultural: "Culture",
  food: "Food",
  adventure: "Adventure",
  nature: "Nature",
  spiritual: "Spiritual",
  history: "History",
  family: "Family",
  luxury: "Luxury",
  budget: "Budget",
  solo: "Solo",
  snowfall: "Snow",
  romantic: "Romantic",
}

export function stylesFromDestinations(destinations = []) {
  const counts = new Map()
  for (const dest of destinations) {
    for (const tag of dest.tags || []) {
      const key = String(tag).toLowerCase()
      if (!STYLE_LABELS[key]) continue
      counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([id, count]) => ({ id, label: STYLE_LABELS[id], count }))
}

export function destinationsForStyle(destinations = [], style, limit = 6) {
  const list = style
    ? destinations.filter((dest) => (dest.tags || []).some((tag) => String(tag).toLowerCase() === style))
    : destinations
  return list.slice(0, limit)
}

export function availableSorts(items = []) {
  const sorts = ["default"]
  if (items.some((item) => item?.rating != null)) sorts.push("rating")
  if (items.some((item) => item?.price != null)) sorts.push("price")
  return sorts
}

export function sortDiscoveryItems(items = [], sort) {
  const list = [...items]
  if (sort === "rating") {
    list.sort((a, b) => {
      if (a.rating == null && b.rating == null) return 0
      if (a.rating == null) return 1
      if (b.rating == null) return -1
      return b.rating - a.rating
    })
  }
  if (sort === "price") {
    list.sort((a, b) => {
      if (a.price == null && b.price == null) return 0
      if (a.price == null) return 1
      if (b.price == null) return -1
      return a.price - b.price
    })
  }
  return list
}

export function discoveryErrorMessage(err) {
  const raw = err?.response?.data?.message
  if (typeof raw === "string" && raw.length > 0 && raw.length < 160 && !/https?:|mongodb|axios|econn|stack/i.test(raw)) {
    return raw
  }
  return "Discovery is temporarily unavailable."
}
