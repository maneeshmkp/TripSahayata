/**
 * Deterministic hotel refinement. Explanations use only provider fields.
 * Tripadvisor-style private review data is not available here.
 */

const PREFERENCES = [
  ["cheapest_decent", /\bcheapest decent\b/i],
  ["value", /\bvalue for money\b|\bbest value\b/i],
  ["cheapest_available", /\bcheapest available\b|\blowest price\b|\bcheapest\b/i],
  ["best_rated", /\bbest rated\b|\bhighest rated\b/i],
  ["houseboat", /\bhouseboats?\b/i],
  ["hostel", /\bhostels?\b/i],
  ["standard", /\bstandard hotel\b|\bstandard stay\b/i],
  ["midrange", /\bmid[- ]range\b/i],
  ["budget", /\bbudget\b/i],
  ["luxury", /\bluxury\b/i],
  ["amenities", /\bmore amenities\b|\bamenities\b/i],
  ["location", /\bbetter location\b|\bby location\b/i],
  ["more_comfort", /\bmore comfort\b|\bmore comfortable\b|\bbetter comfort\b/i],
  ["compare", /\bcompare\b/i],
]

export function detectHotelPreference(text) {
  const value = String(text || "")
  for (const [name, pattern] of PREFERENCES) {
    if (pattern.test(value)) return name
  }
  return ""
}

export function hotelSearchQuery(preference, destination) {
  const city = String(destination || "").trim()
  if (!city) return ""
  if (preference === "houseboat") return `houseboats in ${city}`
  if (preference === "hostel") return `hostels in ${city}`
  if (preference === "luxury") return `luxury hotels in ${city}`
  return ""
}

export function providerPrice(hotel) {
  for (const value of [hotel?.price, hotel?.pricePerNight, hotel?.totalPrice]) {
    const amount = Number(value)
    if (Number.isFinite(amount) && amount > 0) return amount
  }
  return null
}

