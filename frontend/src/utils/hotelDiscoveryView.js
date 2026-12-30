import { hotelPriceBasisLabel, listedHotelPrice } from "./copilotPrice"

const RESULT_TITLES = {
  cheapest_available: "Lowest nightly price among returned stays",
  cheapest_decent: "Cheapest decent option",
  best_rated: "Best rated",
  budget: "Budget stays",
  midrange: "Mid-range stays",
  houseboat: "Houseboats",
  hostel: "Hostels",
  standard: "Standard hotels",
  luxury: "Luxury stays",
  more_comfort: "More comfort",
  amenities: "More amenities",
  value: "Value for money",
  location: "Location",
  lowest_price: "Lowest nightly price among returned stays",
  compare: "Compare options",
}

export function discoveryResultTitle(preference, destination) {
  return RESULT_TITLES[preference] || `Stays in ${destination || "this search"}`
}

export function discoveryGridColumns(mode) {
  if (mode === "columns") return "minmax(16rem, 30%) minmax(0, 1fr) minmax(12rem, 26%)"
  if (mode === "split") return "minmax(16rem, 38%) minmax(0, 1fr)"
  return ""
}

export const DISCOVERY_COLUMN_LIMITS = {
  chat: [280, 560],
  results: [320, 980],
  map: [240, 720],
}

