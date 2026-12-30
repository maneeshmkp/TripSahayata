import { normalizeCost } from "./budgetCalculations"

export function lodgingForCreate(hotel = {}) {
  const next = { ...(hotel || {}) }
  if (!next.discovery?.sourceId) delete next.rating
  return next
}

export function parseOptionalCoord(value, min, max) {
  if (value === "" || value === undefined || value === null) return undefined
  const n = Number(value)
  if (!Number.isFinite(n) || n < min || n > max) return undefined
  return n
}

/** The create request uses the form passed in, including its current day list and description. */
export function buildItineraryCreatePayload(formData, highlights) {
  const days = Array.isArray(formData?.days) ? formData.days : []
  return {
    ...formData,
    totalDays: days.length,
    highlights,
    budget: {
      min: Number(formData?.budget?.min) || undefined,
      max: Number(formData?.budget?.max) || undefined,
      currency: formData?.budget?.currency,
    },
    days: days.map((day) => ({
      ...day,
      hotel: lodgingForCreate(day.hotel),
      activities: (day.activities || []).map((activity) => {
        const latitude = parseOptionalCoord(activity.latitude, -90, 90)
        const longitude = parseOptionalCoord(activity.longitude, -180, 180)
        const next = { ...activity, cost: normalizeCost(activity.cost) }
        if (latitude !== undefined) next.latitude = latitude
        else delete next.latitude
        if (longitude !== undefined) next.longitude = longitude
        else delete next.longitude
        return next
      }),
    })),
  }
}
