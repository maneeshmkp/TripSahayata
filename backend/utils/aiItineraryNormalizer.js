const VALID_TAGS = new Set([
  "beach",
  "adventure",
  "cultural",
  "luxury",
  "budget",
  "family",
  "romantic",
  "solo",
  "spiritual",
  "mountain",
  "nature",
  "food",
  "history",
  "snowfall",
])

const VALID_CATEGORIES = new Set([
  "sightseeing",
  "adventure",
  "cultural",
  "relaxation",
  "dining",
  "shopping",
])

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

function asString(value, max = 500) {
  return String(value ?? "")
    .trim()
    .slice(0, max)
}

function asNumber(value, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function normalizeActivity(raw, dest) {
  const category = VALID_CATEGORIES.has(raw?.category) ? raw.category : "sightseeing"
  const out = {
    name: asString(raw?.name, 120) || "Open time",
    description:
      asString(raw?.description, 600) ||
      "No specific stop was provided for this time.",
    time: asString(raw?.time, 12) || "Anytime",
    location: asString(raw?.location, 120) || dest,
    category,
    duration: asString(raw?.duration, 40) || "Flexible",
    cost: Math.max(0, asNumber(raw?.cost, 0)),
  }

  const lat = Number(raw?.latitude)
  const lng = Number(raw?.longitude)
  if (Number.isFinite(lat) && lat >= -90 && lat <= 90) out.latitude = lat
  if (Number.isFinite(lng) && lng >= -180 && lng <= 180) out.longitude = lng
  const geocodedName = asString(raw?.geocodedName, 200)
  if (geocodedName) out.geocodedName = geocodedName

  return out
}

function cleanDayLabel(value) {
  return asString(value, 200).replace(/^day\s*\d+\s*[—–:-]\s*/i, "")
}

function activityName(activity) {
  return asString(activity?.name, 120).toLowerCase()
}

function checkoutActivity(dest) {
  return {
    name: "Check out and depart",
    description: "Leave the morning for checkout and departure. Add another stop only if your travel time allows.",
    time: "09:00",
    location: dest,
    category: "relaxation",
    duration: "Morning",
    cost: 0,
  }
}

function suppliedRating(value) {
  if (value == null || value === "") return undefined
  const n = Number(value)
  if (!Number.isFinite(n)) return undefined
  return clamp(n, 1, 5)
}

function lodgingHotel(raw, dest) {
  const hotel = {
    name: asString(raw?.hotel?.name, 120),
    location: asString(raw?.hotel?.location, 120) || dest,
    checkIn: asString(raw?.hotel?.checkIn, 40),
    checkOut: asString(raw?.hotel?.checkOut, 40),
  }
  const sourceId = asString(raw?.hotel?.discovery?.sourceId, 120)
  const rating = suppliedRating(raw?.hotel?.rating)
  if (sourceId && rating != null) {
    hotel.rating = rating
    hotel.discovery = {
      source: asString(raw?.hotel?.discovery?.source, 40),
      sourceId,
      provider: asString(raw?.hotel?.discovery?.provider, 40),
      url: asString(raw?.hotel?.discovery?.url, 500),
    }
  }
  return hotel
}

function openDay(dest) {
  return {
    dayLabel: "Open time",
    hotel: { name: "", location: dest, checkIn: "", checkOut: "" },
    activities: [{
      name: "Open time",
      description: "No stop was added for this day. Choose one when you edit the plan.",
      time: "Anytime",
      location: dest,
      category: "relaxation",
      duration: "Flexible",
      cost: 0,
    }],
  }
}

function isDepartureDay(day) {
  const names = (Array.isArray(day?.activities) ? day.activities : []).map((activity) => activityName(activity)).join(" ")
  return /depart|check-?out|farewell|return|leave/i.test(`${day?.dayLabel || ""} ${names}`)
}

function finishDeparture(day, usedNames, dest) {
  const unique = (Array.isArray(day?.activities) ? day.activities : []).filter((activity) => {
    const name = activityName(activity)
    return name && !usedNames.has(name)
  })
  const hasCheckout = unique.some((activity) => /check out and depart|check-?out/i.test(activity?.name || ""))
  const optional = unique.filter((activity) => !/check out and depart/i.test(activity?.name || "")).slice(0, 2)
  return {
    dayLabel: "Departure",
    hotel: day?.hotel,
    activities: hasCheckout ? unique.slice(0, 4) : [checkoutActivity(dest), ...optional],
  }
}

function namesIn(days) {
  const used = new Set()
  days.forEach((day) => {
    ;(day?.activities || []).forEach((activity) => {
      const name = activityName(activity)
      if (name) used.add(name)
    })
  })
  return used
}

/** Keep the selected night count, then fit the day list to nights + 1. */
export function alignItineraryDays(rawDays, totalDays, dest) {
  const source = (Array.isArray(rawDays) ? rawDays : []).filter(Boolean)
  if (source.length > totalDays) {
    const head = source.slice(0, totalDays - 1)
    return [...head, finishDeparture(null, namesIn(head), dest)]
  }
  if (source.length === totalDays) {
    const head = source.slice(0, totalDays - 1)
    return [...head, finishDeparture(source[source.length - 1], namesIn(head), dest)]
  }
  const lastIsDeparture = source.length > 0 && isDepartureDay(source[source.length - 1])
  const content = lastIsDeparture ? source.slice(0, -1) : source.slice()
  const ending = lastIsDeparture ? source[source.length - 1] : null
  while (content.length < totalDays - 1) content.push(openDay(dest))
  return [...content.slice(0, totalDays - 1), finishDeparture(ending, namesIn(content), dest)]
}

export function resolveItineraryNights(raw, context = {}) {
  const requested = Number(context.numberOfNights)
  if (Number.isInteger(requested) && requested >= 1 && requested <= 14) return requested
  const fromModel = Number(raw?.numberOfNights)
  if (Number.isInteger(fromModel) && fromModel >= 1 && fromModel <= 14) return fromModel
  return 3
}

function normalizeDay(raw, dayNumber, dest) {
  const activities = Array.isArray(raw?.activities) ? raw.activities : []
  const normalizedActivities =
    activities.length > 0
      ? activities.slice(0, 6).map((a) => normalizeActivity(a, dest))
      : [normalizeActivity({ name: "Open time", description: "No stop was added for this day. Choose one when you edit the plan." }, dest)]

  return {
    dayNumber,
    dayLabel: cleanDayLabel(raw?.dayLabel),
    hotel: lodgingHotel(raw, dest),
    transfers: [],
    activities: normalizedActivities,
    meals: [],
  }
}

/**
 * @param {object} raw - LLM or demo payload
 * @param {{ destination?: string, numberOfNights?: number, travelStyle?: string, budget?: object, interests?: string[] }} context
 */
export function normalizeGeneratedItinerary(raw, context = {}) {
  const nights = resolveItineraryNights(raw, context)
  const totalDays = nights + 1
  const dest =
    asString(raw?.destination, 120) ||
    asString(context.destination, 120) ||
    "India"

  const budgetMin = Math.max(
    0,
    asNumber(raw?.budget?.min ?? context.budget?.min, context.budget?.min ?? 300),
  )
  const budgetMax = Math.max(
    budgetMin,
    asNumber(raw?.budget?.max ?? context.budget?.max, context.budget?.max ?? budgetMin + 500),
  )

  const style = asString(context.travelStyle, 40).toLowerCase()
  const tagsFromRaw = Array.isArray(raw?.tags) ? raw.tags.map((t) => asString(t, 30).toLowerCase()) : []
  const tags = [...new Set([style, ...tagsFromRaw].filter((t) => VALID_TAGS.has(t)))].slice(0, 5)
  if (tags.length === 0 && VALID_TAGS.has(style)) tags.push(style)
  if (tags.length === 0) tags.push("cultural")

  const days = alignItineraryDays(raw?.days, totalDays, dest).map((day, index) => normalizeDay(day, index + 1, dest))

  const highlights = (Array.isArray(raw?.highlights) ? raw.highlights : [])
    .map((h) => asString(h, 120))
    .filter(Boolean)
    .slice(0, 8)

  return {
    title:
      asString(raw?.title, 120) ||
      `${dest} ${style ? style.charAt(0).toUpperCase() + style.slice(1) : ""} Trip`.trim(),
    destination: dest,
    numberOfNights: nights,
    totalDays,
    description:
      asString(raw?.description, 1200) ||
      `Draft for ${nights} nights (${totalDays} days) in ${dest}. Stops are suggestions to verify, not confirmed bookings or live prices.`,
    budget: {
      min: budgetMin,
      max: budgetMax,
      currency: asString(raw?.budget?.currency ?? context.budget?.currency, 8) || "USD",
    },
    bestTimeToVisit: asString(raw?.bestTimeToVisit, 80),
    highlights,
    tags,
    days,
  }
}

function suggestionName(interest) {
  if (/temple/i.test(interest)) return "Choose a nearby temple"
  if (/food|street|eat/i.test(interest)) return "Choose a place for food"
  return `Choose a stop for ${interest}`
}

function suggestionActivity(name, dest) {
  return {
    name,
    description: "Suggestion only. Verify the place, hours, and cost before you go. Nothing here is a confirmed booking.",
    time: "Anytime",
    location: dest,
    category: "sightseeing",
    duration: "Flexible",
    cost: 0,
  }
}

export function buildTemplateItinerary({ budget, travelStyle, interests, destination, numberOfNights } = {}) {
  const nights = resolveItineraryNights(null, { numberOfNights })
  const totalDays = nights + 1
  const dest = asString(destination, 120) || "Destination to choose"
  const style = asString(travelStyle, 40).toLowerCase() || "cultural"
  const interestList = (Array.isArray(interests) ? interests : []).map((item) => asString(item, 80)).filter(Boolean)
  const budgetMin = Math.max(0, asNumber(budget?.min, 0))
  const budgetMax = Math.max(budgetMin, asNumber(budget?.max, budgetMin))
  const currency = asString(budget?.currency, 8) || "USD"
  const days = []
  let themeIndex = 0

  for (let dayNumber = 1; dayNumber <= totalDays; dayNumber += 1) {
    if (dayNumber === totalDays) {
      days.push({
        dayNumber,
        dayLabel: "Departure",
        hotel: { name: "", location: dest, checkIn: "", checkOut: "" },
        activities: [{
          ...checkoutActivity(dest),
          description: "Leave time for checkout and departure. Add another stop only if you have verified that the time allows.",
          cost: 0,
        }],
      })
    } else if (dayNumber === 1) {
      days.push({
        dayNumber,
        dayLabel: "Arrival",
        hotel: { name: "", location: dest, checkIn: "", checkOut: "" },
        activities: [suggestionActivity("Choose lodging", dest)],
      })
    } else if (themeIndex < interestList.length) {
      const interest = interestList[themeIndex]
      themeIndex += 1
      days.push({
        dayNumber,
        dayLabel: interest,
        hotel: { name: "", location: dest, checkIn: "", checkOut: "" },
        activities: [suggestionActivity(suggestionName(interest), dest)],
      })
    } else {
      const blank = openDay(dest)
      days.push({ ...blank, dayNumber, hotel: { ...blank.hotel, name: "" } })
    }
  }

  return {
    title: `${dest.split(",")[0]} template outline`,
    destination: dest,
    numberOfNights: nights,
    totalDays,
    description: `Template outline for ${nights} nights (${totalDays} days) in ${dest}. This is not an AI-generated or verified local itinerary. Each stop is a suggestion to verify.`,
    budget: { min: budgetMin, max: budgetMax, currency },
    bestTimeToVisit: "",
    highlights: [
      "Suggestions to verify — no hotel, attraction, or price is confirmed",
      `${nights} nights · ${totalDays} days`,
      `Budget ${budgetMin}–${budgetMax} ${currency} is your estimate, not a live price`,
    ],
    tags: [style].filter((tag) => VALID_TAGS.has(tag)),
    days,
  }
}
