/**
 * Recent-list classification and thumbnails, derived from saved messages.
 *
 * Filters are inclusive. All activity includes every saved chat. A chat can
 * appear under both Plan a trip and Compare stays. The thumbnail follows the
 * opening request: a trip plan keeps a destination image even if hotels are
 * discussed later, and a comparison uses only hotels from that comparison.
 */
import { TRIP_IMAGE_FALLBACKS } from "../../config/tripImageFallbacks.js"

function userTexts(session) {
  return (session?.messages || [])
    .filter((message) => message?.role === "user")
    .map((message) => String(message.content || "").trim())
    .filter(Boolean)
}

function openingText(session) {
  const users = userTexts(session)
  return `${session?.title || ""}\n${users[0] || ""}`.trim()
}

function combinedText(session) {
  return [session?.title, ...userTexts(session)].filter(Boolean).join("\n")
}

export function isPlanText(text) {
  const value = String(text || "")
  return /\bitinerary\b/i.test(value)
    || /\bplan(?:ning)?(?:\s+\w+){0,3}\s+(?:a\s+|my\s+|our\s+|the\s+)?(?:trip|itinerary|vacation|holiday|journey)\b/i.test(value)
    || /\b(?:create|build|make)\s+(?:an?\s+)?(?:trip|itinerary)\b/i.test(value)
}

export function isCompareText(text) {
  const value = String(text || "")
  return /\bcompare\b/i.test(value) && /\b(hotels?|stays?|accommodations?|resorts?|hostels?|houseboats?|options?)\b/i.test(value)
}

function isHotelText(text) {
  return /\b(hotels?|stays?|accommodations?|resorts?|hostels?|houseboats?)\b/i.test(String(text || ""))
}

function cardsOf(session, type) {
  return (session?.messages || []).flatMap((message) => (message?.cards || []).filter((card) => card?.type === type && card.data))
}

function hasPlanEvidence(session) {
  if (isPlanText(combinedText(session))) return true
  if (session?.planDraft?.destination) return true
  return (session?.messages || []).some((message) => message?.planDraft?.destination)
}

function savedComparison(card) {
  if (card?.data?.preference === "compare") return true
  const comparison = card?.data?.comparison
  if (!comparison || typeof comparison !== "object") return false
  const names = Array.isArray(comparison.names) ? comparison.names.filter(Boolean) : []
  return names.length >= 2
}

function hasCompareEvidence(session) {
  if (isCompareText(combinedText(session))) return true
  return cardsOf(session, "hotel").some((card) => savedComparison(card))
}

export function conversationSubject(session) {
  const opening = openingText(session)
  if (isCompareText(opening)) return "compare"
  if (isPlanText(opening)) return "plan"
  if (isHotelText(opening)) return "hotel"
  if (/\bflights?\b/i.test(opening)) return "flight"
  if (/\b(attractions?|things to do|places to visit)\b/i.test(opening)) return "attraction"
  if (hasCompareEvidence(session)) return "compare"
  if (hasPlanEvidence(session)) return "plan"
  if (cardsOf(session, "hotel").length) return "hotel"
  if (cardsOf(session, "flight").length) return "flight"
  if (cardsOf(session, "place").length) return "attraction"
  return "general"
}

function usableImage(url) {
  const value = String(url || "").trim()
  return /^https:\/\//i.test(value) ? value : ""
}

function hotelPhoto(card) {
  for (const hotel of card?.data?.hotels || []) {
    const src = usableImage(hotel?.image || hotel?.thumbnail)
    if (src) return { src, alt: hotel.name ? `Photo of ${hotel.name}` : "Saved stay" }
  }
  return null
}

function savedHotelPhoto(session, { compareOnly }) {
  const cards = cardsOf(session, "hotel")
  const pool = compareOnly ? cards.filter((card) => savedComparison(card)) : cards
  for (const card of pool) {
    const photo = hotelPhoto(card)
    if (photo) return photo
  }
  return null
}

function destinationText(session) {
  const draft = session?.planDraft?.destination
    || (session?.messages || []).map((message) => message?.planDraft?.destination).find(Boolean)
  const stay = cardsOf(session, "hotel").map((card) => card.data?.destination).find(Boolean)
    || cardsOf(session, "flight").map((card) => card.data?.destination).find(Boolean)
  return [draft, stay, openingText(session)].filter(Boolean).join(" ")
}

export function curatedDestinationCover(text) {
  const blob = String(text || "")
  if (!blob.trim()) return null
  for (const entry of TRIP_IMAGE_FALLBACKS) {
    if (!entry.patterns?.some((pattern) => pattern.test(blob))) continue
    const src = usableImage(entry.cover?.url)
    if (!src) continue
    return { src, alt: entry.cover?.alt || "Destination" }
  }
  return null
}

export function conversationThumbnail(session) {
  const subject = conversationSubject(session)
  if (subject === "compare") {
    return savedHotelPhoto(session, { compareOnly: true }) || curatedDestinationCover(destinationText(session)) || { src: "", alt: "Stay comparison" }
  }
  if (subject === "hotel") {
    return savedHotelPhoto(session, { compareOnly: false }) || curatedDestinationCover(destinationText(session)) || { src: "", alt: "Hotel search" }
  }
  if (subject === "plan" || subject === "flight" || subject === "attraction" || subject === "destination") {
    return curatedDestinationCover(destinationText(session)) || { src: "", alt: subject === "flight" ? "Flight search" : "Trip destination" }
  }
  return { src: "", alt: "Travel conversation" }
}

export function conversationPreview(session) {
  const subject = conversationSubject(session)
  return {
    plan: hasPlanEvidence(session),
    compare: hasCompareEvidence(session),
    subject,
    thumbnail: conversationThumbnail(session),
  }
}
