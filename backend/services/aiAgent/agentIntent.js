import { isGuideQuestion, knowledgeRetrievalEnabled } from "../knowledge/guideQuestion.js"
import { travelIntentName } from "../copilot/copilotTravelActions.js"

const READ = new Set(["travel_now", "get_itinerary", "get_budget", "get_hotel", "get_destination", "get_weather", "search_discovery", "get_guide", "search_hotels", "search_flights", "search_attractions", "reduce_budget"])
const TRAVEL_NOW = /what (should|can|do) (i|we) do (now|next|right now)|what'?s next|what now\b|where (should|do) (i|we) go next|what'?s happening now/
const SUGGEST = new Set(["find_cheaper_hotel", "find_cheaper_activity", "find_similar", "find_weather_alternative", "find_cheaper_flight"])
const MUTATION = new Set(["remove_activities", "move_activity", "optimize_route", "add_activity", "make_cheaper", "review_hotel", "review_rebuild"])

export function dayRangeFromText(text) {
  const range = /days?\s+(\d+)\s*(?:-|–|—|to|through|and)\s*(\d+)/i.exec(String(text || ""))
  if (range) {
    const start = Number(range[1])
    const end = Number(range[2])
    return { dayNumber: Math.min(start, end), dayEnd: Math.max(start, end) }
  }
  const one = /day\s+(\d+)/i.exec(String(text || ""))
  if (one) {
    const dayNumber = Number(one[1])
    return { dayNumber, dayEnd: dayNumber }
  }
  return { dayNumber: null, dayEnd: null }
}

export function parseAgentIntent(message, state = {}) {
  const text = String(message || "").trim()
  const lower = text.toLowerCase()
  const parsedDays = dayRangeFromText(text)
  const dayNumber = parsedDays.dayNumber || state.dayNumber || null
  const dayEnd = parsedDays.dayEnd || (parsedDays.dayNumber ? parsedDays.dayNumber : state.dayEnd || null)

  let name = "unknown"
  if (TRAVEL_NOW.test(lower)) name = "travel_now"
  else if (/cheaper hotel|cheaper stay/.test(lower)) name = "find_cheaper_hotel"
  else if (/cheaper flight/.test(lower)) name = "find_cheaper_flight"
  else if (travelIntentName(text)) name = travelIntentName(text)
  else if (/cheaper activity|cheaper restaurant|replace this expensive|day cheaper|without changing (my |the )?hotel/.test(lower)) name = "find_cheaper_activity"
  else if (/something similar|similar nearby/.test(lower)) name = "find_similar"
  else if (/rain|indoor|outdoor activity|replace the outdoor/.test(lower)) name = "find_weather_alternative"
  else if (/what hotel|which hotel|planned hotel|current hotel|have a hotel|has a hotel|hotel is currently/.test(lower)) name = "get_hotel"
  else if (/my destination|the destination|where (am i|are we) going/.test(lower)) name = "get_destination"
  else if (/weather/.test(lower)) name = "get_weather"
  else if (/spent|over budget|total trip cost|how much|trip budget|my budget|what('?s| is) (my |the )?budget/.test(lower)) name = "get_budget"
  else if (/itinerary|what'?s on|schedule/.test(lower) && !/optim/.test(lower)) name = "get_itinerary"
  else if (/find |near my hotel|restaurant near/.test(lower)) name = "search_discovery"
  else if (knowledgeRetrievalEnabled() && isGuideQuestion(lower)) name = "get_guide"
  else if (/optim/.test(lower) || /under \d+ hours/.test(lower)) name = "optimize_route"
  else if (/remove .*museum|remove museums/.test(lower)) name = "remove_activities"
  else if (/move .+ (morning|afternoon|evening)/.test(lower) || /move the /.test(lower)) name = "move_activity"
  else if (/cheaper|replace expensive/.test(lower)) name = "make_cheaper"
  else if (/relaxed itinerary|more food|shopping day/.test(lower)) name = "add_activity"
  else if (/add (a |one )?(good )?(restaurant|activity|shopping)/.test(lower)) name = "add_activity"
  else if (/delete (my |the )?hotel/.test(lower)) name = "review_hotel"
  else if (/rebuild|remove all/.test(lower)) name = "review_rebuild"

  const category = /museum/.test(lower) ? "sightseeing" : /food|restaurant/.test(lower) ? "dining" : null
  const activityName = /move (?:the )?([a-z][a-z\s]{1,40}?) (?:to|in)/i.exec(text)?.[1]?.trim() || ""
  const timeOfDay = /afternoon/.test(lower) ? "15:00" : /evening/.test(lower) ? "18:00" : /morning/.test(lower) ? "09:00" : ""

  return {
    name,
    mode: MUTATION.has(name) ? "mutation" : SUGGEST.has(name) ? "suggest" : READ.has(name) ? "read" : "unknown",
    dayNumber,
    dayEnd,
    category: name === "remove_activities" && /museum/.test(lower) ? "sightseeing" : category,
    matchName: /museum/.test(lower) ? "museum" : "",
    activityName,
    time: timeOfDay,
    placeType: /restaurant|food/.test(lower) ? "restaurant" : "attraction",
  }
}

export function nextConversationState(previous, intent) {
  const next = {
    dayNumber: intent.dayNumber || previous?.dayNumber || null,
    dayEnd: intent.dayEnd || previous?.dayEnd || null,
    lastIntent: intent.name,
  }
  if (previous?.selectedPosition) next.selectedPosition = previous.selectedPosition
  if (previous?.candidateSetId) next.candidateSetId = previous.candidateSetId
  return next
}
