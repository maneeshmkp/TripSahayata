/**
 * Helpers for the landing trip-planning bar.
 * Maps UI fields onto CreateItinerary prefill (destination + nights).
 */

export const CREATE_PREFILL_KEY = "travelplan-create-prefill"

export function stashCreatePrefill(prefilled) {
  try {
    sessionStorage.setItem(CREATE_PREFILL_KEY, JSON.stringify(prefilled))
  } catch {
    /* ignore quota / private mode */
  }
}

export function takeCreatePrefill() {
  try {
    const raw = sessionStorage.getItem(CREATE_PREFILL_KEY)
    if (!raw) return null
    sessionStorage.removeItem(CREATE_PREFILL_KEY)
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function nightsBetween(startDate, endDate) {
  if (!startDate || !endDate) return null
  const start = new Date(`${startDate}T12:00:00`)
  const end = new Date(`${endDate}T12:00:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
  const diffMs = end.getTime() - start.getTime()
  if (diffMs <= 0) return null
  return Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)))
}

export function buildCreatePrefill({ destination, startDate, endDate, nightsFallback = 3 }) {
  const nights = nightsBetween(startDate, endDate) ?? nightsFallback
  const dest = String(destination || "").trim()
  return {
    destination: dest,
    numberOfNights: nights,
    title: dest ? `${dest} trip` : "",
  }
}
