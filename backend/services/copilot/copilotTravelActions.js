/**
 * Deterministic hotel, flight, weather, and trip-action routing.
 * These requests call the live providers. They never use the copilot welcome text.
 */
import { isGuideQuestion } from "../knowledge/guideQuestion.js"
import { resolveDestinationAirport } from "../../utils/airportResolver.js"
import {
  followUpsForPreference,
  applyHotelPreference,
  compareHotels,
  detectHotelPreference,
  hotelReason,
  hotelSearchQuery,
} from "./hotelDiscovery.js"

const TRAVEL_INTENTS = new Set([
  "search_hotels",
  "search_flights",
  "book_flights",
  "search_trains",
  "book_trains",
  "search_attractions",
  "reduce_budget",
  "get_weather",
  "optimize_route",
])

const DAY_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

function cleanPlace(value) {
  const words = String(value || "")
    .replace(/[?.!,]+$/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const leading = new Set(["the", "a", "my", "our", "this", "that", "your"])
  const trailing = new Set(["for", "on", "from", "with", "under", "please", "tonight", "today", "tomorrow", "trip"])
  while (words.length && leading.has(words[0].toLowerCase())) words.shift()
  while (words.length > 1 && trailing.has(words.at(-1).toLowerCase())) words.pop()
  return words.join(" ").slice(0, 80)
}

function placeAfter(text, prepositions) {
  const prep = prepositions.join("|")
  const match = new RegExp(`\\b(?:${prep})\\s+([\\p{L}\\d&][\\p{L}\\d&.'’\\-]*(?:\\s+[\\p{L}\\d&][\\p{L}\\d&.'’\\-]*){0,3})`, "iu").exec(text)
  return match ? cleanPlace(match[1]) : ""
}

const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
}

const PLACE_STOP = new Set(["yes", "no", "ok", "okay", "thanks", "thank", "you", "hi", "hello", "hey", "please", "help", "cancel", "stop"])

function isoFromParts(year, month, day) {
  const y = Number(year)
  const m = Number(month)
  const d = Number(day)
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return ""
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return ""
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

export function parseTravelDates(text) {
  const source = String(text || "")
  const hits = []
  for (const match of source.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    const iso = isoFromParts(match[1], match[2], match[3])
    if (iso) hits.push({ index: match.index, iso })
  }
  for (const match of source.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\s+(20\d{2})\b/gi)) {
    const iso = isoFromParts(match[3], MONTHS[match[2].toLowerCase()], match[1])
    if (iso) hits.push({ index: match.index, iso })
  }
  for (const match of source.matchAll(/\b(january|february|march|april|may|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s+(20\d{2})\b/gi)) {
    const iso = isoFromParts(match[3], MONTHS[match[1].toLowerCase()], match[2])
    if (iso) hits.push({ index: match.index, iso })
  }
  const relative = /\b(tomorrow|kal)\b/i.exec(source) || /\b(today|aaj)\b/i.exec(source)
  if (relative) {
    const shift = /tomorrow|kal/i.test(relative[1]) ? 1 : 0
    const next = new Date()
    next.setDate(next.getDate() + shift)
    const iso = isoFromParts(next.getFullYear(), next.getMonth() + 1, next.getDate())
    if (iso) hits.push({ index: relative.index, iso })
  }
  hits.sort((a, b) => a.index - b.index)
  const dates = []
  const used = []
  for (const hit of hits) {
    if (used.some((index) => Math.abs(index - hit.index) < 4)) continue
    used.push(hit.index)
    dates.push(hit.iso)
  }
  return dates
}

function nightsBetween(checkIn, checkOut) {
  const ms = Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)
  if (!Number.isFinite(ms) || ms <= 0) return 0
  return Math.round(ms / 86400000)
}

function guestsIn(text) {
  const labeled = /(?:guests?|adults?|people|travellers?|travelers?)\s*[:=]?\s*(\d+)/i.exec(text)
  const leading = /\b(\d+)\s+(?:guests?|adults?|people|travellers?|travelers?)\b/i.exec(text)
  const count = Number(labeled?.[1] || leading?.[1] || 0)
  return count >= 1 && count <= 8 ? count : 0
}

function loneCount(text) {
  const match = /^\s*(\d+)\s*$/.exec(String(text || ""))
  const count = Number(match?.[1] || 0)
  return count >= 1 && count <= 8 ? count : 0
}

