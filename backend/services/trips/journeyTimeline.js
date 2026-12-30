import { sanitizeBookingUrl } from "../../utils/bookingUrlValidator.js"

/**
 * Pure journey timeline builder.
 * Source of truth stays in itinerary days, activities, and bookings.
 * Calendar links are used only to avoid emitting a second copy of the same item.
 */

function norm(value) {
  return String(value || "").trim().toLowerCase()
}

export function timeToMinutes(value) {
  const s = String(value || "").trim()
  if (!s) return null
  const match = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = Number(match[2] || 0)
  const meridiem = (match[3] || "").toLowerCase()
  if (hours > 23 || minutes > 59) return null
  if (meridiem === "pm" && hours < 12) hours += 12
  if (meridiem === "am" && hours === 12) hours = 0
  if (!meridiem && hours > 23) return null
  return hours * 60 + minutes
}

function startOfDay(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  date.setHours(0, 0, 0, 0)
  return date
}

export function dayNumberForDate(startDate, value) {
  const start = startOfDay(startDate)
  const target = startOfDay(value)
  if (!start || !target) return null
  const diff = Math.round((target.getTime() - start.getTime()) / 86400000)
  if (diff < 0) return null
  return diff + 1
}

function dateForDayNumber(startDate, dayNumber) {
  const start = startOfDay(startDate)
  if (!start || !dayNumber) return null
  start.setDate(start.getDate() + (Number(dayNumber) - 1))
  return start.toISOString()
}

function combineDateAndMinutes(isoDate, minutes) {
  if (!isoDate) return null
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return null
  if (minutes == null) return date.toISOString()
  date.setHours(0, 0, 0, 0)
  date.setMinutes(minutes)
  return date.toISOString()
}

function bookingStart(booking) {
  if (booking.bookingType === "hotel") return booking.checkIn || booking.eventDate || booking.departureDate
  return booking.departureDate || booking.eventDate || booking.checkIn || null
}

function bookingEnd(booking) {
  if (booking.bookingType === "hotel") return booking.checkOut || booking.arrivalDate || null
  return booking.arrivalDate || booking.checkOut || null
}

function bookingTitle(booking) {
  if (booking.bookingType === "flight") {
    const route = [booking.originCode, booking.destinationCode].filter(Boolean).join(" → ")
    return [booking.flightNumber, route, booking.provider].filter(Boolean).join(" · ") || "Flight"
  }
  return booking.locationName || booking.provider || booking.bookingType || "Booking"
}

function bookingMinutes(booking) {
  const start = bookingStart(booking)
  if (!start) return null
  const date = new Date(start)
  if (Number.isNaN(date.getTime())) return null
  if (date.getHours() === 0 && date.getMinutes() === 0 && String(start).length <= 10) return null
  return date.getHours() * 60 + date.getMinutes()
}

function sortItems(items) {
  return [...items].sort((a, b) => {
    const am = a.sortMinutes == null ? 24 * 60 + 1 : a.sortMinutes
    const bm = b.sortMinutes == null ? 24 * 60 + 1 : b.sortMinutes
    if (am !== bm) return am - bm
    return String(a.title).localeCompare(String(b.title))
  })
}

function publicItem(item) {
  const { sortMinutes, ...rest } = item
  return rest
}

/**
 * @param {{
 *   startDate?: string|Date|null,
 *   days?: Array<object>,
 *   bookings?: Array<object>,
 *   calendarLinks?: Array<{ sourceType: string, sourceId: string }>
 * }} input
 */
