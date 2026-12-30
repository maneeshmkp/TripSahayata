const COUNTRIES = new Set(["india"])

const REGIONS = new Set([
  "kashmir",
  "jammu and kashmir",
  "jammu & kashmir",
  "himachal pradesh",
  "himachal",
  "uttarakhand",
  "uttar pradesh",
  "rajasthan",
  "maharashtra",
  "karnataka",
  "kerala",
  "tamil nadu",
  "punjab",
])

function partsOf(destination) {
  return String(destination || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
}

/**
 * A destination search names one place. A saved trip title that lists several
 * cities, such as Jammu, Katra, and Srinagar together, is not that place.
 */
export function destinationMatchesQuery(destination, query) {
  const label = String(destination || "").trim()
  const q = String(query || "").trim().toLowerCase()
  if (!label || q.length < 2) return false
  if (label.toLowerCase() === q) return true

  const parts = partsOf(label)
  const places = parts.filter((part) => {
    const token = part.toLowerCase()
    return !COUNTRIES.has(token) && !REGIONS.has(token)
  })
  if (places.length !== 1) return false
  if (places[0].toLowerCase() === q) return true
  return REGIONS.has(q) && parts.some((part) => part.toLowerCase() === q)
}
