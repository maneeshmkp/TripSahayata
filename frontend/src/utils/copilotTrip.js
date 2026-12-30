export function tripIdFromPath(pathname = "") {
  const match = String(pathname).match(/^\/itineraries\/([a-f\d]{24})(?:\/|$)/i)
  return match ? match[1] : ""
}

/** The open itinerary URL wins over a snapshot or an older copilot selection. */
export function resolveCopilotItineraryId({ pathname = "", propId = "", contextId = "" } = {}) {
  return tripIdFromPath(pathname) || String(propId || "") || String(contextId || "")
}