export function discoveryResizeEnabled(mode) {
  return mode === "columns"
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

export function resizeDiscoveryColumns({ chat, map, viewport, divider, delta } = {}) {
  const total = Math.max(0, Number(viewport) || 0)
  let nextChat = Number(chat) || 360
  let nextMap = Number(map) || 320
  const shift = Number(delta) || 0
  if (divider === "chat") nextChat += shift
  if (divider === "map") nextMap -= shift
  nextChat = clamp(nextChat, DISCOVERY_COLUMN_LIMITS.chat[0], DISCOVERY_COLUMN_LIMITS.chat[1])
  nextMap = clamp(nextMap, DISCOVERY_COLUMN_LIMITS.map[0], DISCOVERY_COLUMN_LIMITS.map[1])
  let results = total - nextChat - nextMap
  if (results < DISCOVERY_COLUMN_LIMITS.results[0]) {
    const deficit = DISCOVERY_COLUMN_LIMITS.results[0] - results
    if (divider === "map") nextMap -= deficit
    else nextChat -= deficit
  } else if (results > DISCOVERY_COLUMN_LIMITS.results[1]) {
    const extra = results - DISCOVERY_COLUMN_LIMITS.results[1]
    if (divider === "map") nextMap += extra
    else nextChat += extra
  }
  nextChat = clamp(nextChat, DISCOVERY_COLUMN_LIMITS.chat[0], DISCOVERY_COLUMN_LIMITS.chat[1])
  nextMap = clamp(nextMap, DISCOVERY_COLUMN_LIMITS.map[0], DISCOVERY_COLUMN_LIMITS.map[1])
  results = total - nextChat - nextMap
  return { chat: Math.round(nextChat), map: Math.round(nextMap), results: Math.round(results) }
}

export function discoveryMapLayoutKey(widths) {
  return `${Math.round(widths?.chat || 0)}:${Math.round(widths?.map || 0)}`
}

const DISCOVERY_COLUMN_KEY = "tripsahayata.discovery.columns"

export function readDiscoveryColumns(storage) {
  if (!storage) return null
  try {
    const parsed = JSON.parse(storage.getItem(DISCOVERY_COLUMN_KEY) || "null")
    const chat = Number(parsed?.chat)
    const map = Number(parsed?.map)
    if (!Number.isFinite(chat) || !Number.isFinite(map)) return null
    return resizeDiscoveryColumns({ chat, map, viewport: 1280, divider: "chat", delta: 0 })
  } catch {
    return null
  }
}

export function writeDiscoveryColumns(storage, widths) {
  if (!storage || !widths) return
  storage.setItem(DISCOVERY_COLUMN_KEY, JSON.stringify({ chat: widths.chat, map: widths.map }))
}

export function discoveryPanels(width) {
  const value = Number(width) || 0
  if (value >= 1100) return { mode: "columns", panels: ["chat", "results", "map"] }
  if (value >= 768) return { mode: "split", panels: ["chat", "results", "map"] }
  return { mode: "tabs", panels: ["chat", "results", "map"] }
}

export function conversationHasHotelWorkspace(messages) {
  return (messages || []).some((message) => (message?.cards || []).some((card) => card?.type === "hotel" && card.data))
}

export function workspaceLayoutWidth(hostWidth, viewportWidth) {
  const host = Number(hostWidth)
  if (host > 0) return host
  return Number(viewportWidth) || 0
}

export function discoveryPresentation({ workspaceMode, viewportWidth }) {
  if (workspaceMode !== "full") return { mode: "embedded", panels: ["chat"] }
  return discoveryPanels(viewportWidth)
}

export function copilotWorkspaceHost({ pathname, viewportWide, profileDock, open, workspaceMode, messages } = {}) {
  const fullPage = workspaceMode === "full" && conversationHasHotelWorkspace(messages)
  if (pathname === "/profile" && viewportWide && profileDock && !fullPage && !open) {
    return { host: "profile-dock", fullPage: false, layout: "embedded" }
  }
  if (fullPage) return { host: "full-page", fullPage: true, layout: "workspace" }
  if (open || workspaceMode === "full") return { host: "dialog", fullPage: false, layout: "embedded" }
  return { host: "closed", fullPage: false, layout: "embedded" }
}

export function nextCopilotNavigation(action, state = {}) {
  const current = {
    open: false,
    workspaceMode: "dock",
    sessionId: null,
    messages: [],
    ...state,
  }
  if (action?.type === "open-saved") {
    const messages = action.messages || []
    const hotel = conversationHasHotelWorkspace(messages)
    return {
      ...current,
      sessionId: action.sessionId || current.sessionId,
      messages,
      open: true,
      workspaceMode: hotel ? "full" : "dock",
      fullPage: hotel,
      searched: false,
    }
  }
  if (action?.type === "close") {
    return { ...current, open: false, workspaceMode: "dock", fullPage: false, searched: false }
  }
  if (action?.type === "new-chat") {
    return {
      open: true,
      workspaceMode: "dock",
      sessionId: null,
      messages: [{ id: "welcome", role: "assistant", content: "Hi" }],
      fullPage: false,
      searched: false,
    }
  }
  if (action?.type === "refresh") {
    const messages = action.messages || []
    const full = action.presentation === "full" && conversationHasHotelWorkspace(messages)
    return {
      open: full,
      workspaceMode: full ? "full" : "dock",
      sessionId: action.sessionId || null,
      messages,
      fullPage: full,
      searched: false,
    }
  }
  return { ...current, fullPage: false, searched: false }
}

export function hotelMapMarkers(hotels) {
  return (hotels || []).flatMap((hotel) => {
    const lat = Number(hotel?.coordinates?.lat)
    const lng = Number(hotel?.coordinates?.lng)
    if (!hotel?.id || !Number.isFinite(lat) || !Number.isFinite(lng)) return []
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return []
    return [{ id: hotel.id, lat, lng, title: hotel.name || "Hotel" }]
  })
}

export function markerForHotel(markers, id) {
  return (markers || []).find((marker) => marker.id === id) || null
}

const COMPARE_FIELDS = [
  ["Price", (hotel) => {
    const amount = listedHotelPrice(hotel)
    if (amount == null) return null
    const basis = hotelPriceBasisLabel(hotel)
    return `${hotel.currency || "INR"} ${amount}${basis ? ` ${basis}` : ""}`
  }],
  ["Rating", (hotel) => (Number(hotel.rating) > 0 ? String(hotel.rating) : null)],
  ["Reviews", (hotel) => (hotel.reviewCount ? String(hotel.reviewCount) : null)],
  ["Type", (hotel) => hotel.propertyType || null],
  ["Class", (hotel) => (hotel.hotelClass ? `${hotel.hotelClass}-star` : null)],
  ["Area", (hotel) => hotel.location || hotel.destination || null],
  ["Amenities", (hotel) => (Array.isArray(hotel.amenities) && hotel.amenities.length ? hotel.amenities.join(", ") : null)],
]

export function compareHotelRows(hotels) {
  const list = (hotels || []).filter((hotel) => hotel?.name).slice(0, 4)
  const rows = COMPARE_FIELDS.map(([label, read]) => {
    const values = list.map((hotel) => read(hotel))
    if (values.every((value) => value == null)) return null
    return { label, values }
  }).filter(Boolean)
  return { names: list.map((hotel) => hotel.name), rows }
}
