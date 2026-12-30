import {
  LayoutDashboard,
  CalendarDays,
  Plane,
  Ticket,
  Wallet,
  FolderLock,
  Camera,
  BookOpen,
  Sparkles,
  Map,
  BarChart3,
  Navigation,
} from "lucide-react"

/**
 * Workspace tab definitions for the itinerary detail page.
 * Order controls both the desktop sticky nav and the tab switcher.
 */
export const WORKSPACE_TABS = [
  { id: "overview", label: "Overview", labelKey: "workspace.overview", icon: LayoutDashboard },
  { id: "travel", label: "Travel Mode", shortLabel: "Travel", labelKey: "workspace.travel", shortLabelKey: "workspace.travelShort", icon: Navigation },
  { id: "schedule", label: "Schedule", labelKey: "workspace.schedule", icon: CalendarDays },
  { id: "transport", label: "Transport", labelKey: "workspace.transport", icon: Plane },
  { id: "bookings", label: "Bookings", labelKey: "workspace.bookings", icon: Ticket },
  { id: "finance", label: "Finance", labelKey: "workspace.finance", icon: Wallet },
  { id: "documents", label: "Documents", labelKey: "workspace.documents", icon: FolderLock },
  { id: "memories", label: "Memories", labelKey: "workspace.memories", icon: Camera },
  { id: "story", label: "Story", labelKey: "workspace.story", icon: BookOpen },
  { id: "ai", label: "AI", labelKey: "workspace.ai", icon: Sparkles },
  { id: "map", label: "Maps", labelKey: "workspace.maps", icon: Map },
  { id: "insights", label: "Insights", labelKey: "workspace.insights", icon: BarChart3 },
]

/** Primary tabs surfaced in the mobile bottom navigation. */
export const MOBILE_TABS = ["overview", "travel", "schedule", "ai"]

/**
 * Legacy deep-link hashes (used by notifications, e.g. `/itineraries/:id#budget`)
 * mapped to the workspace tab that now owns that feature.
 */
export const HASH_TO_TAB = {
  overview: "overview",
  travel: "travel",
  "travel-mode": "travel",
  now: "travel",
  schedule: "schedule",
  itinerary: "schedule",
  transport: "transport",
  flights: "transport",
  availability: "transport",
  trains: "transport",
  buses: "transport",
  bookings: "bookings",
  calendar: "bookings",
  finance: "finance",
  budget: "finance",
  expenses: "finance",
  documents: "documents",
  memories: "memories",
  story: "story",
  ai: "ai",
  packing: "ai",
  risks: "ai",
  copilot: "ai",
  map: "map",
  "trip-map": "map",
  nearby: "map",
  insights: "insights",
  reviews: "insights",
  highlights: "insights",
  similar: "insights",
}

export function tabFromHash(hash = "") {
  const key = String(hash || "").replace(/^#/, "").trim().toLowerCase()
  return HASH_TO_TAB[key] || null
}

export function formatTripDate(dateString) {
  if (!dateString) return ""
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  })
}

export function categoryIcon(category) {
  const icons = {
    sightseeing: "🏛️",
    adventure: "🏔️",
    cultural: "🎭",
    relaxation: "🧘",
    dining: "🍽️",
    shopping: "🛍️",
  }
  return icons[category] || "📍"
}

/** Derive a human trip status from start date + duration (no backend field). */
function localYmd(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Trip day for a calendar date. Day 1 is the UTC calendar date of `startDate`, matching the server.
 * Returns 0 before the trip and a number past `totalDays` after it.
 */
export function tripDayNumber(itinerary, todayYmd = localYmd()) {
  const start = itinerary?.startDate ? new Date(itinerary.startDate) : null
  if (!start || Number.isNaN(start.getTime())) return null
  const startMs = Date.parse(`${start.toISOString().slice(0, 10)}T00:00:00Z`)
  const todayMs = Date.parse(`${todayYmd}T00:00:00Z`)
  if (Number.isNaN(todayMs)) return null
  return Math.floor((todayMs - startMs) / 86400000) + 1
}

/** Day to feature as "today": Travel Mode's destination day when loaded, else the clamped device-date day. */
export function featuredDayNumber(itinerary, travelModeData = null, todayYmd = localYmd()) {
  const total = Math.max(1, Number(itinerary?.totalDays) || itinerary?.days?.length || 1)
  const fromTravel = Number(travelModeData?.tripStatus?.currentDay)
  if (Number.isFinite(fromTravel) && fromTravel >= 1) return Math.min(fromTravel, total)
  const day = tripDayNumber(itinerary, todayYmd)
  return day == null ? 1 : Math.min(Math.max(day, 1), total)
}

/** Device-date fallback. Travel Mode's destination-time status wins when it has loaded. */
export function deriveTripStatus(itinerary, todayYmd = localYmd()) {
  const day = tripDayNumber(itinerary, todayYmd)
  if (day == null) return { key: "planned", label: "Planned" }
  const totalDays = Math.max(1, Number(itinerary.totalDays) || 1)
  if (day > totalDays) return { key: "completed", label: "Completed" }
  if (day < 1) return { key: "upcoming", label: "Upcoming" }
  return { key: "active", label: "In progress" }
}