function barePlace(text) {
  const clean = String(text || "").trim().replace(/[?.!]+$/g, "")
  if (!clean || /[\d:]/.test(clean)) return ""
  if (!/^[\p{L}][\p{L}\s&.'’-]*$/u.test(clean)) return ""
  const words = clean.split(/\s+/).filter(Boolean)
  if (!words.length || words.length > 4) return ""
  if (words.every((word) => PLACE_STOP.has(word.toLowerCase()))) return ""
  return cleanPlace(clean)
}

function moneyIn(text) {
  const match = /(?:₹|rs\.?|inr)\s*(\d[\d,]*)|\b(\d[\d,]*)\s*(?:₹|rs\.?|inr)\b/i.exec(text)
  const raw = match?.[1] || match?.[2] || ""
  const amount = Number(String(raw).replace(/,/g, ""))
  return Number.isFinite(amount) && amount > 0 ? amount : 0
}

function routeIn(text) {
  const source = String(text || "")
  const patterns = [
    /\bfrom\s+([\p{L}][\p{L}\s.'’-]{1,40}?)\s+to\s+([\p{L}][\p{L}\s.'’-]{1,40})/iu,
    /\bto\s+([\p{L}][\p{L}\s.'’-]{1,40}?)\s+from\s+([\p{L}][\p{L}\s.'’-]{1,40})/iu,
    /([\p{L}][\p{L}\s.'’-]{1,40}?)\s+se\s+([\p{L}][\p{L}\s.'’-]{1,40})/iu,
    /([\p{L}][\p{L}\s.'’-]{1,40}?)\s+to\s+([\p{L}][\p{L}\s.'’-]{1,40})/iu,
  ]
  for (const [index, pattern] of patterns.entries()) {
    const match = pattern.exec(source)
    if (!match) continue
    const swapped = index === 1
    const origin = cleanPlace(swapped ? match[2] : match[1])
    const destination = cleanPlace(String(swapped ? match[1] : match[2]).replace(/\b(ki|ka|ke|train|trains|flight|flights|batao|dikhao)\b/gi, " "))
    const blocked = /\b(flight|flights|train|trains|show|find|search|book|plan|trip|ticket|days|day|can|you|for|the|please)\b/i
    if (!origin || !destination || origin.toLowerCase() === destination.toLowerCase()) continue
    if (blocked.test(origin) || blocked.test(destination)) continue
    return { origin, destination }
  }
  return null
}

function isResume(text) {
  return /^(?:can you search|please search|search|go ahead|haan|han|kar do|yes|yeah|ok|okay)[.!?]?$/i.test(String(text || "").trim())
}

function knownAirport(place) {
  const blob = String(place || "").toLowerCase()
  if (!blob) return ""
  const code = resolveDestinationAirport(place)
  if (code === "DEL" && !/\bdelhi\b/.test(blob)) return ""
  return code
}

function originIn(text) {
  const match = /\bfrom\s+([\p{L}][\p{L}\s&.'’\-]{1,40}?)(?=\s+to\b|\s+on\b|\s+for\b|[?.!,]|$)/iu.exec(text)
  const place = cleanPlace(match?.[1] || "")
  if (!place || /^20\d{2}-\d{2}-\d{2}$/.test(place)) return ""
  return place
}

export function continuesTravel(message) {
  const text = String(message || "").trim()
  if (!text || travelIntentName(text)) return false
  return Boolean(guestsIn(text) || loneCount(text) || originIn(text) || routeIn(text) || isResume(text) || parseTravelDates(text).length || barePlace(text) || detectHotelPreference(text))
}

export function travelIntentName(message) {
  const text = String(message || "").trim()
  const lower = text.toLowerCase()
  if (!text || isGuideQuestion(lower)) return ""
  if (/\boptim/.test(lower)) return "optimize_route"
  if (/\breduce budget\b/.test(lower)) return "reduce_budget"
  if (/\b(weather|forecast)\b/.test(lower) && !/\brain|indoor|outdoor\b/.test(lower)) return "get_weather"
  if (/\b(book|ticket)\b/.test(lower) && /\btrains?\b/.test(lower)) return "book_trains"
  if (/\b(book|ticket)\b/.test(lower) && /\bflights?\b/.test(lower)) return "book_flights"
  if (/\btrains?\b/.test(lower) || /\brail\b/.test(lower)) return "search_trains"
  if (/\bflights?\b/.test(lower) && !/\bcheaper flight\b/.test(lower)) return "search_flights"
  if (/\b(restaurants?|atms?|hospitals?|cafes?)\b/.test(lower) && /\bnear\b/.test(lower)) return ""
  if (/\bcheaper hotel|cheaper stay\b/.test(lower)) return ""
  if (/\b(planned hotel|hotel is currently|have a hotel|has a hotel)\b/.test(lower)) return ""
  if (/\bwhat hotel|which hotel\b/.test(lower) && !/\b(price|prices|best)\b/.test(lower)) return ""
  if (/\b(hotels?|stays|accommodation)\b/.test(lower) && /\b(best|show|find|search|price|prices|cheap|book)\b/.test(lower)) {
    return "search_hotels"
  }
  if (/\b(attractions?|things to do|what to see)\b/.test(lower)) return "search_attractions"
  return ""
}

function finishRequest(request) {
  const next = { ...request, missing: [] }
  if (next.checkIn && next.checkOut) next.nights = nightsBetween(next.checkIn, next.checkOut)
  next.invalidDates = Boolean(next.checkIn && next.checkOut && next.nights < 1)
  if (next.name === "search_hotels") {
    if (!next.destination) next.missing.push("destination")
    if (!next.checkIn || !next.checkOut || next.nights < 1) next.missing.push("dates")
    if (!next.guests) next.missing.push("guests")
  } else if (next.name === "search_flights" || next.name === "book_flights") {
    if (!next.destination) next.missing.push("destination")
    if (!next.origin) next.missing.push("origin")
    if (!next.date) next.missing.push("date")
  } else if (next.name === "search_trains" || next.name === "book_trains") {
    if (!next.destination) next.missing.push("destination")
    if (!next.origin) next.missing.push("origin")
    if (!next.date) next.missing.push("date")
  } else if (next.name === "get_weather" || next.name === "search_attractions") {
    if (!next.destination) next.missing.push("destination")
  } else if (next.name === "reduce_budget") {
    if (!next.itineraryId) next.missing.push("trip")
    if (!next.amount) next.missing.push("amount")
  } else if (next.name === "optimize_route") {
    if (!next.itineraryId) next.missing.push("trip")
  }
  next.sourceText = canonicalTravelText(next)
  return next
}

function canonicalTravelText(request) {
  if (request.name === "search_hotels") {
    const place = request.destination ? ` in ${request.destination}` : ""
    const stay = request.checkIn && request.checkOut ? ` Check-in: ${request.checkIn}. Check-out: ${request.checkOut}.` : ""
    const guests = request.guests ? ` Guests: ${request.guests}.` : ""
    return `Show hotels${place}.${stay}${guests}`.trim()
  }
  if (request.name === "search_flights" || request.name === "book_flights" || request.name === "search_trains" || request.name === "book_trains") {
    const kind = request.name.includes("train") ? "trains" : "flights"
    const origin = request.origin ? ` from ${request.origin}` : ""
    const destination = request.destination ? ` to ${request.destination}` : ""
    const date = request.date ? ` on ${request.date}` : ""
    return `Show ${kind}${origin}${destination}${date}.`.replace(/\s+/g, " ").trim()
  }
  return request.sourceText
}

function placeStillNeeded(request) {
  if (!request?.destination) return true
  return ["search_flights", "book_flights", "search_trains", "book_trains"].includes(request.name) && !request.origin
}

function isTravelDetail(text, request) {
  if (!request || travelIntentName(text)) return false
  if (request.name === "search_hotels" && detectHotelPreference(text)) return true
  if (routeIn(text) || isResume(text)) return true
  if (parseTravelDates(text).length || guestsIn(text) || originIn(text)) return true
  if (!request.guests && loneCount(text)) return true
  return Boolean(barePlace(text) && placeStillNeeded(request))
}

function applyTravelDetail(request, text) {
  const next = { ...request }
  const dates = parseTravelDates(text)
  const guests = guestsIn(text) || (!next.guests ? loneCount(text) : 0)
  const labeledOrigin = originIn(text)
  const place = barePlace(text)
  if (guests) next.guests = guests
  const preference = next.name === "search_hotels" ? detectHotelPreference(text) : ""
  if (preference) {
    next.preference = preference
    return finishRequest(next)
  }
  if (next.name === "search_flights" || next.name === "book_flights" || next.name === "search_trains" || next.name === "book_trains") {
    const route = routeIn(text)
    if (dates[0]) next.date = dates[0]
    if (route) {
      next.origin = route.origin
      next.destination = route.destination
    } else if (labeledOrigin) next.origin = labeledOrigin
    else if (place && !next.destination) next.destination = place
    else if (place && next.destination && !next.origin) next.origin = place
  } else {
    if (dates.length >= 2) {
      next.checkIn = dates[0]
      next.checkOut = dates[1]
    } else if (dates.length === 1 && !next.checkIn) next.checkIn = dates[0]
    else if (dates.length === 1 && !next.checkOut) next.checkOut = dates[0]
    if (place && !next.destination) next.destination = place
    if (dates[0] && next.name === "get_weather") next.date = dates[0]
  }
  return finishRequest(next)
}

function userContents(messages) {
  const list = Array.isArray(messages) ? messages : []
  const hasRoles = list.some((message) => message && typeof message === "object" && message.role)
  return list
    .filter((message) => !hasRoles || message?.role === "user")
    .map((message) => String(message?.content || message || "").trim())
    .filter(Boolean)
}

export function classifyTravelRequest(message, itinerary) {
  const trip = itinerary || {}
  const text = String(message || "").trim()
  const name = travelIntentName(text)
  if (!name) return null
  const dates = parseTravelDates(text)
  const tripDestination = cleanPlace(trip.destination || "")
  const route = routeIn(text)
  const transport = ["search_flights", "book_flights", "search_trains", "book_trains"].includes(name)
  const namedDestination = route?.destination || (transport
    ? placeAfter(text, ["to", "into"]) || placeAfter(text, ["in", "for"])
    : placeAfter(text, ["in", "near", "around", "for", "to"]))
  const request = {
    name,
    destination: namedDestination || tripDestination || "",
    origin: route?.origin || originIn(text),
    checkIn: dates[0] || "",
    checkOut: dates[1] || "",
    nights: 0,
    date: transport || name === "get_weather" ? dates[0] || "" : "",
    guests: guestsIn(text),
    amount: moneyIn(text),
    itineraryId: String(trip.id || trip._id || ""),
    sourceText: text,
    missing: [],
  }
  return finishRequest(request)
}

/** Live hotel/flight/weather turns do not call the paid chat model. */
export function copilotRequestSkipsAiMeter(body = {}) {
  const snapshot = body.itinerarySnapshot || {}
  const messages = Array.isArray(body.messages) ? body.messages : []
  if (messages.length && resolveTravelRequest(messages, snapshot)) return true
  const message = String(body.message || "").trim()
  if (!message) return false
  if (body.agentState?.travelPrompt && continuesTravel(message)) return true
  return Boolean(classifyTravelRequest(message, snapshot))
}

export function resolveTravelRequest(messages, itinerary = {}) {
  const contents = userContents(messages)
  if (!contents.length) return null
  let start = -1
  for (let index = contents.length - 1; index >= 0; index -= 1) {
    if (classifyTravelRequest(contents[index], itinerary)) {
      start = index
      break
    }
  }
  if (start < 0) return null
  let request = classifyTravelRequest(contents[start], itinerary)
  for (let index = start + 1; index < contents.length; index += 1) {
    if (!isTravelDetail(contents[index], request)) return null
    request = applyTravelDetail(request, contents[index])
  }
  return request
}

function clarification(request) {
  const place = request.destination ? ` in ${request.destination}` : ""
  if (request.name === "search_hotels") {
    if (request.invalidDates) {
      return `Check-out has to be after check-in${place}. Tell me both dates again. I have not searched yet.`
    }
    if (request.missing.includes("destination")) {
      return "Which city should I search for hotels?"
    }
    if (request.missing.includes("dates")) {
      return `I can search live hotels${place}. What are the check-in and check-out dates? I have not searched yet, and a published guide's old trip cost is not a current hotel price.`
    }
    return `I have the hotel search${place}${request.checkIn ? ` from ${request.checkIn} to ${request.checkOut}` : ""}. How many guests should I use?`
  }
  if (request.name === "search_trains" || request.name === "book_trains") {
    const booking = request.name === "book_trains" ? "I can search trains, but I cannot book a ticket or create a PNR. " : ""
    if (request.missing.includes("destination") && request.missing.includes("origin")) {
      return `${booking}Which cities is the train between?`
    }
    if (request.missing.includes("destination")) return `${booking}Which city is the train going to?`
    if (request.missing.includes("origin")) return `${booking}Which city is the train leaving from?`
    return `${booking}What date should I use for ${request.origin} to ${request.destination}? I have not searched yet.`
  }
  if (request.name === "search_flights" || request.name === "book_flights") {
    const booking = request.name === "book_flights" ? "I can search flights, but I cannot book a ticket. " : ""
    if (request.missing.includes("destination")) {
      return `${booking}Which city are you flying to?`
    }
    const known = [`destination ${request.destination}`]
    if (request.origin) known.push(`from ${request.origin}`)
    if (request.date) known.push(`on ${request.date}`)
    const asks = [
      request.missing.includes("origin") ? "Which city are you flying from?" : "",
      request.missing.includes("date") ? "What date should I search?" : "",
    ].filter(Boolean).join(" ")
    return `${booking}I can search live flights (${known.join(", ")}). ${asks} I have not searched yet.`.replace(/\s+/g, " ").trim()
  }
  if (request.name === "get_weather") return "Which place should I check the live forecast for?"
  if (request.name === "search_attractions") return "Which place should I look up attractions for? I will only list places returned by the live activities search."
  if (request.name === "reduce_budget") {
    if (request.missing.includes("trip")) return "Open the saved trip whose budget you want to change, and tell me the new maximum. I have not changed a budget."
    return `What should the new maximum budget be${place}? I have not changed it yet.`
  }
  return "Open a saved trip to optimize its route. I have not changed an itinerary."
}

function httpsLink(value) {
  const url = String(value || "")
  return url.startsWith("https://") ? url : ""
}

export function quotedHotelPrice(item) {
  for (const value of [item?.price, item?.pricePerNight, item?.totalPrice]) {
    const amount = Number(value)
    if (Number.isFinite(amount) && amount > 0) return amount
  }
  return null
}

function priceLabel(item) {
  const amount = quotedHotelPrice(item)
  if (amount == null) return "price not returned"
  return `${item.currency || "INR"} ${amount}`
}

function hotelCardItem(item) {
  return { ...item, price: quotedHotelPrice(item) }
}

function resultLines(items, label) {
  return items.slice(0, 5).map((item) => {
    const link = httpsLink(item.bookingLink || item.bookingUrl || item.link)
    return `- ${item.name || item.airline || label}: ${priceLabel(item)}${item.rating ? `, rating ${item.rating}` : ""}${link ? ` ${link}` : ""}`
  })
}

function turn(request, reply, extra = {}) {
  return {
    reply,
    planDraft: null,
    toolCalls: [],
    followUps: extra.followUps || [],
    quickActions: extra.quickActions || [],
    cards: extra.cards || [],
    keepFollowUps: true,
    tool: request.name,
    pendingPrompt: request.missing.length ? request.sourceText : "",
    itineraryUpdated: Boolean(extra.itineraryUpdated),
    itinerary: extra.itinerary,
  }
}

export function describeProviderFailure(kind, err) {
  const noun = kind === "hotel" ? "hotels" : "flights"
  const message = String(err?.message || "").replace(/api_key=[^&\s]+/gi, "api_key=redacted").slice(0, 240)
  if (err?.code === "PROVIDER_TIMEOUT" || /timed out/i.test(message)) {
    return `The live ${kind} provider timed out, so I have not shown any ${noun}.`
  }
  if (/not configured/i.test(message)) {
    return `Live ${kind} search is not configured, so I have not shown any ${noun}.`
  }
  if (message) return message
  return `Live ${kind} search failed, so I have not shown any ${noun}.`
}

async function defaultSearchHotels(query) {
  try {
    const { getHotelsAvailability } = await import("../availabilityService.js")
    const data = await getHotelsAvailability({
      destination: query.destination,
      checkIn: query.checkIn,
      nights: query.nights,
      currency: "INR",
      adults: query.guests || 1,
      query: hotelSearchQuery(query.preference, query.destination),
    })
    if (!data || data.demo || data.source === "mock-fallback") {
      return { ok: false, message: "Live hotel search is unavailable, so I have not shown any hotels." }
    }
    return { ok: true, source: data.source, hotels: data.data || [], warning: data.warning || "" }
  } catch (err) {
    return { ok: false, message: describeProviderFailure("hotel", err) }
  }
}

async function defaultSearchFlights(query) {
  try {
    const { getFlightsAvailability } = await import("../availabilityService.js")
    const data = await getFlightsAvailability({
      destination: query.destination,
      origin: query.origin,
      date: query.date,
      passengers: query.guests || 1,
      currency: "INR",
    })
    if (!data || data.demo || data.source === "mock-fallback") {
      return { ok: false, message: "Live flight search is unavailable, so I have not shown any flights." }
    }
    const flights = (data.data || []).filter((item) => item && !item.isSearchFallback)
    return {
      ok: true,
      source: data.source,
      flights,
      warning: flights.length ? data.warning || "" : "The live flight search returned no bookable flights for that route and date.",
    }
  } catch (err) {
    return { ok: false, message: describeProviderFailure("flight", err) }
  }
}

async function defaultWeather(query) {
  try {
    const { getWeatherForDate } = await import("../weatherService.js")
    const forecast = await getWeatherForDate(query.destination, query.date)
    if (!forecast || forecast.demo) {
      return { ok: false, message: `Live weather is unavailable for ${query.destination}, so I don't have a forecast to show.` }
    }
    return { ok: true, forecast }
  } catch (err) {
    return { ok: false, message: err?.message || `Live weather is unavailable for ${query.destination}.` }
  }
}

async function defaultAttractions(query) {
  try {
    const { getActivitiesAvailability } = await import("../availabilityService.js")
    const data = await getActivitiesAvailability({ destination: query.destination, currency: "INR" })
    if (!data || data.demo || data.source === "mock-fallback") {
      return { ok: false, message: "Live attraction search is unavailable, so I have not listed any places." }
    }
    return { ok: true, source: data.source, activities: data.data || [], warning: data.warning || "" }
  } catch (err) {
    return { ok: false, message: err?.message || "Live attraction search is unavailable." }
  }
}

async function defaultSearchTrains(query) {
  const { isRailkitConfigured, fetchRailkitTrains } = await import("../railkitTrainService.js")
  if (!isRailkitConfigured()) {
    return { ok: false, message: "Live train search is not configured, so I have not listed any trains, fares, or seat availability." }
  }
  const { resolveOriginStation, resolveDestinationStation } = await import("../../utils/stationResolver.js")
  const fromCode = resolveOriginStation(query.origin)
  const toCode = resolveDestinationStation(query.destination)
  if (!fromCode || !toCode) {
    return { ok: false, message: `I couldn't resolve station codes for ${query.origin} and ${query.destination}, so I have not searched for trains.` }
  }
  const [year, month, day] = String(query.date || "").split("-")
  const railDate = year && month && day ? `${day}-${month}-${year}` : ""
  try {
    const trains = await fetchRailkitTrains({
      destination: query.destination,
      origin: query.origin,
      date: railDate,
      passengers: 1,
    })
    return { ok: true, source: "railkit", trains: Array.isArray(trains) ? trains : [] }
  } catch (err) {
    return { ok: false, message: err?.message || "Live train search failed, so I have not listed any trains." }
  }
}

function nearbyAirport(destination) {
  if (/\bmanali\b/i.test(destination || "") && !/\b(bhuntar|kullu)\b/i.test(destination || "")) {
    return { searchName: "Kullu", label: "Bhuntar (KUU)" }
  }
  return null
}

function confirmedNearbyAirport(messages) {
  return userContents(messages).some((text) => /\b(bhuntar|kullu|haan|han|yes|yeah|kar do|go ahead)\b/i.test(text))
}

async function defaultModifyBudget(query) {
  const { applyItineraryMutation } = await import("./itineraryMutations.js")
  const itinerary = await applyItineraryMutation(query.itineraryId, { action: "update_budget", max: query.amount }, { userId: query.userId })
  return { ok: true, itinerary }
}

export function templateItineraryFromText(text) {
  const source = String(text || "")
  if (!/\b(plan|create|itinerary|trip)\b/i.test(source)) return null
  const numbered = /\b(\d+)\s*[- ]?\s*days?\b/i.exec(source)
  const word = /\b(one|two|three|four|five|six|seven|eight|nine|ten)[- ]days?\b/i.exec(source)
  const days = numbered ? Number(numbered[1]) : (word ? DAY_WORDS[word[1].toLowerCase()] : 0)
  const route = routeIn(source)
  if (!days || days > 21 || !route) return null
  const lines = []
  for (let day = 1; day <= days; day += 1) {
    if (day === 1) lines.push(`Day 1: Leave time to travel from ${route.origin} toward ${route.destination}.`)
    else if (day === days) lines.push(`Day ${day}: Leave time to return toward ${route.origin}.`)
    else lines.push(`Day ${day}: Keep one open block in ${route.destination}. Choose the place locally.`)
  }
  return {
    reply: `This is a template outline, not an AI-generated or live-checked itinerary. It covers ${days} days from ${route.origin} to ${route.destination}. It does not include live prices, weather, opening hours, hotels, flights, or trains.\n${lines.join("\n")}`,
    toolCalls: [],
    followUps: [],
    quickActions: [],
    cards: [],
    planDraft: {
      title: `${route.destination} template`,
      destination: route.destination,
      numberOfNights: Math.max(1, days - 1),
      days: lines.map((summary, index) => ({ dayNumber: index + 1, summary, activities: [] })),
    },
  }
}

export async function answerTravelQuestion({
  messages,
  itinerary,
  userId,
  searchHotels = defaultSearchHotels,
  searchFlights = defaultSearchFlights,
  searchTrains = defaultSearchTrains,
  getWeather = defaultWeather,
  searchAttractions = defaultAttractions,
  modifyBudget = defaultModifyBudget,
} = {}) {
  const request = resolveTravelRequest(messages, itinerary)
  if (!request || !TRAVEL_INTENTS.has(request.name)) return null
  if (request.missing.length) return turn(request, clarification(request))

  if (request.name === "optimize_route") {
    return turn(request, "I can run the saved-trip route optimizer for this itinerary. Nothing has been changed yet.", {
      quickActions: [{ id: "optimize_route", label: "Optimize route", payload: { itineraryId: request.itineraryId } }],
    })
  }

  if (request.name === "reduce_budget") {
    try {
      const saved = await modifyBudget({ ...request, userId })
      return turn(request, `The trip budget maximum is now ${request.amount} INR. This is the saved budget, not a hotel or flight price.`, {
        itineraryUpdated: true,
        itinerary: saved.itinerary,
      })
    } catch (err) {
      return turn(request, err?.message || "I couldn't update the trip budget, so it is unchanged.")
    }
  }

  if (request.name === "get_weather") {
    const date = request.date || new Date().toISOString().slice(0, 10)
    const weather = await getWeather({ ...request, date })
    if (!weather.ok) return turn(request, weather.message)
    const forecast = weather.forecast || {}
    const summary = forecast.condition || forecast.summary || forecast.tip || "forecast available"
    return turn(request, `Live forecast for ${request.destination} on ${date}: ${summary}.`, {
      cards: [{ type: "weather", data: { destination: request.destination, forecast, source: "live" } }],
      followUps: [`Show hotels in ${request.destination}`],
    })
  }

  if (request.name === "search_attractions") {
    const found = await searchAttractions(request)
    if (!found.ok) return turn(request, found.message)
    const activities = (found.activities || []).filter((item) => item?.name).slice(0, 5)
    if (!activities.length) {
      return turn(request, found.warning || `The live activities search returned no attractions for ${request.destination}.`)
    }
    const lines = activities.map((item) => `- ${item.name}${httpsLink(item.bookingLink) ? ` ${httpsLink(item.bookingLink)}` : ""}`)
    return turn(request, `Live attractions for ${request.destination} from ${found.source}:\n${lines.join("\n")}`, {
      cards: [{ type: "place", data: { query: "attractions", near: request.destination, places: activities, source: found.source } }],
    })
  }

  if (request.name === "search_hotels") {
    const found = await searchHotels(request)
    if (!found.ok) return turn(request, found.message)
    const hotels = (found.hotels || []).filter((item) => item?.name).slice(0, 5)
    const guests = request.guests || 1
    if (!hotels.length) {
      return turn(request, found.warning || `The live hotel search returned no stays in ${request.destination} for ${request.checkIn} to ${request.checkOut}.`)
    }
    const refined = applyHotelPreference(hotels, request.preference)
    const shown = refined.hotels.map((hotel) => ({ ...hotel, reason: hotelReason(hotel, request.preference) }))
    const comparison = request.preference === "compare" ? compareHotels(hotels) : null
    const stay = `${request.checkIn} to ${request.checkOut}`
    const intro = shown.length
      ? `Live hotel results for ${request.destination}, ${stay}, ${guests} adult${guests === 1 ? "" : "s"}, source ${found.source}. These are provider prices for those dates, not a historical guide estimate.`
      : `I searched live stays in ${request.destination} for ${stay}, ${guests} adult${guests === 1 ? "" : "s"}, source ${found.source}.`
    const body = shown.length ? `\n${resultLines(shown, "Hotel").join("\n")}` : ""
    const note = refined.limitation ? `\n${refined.limitation}` : ""
    return turn(request, `${intro}${body}${note}`, {
      cards: [{
        type: "hotel",
        data: {
          destination: request.destination,
          hotels: shown.map(hotelCardItem),
          source: found.source,
          currency: "INR",
          checkIn: request.checkIn,
          checkOut: request.checkOut,
          guests,
          nights: request.nights,
          preference: request.preference || null,
          limitation: refined.limitation,
          comparison,
        },
      }],
      followUps: followUpsForPreference(request.preference),
    })
  }

  if (request.name === "search_trains" || request.name === "book_trains") {
    const prefix = request.name === "book_trains" ? "I can't issue a train ticket or PNR from this chat. " : ""
    const found = await searchTrains(request)
    if (!found.ok) return turn(request, `${prefix}${found.message}`.trim())
    const trains = (found.trains || []).filter((item) => item?.trainName || item?.trainNumber).slice(0, 5)
    if (!trains.length) {
      return turn(request, `${prefix}The live train search returned no trains from ${request.origin} to ${request.destination} on ${request.date}.`.trim())
    }
    const lines = trains.map((item) => `- ${item.trainNumber || ""} ${item.trainName || "Train"} ${item.departure || ""}–${item.arrival || ""}`.trim())
    return turn(request, `${prefix}Live trains from ${request.origin} to ${request.destination} on ${request.date}, source ${found.source}. These are search results, not a booking.\n${lines.join("\n")}`.trim(), {
      cards: [{ type: "train", data: { origin: request.origin, destination: request.destination, trains, source: found.source, date: request.date } }],
    })
  }

  const offer = nearbyAirport(request.destination)
  if (offer && !confirmedNearbyAirport(messages)) {
    return turn(request, `Manali has no commercial airport I can search directly. The nearest airport I can use is ${offer.label}. Should I search that airport for travel toward Manali? I have not searched yet.`)
  }
  const flightDestination = offer ? offer.searchName : request.destination
  if (!knownAirport(request.origin) || !knownAirport(flightDestination)) {
    const unknown = !knownAirport(request.origin) ? request.origin : request.destination
    return turn(request, `I don't have a commercial airport for ${unknown}, so I have not searched. Tell me an airport city, such as Bhuntar for Manali.`)
  }
  const flightRequest = { ...request, destination: flightDestination }
  const found = await searchFlights(flightRequest)
  if (!found.ok) return turn(request, found.message)
  const flights = (found.flights || []).filter((item) => item?.airline || item?.name || item?.price != null).slice(0, 5)
  const booking = request.name === "book_flights" ? "This is a flight search, not a booked ticket. " : ""
  const airportNote = offer ? ` I searched ${offer.label} because Manali itself has no commercial airport.` : ""
  if (!flights.length) {
    return turn(request, `${booking}The live flight search returned no flights from ${request.origin} to ${flightDestination} on ${request.date}.${airportNote}`.trim())
  }
  return turn(
    request,
    `${booking}Live flights from ${request.origin} to ${flightDestination} on ${request.date}, source ${found.source}.${airportNote} Prices below are from that search only.\n${resultLines(flights, "Flight").join("\n")}`.trim(),
    {
      cards: [{ type: "flight", data: { destination: flightDestination, flights, source: found.source, currency: "INR" } }],
      followUps: [`Show hotels in ${request.destination}`],
    },
  )
}
