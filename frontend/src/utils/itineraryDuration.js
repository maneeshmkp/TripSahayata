function emptyDay(dayNumber, dayLabel = "") {
  return {
    dayNumber,
    dayLabel,
    hotel: { name: "", location: "", checkIn: "", checkOut: "" },
    transfers: [],
    activities: [
      {
        name: "",
        description: "",
        time: "",
        location: "",
        category: "sightseeing",
        duration: "",
        cost: "",
        latitude: "",
        longitude: "",
      },
    ],
    meals: [],
  }
}

function renumberDays(days) {
  return days.map((day, index) => ({ ...day, dayNumber: index + 1 }))
}

function isDepartureLabel(label) {
  return /depart|check-?out/i.test(String(label || ""))
}

function lengthIsAligned(nights, dayCount) {
  return Number.isInteger(nights) && nights >= 1 && nights <= 14 && dayCount === nights + 1
}

/** Blank days for a prefilled length. Names stay empty so nothing is presented as a booked stop. */
export function blankItineraryDays(totalDays) {
  const count = Number(totalDays)
  if (!Number.isInteger(count) || count < 1 || count > 15) return []
  return Array.from({ length: count }, (_, index) => emptyDay(index + 1, index === count - 1 ? "Departure" : ""))
}

/** Add or remove a day while a nights+1 plan keeps that length and its departure day. */
export function addItineraryDay(form) {
  const days = Array.isArray(form?.days) ? form.days : []
  const nights = Number(form?.numberOfNights)
  const aligned = lengthIsAligned(nights, days.length)
  if (aligned && nights >= 14) return { numberOfNights: nights, days }
  const blank = emptyDay(days.length + 1)
  const last = days[days.length - 1]
  const nextDays =
    aligned && isDepartureLabel(last?.dayLabel)
      ? renumberDays([...days.slice(0, -1), blank, last])
      : renumberDays([...days, blank])
  return {
    numberOfNights: aligned ? nextDays.length - 1 : nights + 1,
    days: nextDays,
  }
}

export function removeItineraryDay(form, index) {
  const days = Array.isArray(form?.days) ? form.days : []
  const nights = Number(form?.numberOfNights)
  const aligned = lengthIsAligned(nights, days.length)
  if (days.length <= 1 || (aligned && days.length <= 2)) return { numberOfNights: nights, days }
  const removed = days[index]
  let next = days.filter((_, dayIndex) => dayIndex !== index)
  if (aligned && isDepartureLabel(removed?.dayLabel) && next.length) {
    const lastIndex = next.length - 1
    if (!String(next[lastIndex]?.dayLabel || "").trim()) {
      next = next.map((day, dayIndex) => (dayIndex === lastIndex ? { ...day, dayLabel: "Departure" } : day))
    }
  }
  next = renumberDays(next)
  return {
    numberOfNights: aligned ? next.length - 1 : Math.max(1, nights - 1),
    days: next,
  }
}

const TEMPLATE_DESCRIPTION =
  /^(Template outline for .+?\. Not an AI-generated itinerary\.) \d+ days \(\d+ nights\)\.$/

/** Keep the generated template sentence aligned with the current length. Leave edited copy alone. */
export function syncTemplateDescription(description, nights, dayCount) {
  const text = String(description ?? "")
  const match = text.match(TEMPLATE_DESCRIPTION)
  if (!match || !Number.isInteger(nights) || !Number.isInteger(dayCount)) return text
  return `${match[1]} ${dayCount} days (${nights} nights).`
}

/** Apply an add/remove result without keeping the previous day list. */
export function applyItineraryLengthChange(form, next) {
  const days = Array.isArray(next?.days) ? next.days : []
  const nights = next?.numberOfNights
  return {
    ...form,
    numberOfNights: nights,
    days,
    description: syncTemplateDescription(form?.description, nights, days.length),
  }
}

export function tripLength(nights) {
  const count = Number(nights)
  if (!Number.isInteger(count) || count < 1 || count > 14) return null
  return { nights: count, days: count + 1 }
}

export function dayHeading(day) {
  const label = String(day?.dayLabel || "").replace(/^day\s*\d+\s*[—–:-]\s*/i, "").trim()
  return { number: day?.dayNumber, label }
}

/** Save and edit keep the generated day list, which must be nights + 1. */
export function draftFromGenerated(itinerary) {
  const length = tripLength(itinerary?.numberOfNights)
  const days = Array.isArray(itinerary?.days) ? itinerary.days : []
  return {
    numberOfNights: length?.nights ?? itinerary?.numberOfNights,
    totalDays: days.length,
    days,
    matches: Boolean(length) && days.length === length.days,
  }
}
