import { ITINERARY_TAG_OPTIONS } from "../constants/itineraryTags"
import {
  PLANNER_DESTINATIONS,
  PLANNER_TEMPLATES,
} from "../constants/plannerCatalog"

export const PLANNER_INTERESTS = [
  "temples",
  "beaches",
  "food & street eats",
  "hiking",
  "wildlife",
  "museums",
  "nightlife",
  "shopping",
  "photography",
  "wellness",
]

/** Moods only change travel style and interests the form already accepts. */
export const TRAVEL_MOODS = [
  { id: "beach", label: "Beach & island escapes", style: "beach", interests: ["beaches"], theme: "beaches" },
  { id: "culture", label: "Culture & heritage", style: "cultural", interests: ["museums"], theme: "culture" },
  { id: "food", label: "Food & city life", style: "food", interests: ["food & street eats"], theme: "food" },
  { id: "nature", label: "Nature & relaxation", style: "nature", interests: ["wellness"], theme: "nature" },
  { id: "adventure", label: "Adventure & outdoors", style: "adventure", interests: ["hiking"], theme: "adventure" },
  { id: "romantic", label: "Romantic getaways", style: "romantic", interests: [] },
  { id: "family", label: "Family holidays", style: "family", interests: [] },
  { id: "weekend", label: "Weekend escapes", style: null, interests: [], maxDays: 3 },
  { id: "solo", label: "Solo travel", style: "solo", interests: [] },
]

export function applyTravelMood(current, mood) {
  if (!mood) return current
  const interests = [...(current.interests || [])]
  for (const interest of mood.interests || []) {
    if (PLANNER_INTERESTS.includes(interest) && !interests.includes(interest)) interests.push(interest)
  }
  const travelStyle = mood.style && ITINERARY_TAG_OPTIONS.includes(mood.style) ? mood.style : current.travelStyle
  return {
    destination: current.destination,
    budgetMin: current.budgetMin,
    budgetMax: current.budgetMax,
    numberOfNights: current.numberOfNights,
    travelStyle,
    interests,
  }
}

export function templateLength(idea) {
  const days = Number(idea?.days)
  if (!Number.isInteger(days) || days < 2) return null
  return { days, nights: days - 1 }
}

export function destinationForTemplate(idea) {
  return PLANNER_DESTINATIONS.find((place) => place.id === idea?.destinationId) || null
}

/** A template's day count is nights + 1, including the departure day. */
export function templateFormPatch(idea) {
  const length = templateLength(idea)
  const place = destinationForTemplate(idea)
  const interests = (idea?.interests || []).filter((item) => PLANNER_INTERESTS.includes(item))
  const travelStyle = ITINERARY_TAG_OPTIONS.includes(idea?.travelStyle) ? idea.travelStyle : ""
  return {
    destination: place?.formDestination || idea?.destination || "",
    numberOfNights: length ? length.nights : null,
    interests,
    travelStyle,
    templateTitle: idea?.title || "",
  }
}

export function filterPlannerDestinations({ region = "", theme = "", query = "" } = {}) {
  const q = String(query || "").trim().toLowerCase()
  return PLANNER_DESTINATIONS.filter((place) => {
    if (region && place.regionId !== region) return false
    if (theme && !(place.themes || []).includes(theme)) return false
    if (q.length < 2) return true
    const fields = [place.name, place.country, place.region, ...(place.search || [])]
    return fields.some((field) => {
      const value = String(field).toLowerCase()
      if (value === q) return true
      if (q.length < 3) return false
      if (value.startsWith(`${q} `)) return true
      return ` ${value} `.includes(` ${q} `)
    })
  })
}

export function visibleTemplates(moodId = "") {
  const mood = TRAVEL_MOODS.find((item) => item.id === moodId)
  if (!mood) return PLANNER_TEMPLATES
  return PLANNER_TEMPLATES.filter((idea) => {
    if (mood.maxDays && idea.days > mood.maxDays) return false
    if (mood.theme) {
      const place = destinationForTemplate(idea)
      if (!place?.themes?.includes(mood.theme)) return false
    }
    return true
  })
}

export function plannerPhotoState(image, failed) {
  const url = typeof image?.url === "string" ? image.url.trim() : ""
  const alt = typeof image?.alt === "string" ? image.alt.trim() : ""
  if (!url || !alt || failed) return "fallback"
  return "photo"
}