export function buildJourneyTimeline(input = {}) {
  const days = Array.isArray(input.days) ? input.days : []
  const bookings = Array.isArray(input.bookings) ? input.bookings : []
  const calendarLinks = Array.isArray(input.calendarLinks) ? input.calendarLinks : []
  const startDate = input.startDate || null

  const linkedBookingIds = new Set(
    calendarLinks
      .filter((link) => link?.sourceType === "booking" && link.sourceId)
      .map((link) => String(link.sourceId)),
  )
  const linkedActivityIds = new Set(
    calendarLinks
      .filter((link) => link?.sourceType === "activity" && link.sourceId)
      .map((link) => String(link.sourceId)),
  )

  const bookedItemKeys = new Set(
    bookings.map((booking) => booking.planLink?.itemKey).filter(Boolean),
  )

  const hotelBookingNames = new Set(
    bookings
      .filter((booking) => booking.bookingType === "hotel")
      .flatMap((booking) => [norm(booking.locationName), norm(booking.provider)])
      .filter(Boolean),
  )

  const activityBookingKeys = new Set(
    bookings
      .filter((booking) => booking.bookingType === "activity" || booking.bookingType === "restaurant")
      .map((booking) => {
        const day = dayNumberForDate(startDate, bookingStart(booking))
        return `${day || ""}:${norm(booking.locationName || booking.provider)}`
      })
      .filter((key) => !key.endsWith(":")),
  )

  const buckets = new Map()

  function ensureBucket(dayNumber, date, label) {
    const key = dayNumber == null ? `date:${date || "unscheduled"}` : `day:${dayNumber}`
    if (!buckets.has(key)) {
      buckets.set(key, {
        dayNumber: dayNumber == null ? null : Number(dayNumber),
        date: date || null,
        label: label || "",
        items: [],
      })
    }
    return buckets.get(key)
  }

  for (const day of days) {
    const dayNumber = Number(day.dayNumber) || null
    const date = dateForDayNumber(startDate, dayNumber)
    const bucket = ensureBucket(dayNumber, date, day.dayLabel || "")

    const hotelName = day.hotel?.name
    const hotelKey = day._id ? `hotel:${day._id}` : ""
    if (hotelName && !hotelBookingNames.has(norm(hotelName)) && !bookedItemKeys.has(hotelKey)) {
      const minutes = timeToMinutes(day.hotel.checkIn)
      bucket.items.push({
        id: `hotel_${day._id || dayNumber}`,
        type: "hotel",
        source: "itinerary",
        title: hotelName,
        startTime: day.hotel.checkIn || null,
        endTime: day.hotel.checkOut || null,
        startAt: combineDateAndMinutes(date, minutes),
        endAt: null,
        location: { name: day.hotel.location || "" },
        status: "planned",
        plannedCost: day.hotel.plannedCost == null ? null : Number(day.hotel.plannedCost),
        currency: day.hotel.currency || null,
        bookable: Boolean(day.hotel.discovery?.sourceId),
        providerUrl: sanitizeBookingUrl(day.hotel.discovery?.url) || "",
        planRef: day.hotel.discovery?.sourceId
          ? { kind: "hotel", dayNumber, dayId: day._id ? String(day._id) : "" }
          : null,
        sortMinutes: minutes,
      })
    }

    for (const [index, meal] of (day.meals || []).entries()) {
      const minutes = timeToMinutes(meal.time)
      bucket.items.push({
        id: `meal_${day._id || dayNumber}_${index}`,
        type: "meal",
        source: "itinerary",
        title: meal.restaurant || meal.type || "Meal",
        startTime: meal.time || null,
        endTime: null,
        startAt: combineDateAndMinutes(date, minutes),
        endAt: null,
        location: { name: meal.location || "" },
        status: "planned",
        mealType: meal.type || null,
        sortMinutes: minutes,
      })
    }

    for (const [index, transfer] of (day.transfers || []).entries()) {
      const transferKey = transfer._id ? `transfer:${transfer._id}` : ""
      if (transferKey && bookedItemKeys.has(transferKey)) continue
      const minutes = timeToMinutes(transfer.time)
      bucket.items.push({
        id: `transfer_${day._id || dayNumber}_${index}`,
        type: "transfer",
        source: "itinerary",
        title: `${transfer.from} → ${transfer.to}`,
        startTime: transfer.time || null,
        endTime: null,
        startAt: combineDateAndMinutes(date, minutes),
        endAt: null,
        location: { name: transfer.to || "" },
        status: "planned",
        mode: transfer.mode || null,
        plannedCost: transfer.plannedCost == null ? null : Number(transfer.plannedCost),
        currency: transfer.currency || null,
        bookable: transfer.mode === "flight" && Boolean(transfer.discovery?.sourceId),
        providerUrl: sanitizeBookingUrl(transfer.discovery?.url) || "",
        planRef:
          transfer.mode === "flight" && transfer.discovery?.sourceId
            ? { kind: "flight", dayNumber, transferId: transfer._id ? String(transfer._id) : "" }
            : null,
        sortMinutes: minutes,
      })
    }

    for (const activity of day.activities || []) {
      if (!activity || !activity._id && !activity.name) continue
      const activityId = activity._id ? String(activity._id) : ""
      const titleKey = `${dayNumber || ""}:${norm(activity.name)}`
      if (activityBookingKeys.has(titleKey) || bookedItemKeys.has(`activity:${activityId}`)) continue
      const minutes = timeToMinutes(activity.time)
      bucket.items.push({
        id: activityId ? `activity_${activityId}` : `activity_${dayNumber}_${norm(activity.name)}`,
        type: activity.category === "dining" ? "meal" : "activity",
        source: "itinerary",
        title: activity.name,
        startTime: activity.time || null,
        endTime: null,
        startAt: combineDateAndMinutes(date, minutes),
        endAt: null,
        location: {
          name: activity.location || "",
          latitude: activity.latitude ?? null,
          longitude: activity.longitude ?? null,
        },
        status: activity.skipped ? "skipped" : "planned",
        visitStatus: activity.visitStatus === "visited" || activity.visitStatus === "skipped" ? activity.visitStatus : "planned",
        activityId,
        category: activity.category || null,
        plannedCost:
          activity.discovery?.currency && Number(activity.cost) > 0 ? Number(activity.cost) : null,
        currency: activity.discovery?.currency || null,
        bookable: Boolean(activity.discovery?.sourceId),
        providerUrl: sanitizeBookingUrl(activity.discovery?.url) || "",
        planRef: activity.discovery?.sourceId
          ? {
              kind: activity.category === "dining" ? "restaurant" : "activity",
              dayNumber,
              activityId,
            }
          : null,
        calendarLinked: activityId ? linkedActivityIds.has(activityId) : false,
        sortMinutes: minutes,
      })
    }
  }

  const seenBookingIds = new Set()
  for (const booking of bookings) {
    const id = booking._id ? String(booking._id) : ""
    if (!id || seenBookingIds.has(id)) continue
    seenBookingIds.add(id)

    const start = bookingStart(booking)
    const end = bookingEnd(booking)
    let dayNumber = booking.planLink?.dayNumber || dayNumberForDate(startDate, start)
    const known = [...buckets.values()].some((bucket) => bucket.dayNumber === dayNumber)
    if (!known) dayNumber = dayNumber || null
    const date = start ? new Date(start).toISOString() : dateForDayNumber(startDate, dayNumber)
    const bucket = ensureBucket(dayNumber, date ? String(date).slice(0, 10) : null, "")
    const minutes = bookingMinutes(booking)

    bucket.items.push({
      id: `booking_${id}`,
      type: booking.bookingType || "other",
      source: "booking",
      title: bookingTitle(booking),
      startTime: null,
      endTime: null,
      startAt: start ? new Date(start).toISOString() : null,
      endAt: end ? new Date(end).toISOString() : null,
      location: {
        name: booking.locationName || booking.hotelAddress || "",
        latitude: booking.latitude ?? null,
        longitude: booking.longitude ?? null,
      },
      status: booking.status || "confirmed",
      bookingId: id,
      recordKind: booking.recordKind || "manual",
      paymentStatus: booking.paymentStatus || null,
      plannedCost: booking.plannedCost == null ? null : Number(booking.plannedCost),
      actualBookingCost: booking.actualBookingCost == null ? null : Number(booking.actualBookingCost),
      priceDifference:
        booking.plannedCost == null || booking.actualBookingCost == null
          ? null
          : Math.round((Number(booking.actualBookingCost) - Number(booking.plannedCost)) * 100) / 100,
      currency: booking.currency || null,
      providerUrl: booking.providerUrl || "",
      issuedByTravelPlan:
        booking.recordKind === "internal_record" || booking.recordKind === "provider_continuation" ? false : undefined,
      calendarLinked: linkedBookingIds.has(id),
      sortMinutes: minutes,
    })
  }

  const ordered = [...buckets.values()].sort((a, b) => {
    if (a.dayNumber != null && b.dayNumber != null) return a.dayNumber - b.dayNumber
    if (a.dayNumber != null) return -1
    if (b.dayNumber != null) return 1
    return String(a.date || "").localeCompare(String(b.date || ""))
  })

  return ordered.map((bucket) => ({
    dayNumber: bucket.dayNumber,
    date: bucket.date,
    label: bucket.label,
    items: sortItems(bucket.items).map(publicItem),
  }))
}
