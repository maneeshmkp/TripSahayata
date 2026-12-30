export const RECENT_FILTERS = [
  { id: "all", label: "All activity" },
  { id: "plan", label: "Plan a trip" },
  { id: "compare", label: "Compare stays" },
]

export function filterRecentSessions(sessions, filter) {
  const list = [...(sessions || [])].sort((left, right) => {
    const a = new Date(left?.lastActiveAt || 0).getTime()
    const b = new Date(right?.lastActiveAt || 0).getTime()
    return b - a
  })
  if (filter === "plan") return list.filter((session) => session?.activity?.plan)
  if (filter === "compare") return list.filter((session) => session?.activity?.compare)
  return list
}

export function recentEmptyLabel(filter) {
  if (filter === "plan") return "No trip-planning chats yet"
  if (filter === "compare") return "No stay comparisons yet"
  return "No saved chats yet"
}

export function recentThumbnailSrc(session) {
  const src = String(session?.thumbnail?.src || "").trim()
  return /^https:\/\//i.test(src) ? src : ""
}
