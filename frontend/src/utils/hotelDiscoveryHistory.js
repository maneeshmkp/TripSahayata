import { hotelMapMarkers } from "./hotelDiscoveryView"

const HOTEL_REFINEMENT_PROMPTS = new Set([
  "cheapest available",
  "cheapest decent option",
  "best rated",
  "budget stay",
  "mid-range stay",
  "houseboat",
  "standard hotel",
  "hostel",
  "luxury stay",
  "more comfort",
  "more amenities",
  "value for money",
  "better location",
  "lowest price",
  "compare my options",
])

export function isHotelRefinementPrompt(text) {
  return HOTEL_REFINEMENT_PROMPTS.has(String(text || "").trim().toLowerCase())
}

export function replySuggestions(message) {
  if (message?.role !== "assistant" || !Array.isArray(message.followUps)) return []
  return message.followUps.filter((item) => String(item || "").trim())
}

export function suggestionsByReply(messages) {
  return (messages || [])
    .filter((message) => message?.role === "assistant")
    .map((message) => ({ id: message.id, followUps: replySuggestions(message) }))
}

export function appendConversation(messages, userMessage, assistantMessage) {
  return [...(messages || []), userMessage, assistantMessage]
}

export function hotelTurnsFrom(messages) {
  return (messages || []).flatMap((message) => {
    const card = (message?.cards || []).find((item) => item?.type === "hotel")
    return card ? [{ id: message.id, card }] : []
  })
}

export function reduceHotelView(state, action) {
  const current = state || { pinnedId: null, latestId: null }
  if (action?.type === "show") {
    const known = (action.turns || []).some((turn) => turn.id === action.id)
    return known ? { ...current, pinnedId: action.id } : current
  }
  if (action?.type === "latest") return { ...current, pinnedId: null }
  if (action?.type === "new-search") {
    if (action.latestId === current.latestId) return current
    return { pinnedId: null, latestId: action.latestId || null }
  }
  return current
}

export function selectHotelShortlist(turns, pinnedId) {
  const list = Array.isArray(turns) ? turns : []
  const latest = list[list.length - 1] || null
  const pinned = pinnedId ? list.find((turn) => turn.id === pinnedId) || null : null
  const active = pinned || latest
  return {
    id: active?.id || null,
    card: active?.card || null,
    viewingEarlier: Boolean(pinned && latest && pinned.id !== latest.id),
  }
}

export function hotelReplyText(message) {
  const card = (message?.cards || []).find((item) => item?.type === "hotel")
  if (!card?.data) return null
  const data = card.data
  const hotels = Array.isArray(data.hotels) ? data.hotels : []
  const guests = Number(data.guests)
  const details = [
    data.destination || "",
    data.checkIn && data.checkOut ? `${data.checkIn} to ${data.checkOut}` : "",
    guests > 0 ? `${guests} adult${guests === 1 ? "" : "s"}` : "",
    data.source ? `source ${data.source}` : "",
  ].filter(Boolean)
  const countLabel = hotels.length === 1 ? "1 stay is shown in the results." : `${hotels.length} stays are shown in the results.`
  const intro = hotels.length
    ? `Live hotel results${details.length ? ` for ${details.join(", ")}` : ""}. These are provider prices for those dates, not a historical guide estimate. ${countLabel}`
    : `I searched live stays${details.length ? ` for ${details.join(", ")}` : ""}. ${countLabel}`
  return data.limitation ? `${intro} ${data.limitation}` : intro
}

export function displayedChatText(message) {
  const summary = hotelReplyText(message)
  return summary == null ? String(message?.content || "") : summary
}

export function historicalPriceNotice(viewingEarlier) {
  return viewingEarlier
    ? "These prices are from this earlier search. They were not checked again."
    : ""
}

export function syncedHotelSelection(markers, selectedId) {
  if (!selectedId) return null
  return (markers || []).some((marker) => marker.id === selectedId) ? selectedId : null
}

export function discoveryForSession(session) {
  const turns = hotelTurnsFrom(session?.messages)
  const shortlist = selectHotelShortlist(turns, null)
  const data = shortlist.card?.data || null
  const hotels = Array.isArray(data?.hotels) ? data.hotels : []
  return {
    sessionId: session?.sessionId || null,
    card: shortlist.card || null,
    destination: data?.destination || "",
    checkIn: data?.checkIn || "",
    checkOut: data?.checkOut || "",
    guests: data?.guests ?? null,
    hotels,
    markers: hotelMapMarkers(hotels),
    selectedId: null,
    compareIds: [],
    searched: false,
  }
}

export function comparisonView(hotels, compareIds) {
  const listed = Array.isArray(hotels) ? hotels : []
  const ids = new Set(compareIds || [])
  return { listed, compared: listed.filter((hotel) => ids.has(hotel.id)) }
}