function positiveAmount(value) {
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

export function comparableStayPrice(hotel) {
  const nightly = positiveAmount(hotel?.pricePerNight) ?? (hotel?.priceBasis === "per_night" ? positiveAmount(hotel?.price) : null)
  const total = positiveAmount(hotel?.totalPrice) ?? (hotel?.priceBasis === "total_stay" ? positiveAmount(hotel?.price) : null)
  if (nightly != null) return { amount: nightly, basis: "per_night" }
  if (total != null) return { amount: total, basis: "total_stay" }
  const unspecified = positiveAmount(hotel?.price)
  return unspecified == null ? null : { amount: unspecified, basis: "unspecified" }
}

function byPrice(a, b) {
  const left = comparableStayPrice(a)
  const right = comparableStayPrice(b)
  if (!left && !right) return 0
  if (!left) return 1
  if (!right) return -1
  if (left.basis !== right.basis) return left.basis === "per_night" ? -1 : 1
  return left.amount - right.amount
}

function nightlyRank(list) {
  const nightly = []
  const other = []
  for (const hotel of list) {
    const price = comparableStayPrice(hotel)
    if (price?.basis === "per_night") nightly.push(hotel)
    else other.push(hotel)
  }
  nightly.sort((a, b) => comparableStayPrice(a).amount - comparableStayPrice(b).amount)
  return { nightly, other }
}

function isHouseboat(hotel) {
  return /houseboat/i.test(`${hotel?.name || ""} ${hotel?.propertyType || ""}`)
}

function isHostel(hotel) {
  return /hostel/i.test(`${hotel?.name || ""} ${hotel?.propertyType || ""}`)
}

function attributeBits(hotel) {
  const bits = []
  if (Number(hotel.rating) > 0) bits.push(`rated ${hotel.rating}`)
  if (hotel.reviewCount) bits.push(`${hotel.reviewCount} reviews`)
  else if (Number(hotel.rating) > 0) bits.push("review count was not returned")
  if (hotel.hotelClass) bits.push(`${hotel.hotelClass}-star class`)
  if (hotel.propertyType) bits.push(String(hotel.propertyType))
  if (hotel.amenities?.length) bits.push(`amenities: ${hotel.amenities.join(", ")}`)
  return bits
}

export function hotelReason(hotel, preference) {
  if (!hotel?.name) return null
  const price = comparableStayPrice(hotel)
  const priceText = price ? `${price.amount}${price.basis === "per_night" ? " per night" : price.basis === "total_stay" ? " for the stay" : ""}` : ""
  if (preference === "cheapest_decent" && Number(hotel.rating) >= 4 && price?.basis === "per_night") {
    const reviews = hotel.reviewCount
      ? ` ${hotel.reviewCount} reviews were returned.`
      : " Review count was not returned, so this is not a claim that it is well reviewed."
    return `Lowest nightly price among returned stays rated at least 4 (rated ${hotel.rating}).${reviews}`
  }
  if (preference === "value" && price && Number(hotel.rating) > 0) {
    return `Nightly price ${priceText} with provider rating ${hotel.rating}. Value is that price divided by the rating, only among returned stays that have both.`
  }
  const bits = attributeBits(hotel)
  if (priceText) bits.unshift(priceText)
  if (!bits.length) return null
  return `From this search: ${bits.join(", ")}.`
}

function cheapestAvailable(list) {
  const { nightly, other } = nightlyRank(list)
  if (nightly.length) {
    const leftOut = other.length
    return {
      hotels: nightly,
      limitation: leftOut
        ? `Ordered by nightly price among returned stays. ${leftOut} stay${leftOut === 1 ? "" : "s"} had no nightly price and ${leftOut === 1 ? "is" : "are"} not called cheaper. This is not the cheapest stay in the city.`
        : "Ordered by nightly price among returned stays. This is not the cheapest stay in the city.",
    }
  }
  const totals = list.filter((hotel) => comparableStayPrice(hotel)?.basis === "total_stay").sort(byPrice)
  if (totals.length) {
    return {
      hotels: totals,
      limitation: "These stays returned a total-stay price and no nightly price, so they are ordered by the stay total. This is not a nightly or citywide cheapest claim.",
    }
  }
  return { hotels: [], limitation: "None of the returned stays included a price, so I cannot name a cheapest available stay." }
}

function priceBand(list, which) {
  const { nightly } = nightlyRank(list)
  if (nightly.length < 3) {
    return {
      hotels: which === "budget" ? nightly : [],
      limitation: nightly.length
        ? "Fewer than 3 returned stays have a nightly price, so I am not splitting them into budget and mid-range bands."
        : "None of the returned stays included a nightly price, so I cannot place them in a budget or mid-range band.",
    }
  }
  const size = Math.ceil(nightly.length / 3)
  const budget = nightly.slice(0, size)
  const mid = nightly.slice(size, size * 2)
  const chosen = which === "budget" ? budget : mid
  const label = which === "budget" ? "at or below the lower third" : "in the middle third"
  return {
    hotels: chosen,
    limitation: `This ${which === "budget" ? "budget" : "mid-range"} list is ${label} of nightly prices from this search only. It is not a citywide price category.`,
  }
}

export function applyHotelPreference(hotels, preference) {
  const list = (hotels || []).filter((hotel) => hotel?.name)
  if (!preference || preference === "compare") {
    return { hotels: list, limitation: null }
  }
  if (preference === "lowest_price" || preference === "cheapest_available") return cheapestAvailable(list)
  if (preference === "budget") return priceBand(list, "budget")
  if (preference === "midrange") return priceBand(list, "mid")
  if (preference === "best_rated") {
    const rated = list.filter((hotel) => Number(hotel.rating) > 0).sort((a, b) => {
      const ratingDiff = Number(b.rating) - Number(a.rating)
      if (ratingDiff) return ratingDiff
      const leftReviews = Number(a.reviewCount)
      const rightReviews = Number(b.reviewCount)
      if (leftReviews > 0 && rightReviews > 0 && leftReviews !== rightReviews) return rightReviews - leftReviews
      return byPrice(a, b)
    })
    if (!rated.length) {
      return { hotels: [], limitation: "None of the returned stays included a rating, so I cannot rank a best-rated stay." }
    }
    const missingReviews = rated.some((hotel) => !Number(hotel.reviewCount))
    const excluded = rated.length < list.length ? " Stays without a provider rating are not included." : ""
    const reviews = missingReviews ? " Review count breaks a rating tie only when both stays include it." : ""
    return { hotels: rated, limitation: `Sorted by provider rating.${reviews}${excluded}`.trim() }
  }
  if (preference === "hostel") {
    const matched = list.filter(isHostel).sort(byPrice)
    if (!matched.length) {
      return { hotels: [], limitation: "This search did not return a stay whose name or property type says hostel. I have not labeled another property as a hostel." }
    }
    return { hotels: matched, limitation: null }
  }
  if (preference === "houseboat") {
    const matched = list.filter(isHouseboat).sort(byPrice)
    if (!matched.length) {
      return {
        hotels: [],
        limitation: "This search did not return a stay whose name or property type says houseboat. I have not labeled another property as a houseboat.",
      }
    }
    return { hotels: matched, limitation: null }
  }
  if (preference === "standard") {
    const matched = list.filter((hotel) => !isHouseboat(hotel) && !isHostel(hotel)).sort(byPrice)
    if (!matched.length) {
      return { hotels: [], limitation: "The returned stays were houseboats or hostels, so there is no standard hotel in this result." }
    }
    return {
      hotels: matched,
      limitation: "Standard means a returned stay that is not identified as a houseboat or hostel. Star class is shown only when the provider sent it.",
    }
  }
  if (preference === "luxury") {
    const matched = list
      .filter((hotel) => Number(hotel.hotelClass) >= 4 || /luxury/i.test(`${hotel.name} ${hotel.propertyType || ""}`))
      .sort((a, b) => (Number(b.hotelClass) || 0) - (Number(a.hotelClass) || 0) || byPrice(a, b))
    if (!matched.length) {
      return { hotels: [], limitation: "None of the returned stays included a 4-star-or-higher class or a luxury property label." }
    }
    return { hotels: matched, limitation: null }
  }
  if (preference === "amenities") {
    const matched = list.filter((hotel) => hotel.amenities?.length).sort((a, b) => b.amenities.length - a.amenities.length || byPrice(a, b))
    if (!matched.length) {
      return { hotels: [], limitation: "The provider did not return amenities, so I cannot rank stays by amenities." }
    }
    return { hotels: matched, limitation: "Ordered by how many amenities the provider returned. Missing amenities are not treated as poor amenities." }
  }
  if (preference === "location") {
    return {
      hotels: list,
      limitation: "The provider did not return distances, so I cannot order these stays by location. The list is unchanged and no property was marked closer.",
    }
  }
  if (preference === "value") {
    const matched = list.filter((hotel) => comparableStayPrice(hotel)?.basis === "per_night" && Number(hotel.rating) > 0)
      .sort((a, b) => (comparableStayPrice(a).amount / Number(a.rating)) - (comparableStayPrice(b).amount / Number(b.rating)))
    if (!matched.length) {
      return { hotels: [], limitation: "Value needs both a nightly price and a provider rating. Those fields were not both returned, so I have not guessed a value ranking." }
    }
    return { hotels: matched, limitation: "Value is nightly price divided by provider rating, only for returned stays that have both. It is not a quality score or a citywide ranking." }
  }
  if (preference === "more_comfort") {
    const ranked = list
      .filter((hotel) => Number(hotel.hotelClass) > 0 || Number(hotel.rating) > 0)
      .sort((a, b) => (Number(b.hotelClass) || 0) - (Number(a.hotelClass) || 0) || (Number(b.rating) || 0) - (Number(a.rating) || 0))
    if (!ranked.length) {
      return { hotels: [], limitation: "Comfort cannot be ranked because the provider did not return hotel class or ratings." }
    }
    return {
      hotels: ranked,
      limitation: "More comfort is ordered by provider hotel class, then rating. It is not a separate quality score.",
    }
  }
  if (preference === "cheapest_decent") {
    const decent = list.filter((hotel) => Number(hotel.rating) >= 4 && comparableStayPrice(hotel)?.basis === "per_night").sort(byPrice)
    if (decent.length) {
      return {
        hotels: [decent[0]],
        limitation: hotelReason(decent[0], "cheapest_decent"),
      }
    }
    if (list.some((hotel) => Number(hotel.rating) > 0)) {
      return { hotels: [], limitation: "No returned stay is rated 4 or higher, so I am not calling a lower-rated stay decent." }
    }
    return {
      hotels: [],
      limitation: "The provider did not return ratings, so I cannot establish a decent minimum. I have not guessed one from the price.",
    }
  }
  return { hotels: list, limitation: null }
}

const COMPARE_FIELDS = [
  ["Price", (hotel) => {
    const amount = providerPrice(hotel)
    if (amount == null) return null
    const basis = hotel.priceBasis === "per_night" ? " per night" : hotel.priceBasis === "total_stay" ? " for the stay" : ""
    return `${hotel.currency || "INR"} ${amount}${basis}`
  }],
  ["Rating", (hotel) => (Number(hotel.rating) > 0 ? String(hotel.rating) : null)],
  ["Reviews", (hotel) => (hotel.reviewCount ? String(hotel.reviewCount) : null)],
  ["Type", (hotel) => hotel.propertyType || null],
  ["Class", (hotel) => (hotel.hotelClass ? `${hotel.hotelClass}-star` : null)],
  ["Area", (hotel) => hotel.location || hotel.destination || null],
  ["Amenities", (hotel) => (Array.isArray(hotel.amenities) && hotel.amenities.length ? hotel.amenities.join(", ") : null)],
]

export function compareHotels(hotels) {
  const list = (hotels || []).filter((hotel) => hotel?.name).slice(0, 4)
  const rows = COMPARE_FIELDS.map(([label, read]) => {
    const values = list.map((hotel) => read(hotel))
    if (values.every((value) => value == null)) return null
    return { label, values }
  }).filter(Boolean)
  return { names: list.map((hotel) => hotel.name), rows }
}

const FOLLOW_UPS = {
  "": ["Cheapest available", "Cheapest decent option", "Best rated", "Budget stay", "Houseboat", "Compare my options"],
  cheapest_available: ["Cheapest decent option", "Budget stay", "Mid-range stay", "Compare my options"],
  lowest_price: ["Cheapest decent option", "Budget stay", "Mid-range stay", "Compare my options"],
  cheapest_decent: ["Cheapest available", "Best rated", "Value for money", "Compare my options"],
  best_rated: ["Value for money", "Luxury stay", "More comfort", "Compare my options"],
  budget: ["Cheapest available", "Mid-range stay", "Hostel", "Compare my options"],
  midrange: ["Budget stay", "Luxury stay", "Best rated", "Compare my options"],
  luxury: ["Best rated", "More comfort", "Mid-range stay", "Compare my options"],
  houseboat: ["Standard hotel", "Hostel", "Cheapest decent option", "Compare my options"],
  standard: ["Houseboat", "Hostel", "Budget stay", "Compare my options"],
  hostel: ["Budget stay", "Standard hotel", "Cheapest available", "Compare my options"],
  more_comfort: ["More amenities", "Best rated", "Luxury stay", "Compare my options"],
  amenities: ["More comfort", "Value for money", "Best rated", "Compare my options"],
  value: ["Cheapest decent option", "Best rated", "Budget stay", "Compare my options"],
  location: ["Best rated", "More comfort", "Compare my options"],
  compare: ["Cheapest decent option", "Best rated", "Value for money"],
}

export function followUpsForPreference(preference) {
  return FOLLOW_UPS[preference] || FOLLOW_UPS[""]
}

export const HOTEL_DISCOVERY_PROMPTS = FOLLOW_UPS[""]
