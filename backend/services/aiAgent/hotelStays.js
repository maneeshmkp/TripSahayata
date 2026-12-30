const NO_HOTEL = "This trip doesn't have a planned hotel yet."
const INCOMPLETE = "I couldn't determine a complete hotel stay from the current itinerary."
const COUNTS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]

function text(value) {
  return String(value ?? "").trim()
}

function calendarDate(value) {
  const match = text(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${match[1]}-${match[2]}-${match[3]}`
}

function addDays(iso, days) {
  const start = calendarDate(iso)
  if (!start) return null
  const [year, month, day] = start.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  const pad = (n) => String(n).padStart(2, "0")
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

export function formatStayDate(iso) {
  const date = calendarDate(iso)
  if (!date) return ""
  const [year, month, day] = date.split("-").map(Number)
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)))
}

function identity(hotel) {
  const discovery = hotel.discovery || {}
  const cost = hotel.plannedCost == null || hotel.plannedCost === "" ? "" : String(Number(hotel.plannedCost))
  return [
    text(hotel.name).toLowerCase(),
    text(hotel.location).toLowerCase(),
    cost,
    text(hotel.currency).toLowerCase(),
    text(hotel.checkIn).toLowerCase(),
    text(hotel.checkOut).toLowerCase(),
    text(discovery.source).toLowerCase(),
    text(discovery.sourceId).toLowerCase(),
    text(discovery.provider).toLowerCase(),
  ].join("|")
}

function stayDates(hotel, startDay, endDay, tripStart) {
  const checkIn = calendarDate(hotel.checkIn)
  const checkOut = calendarDate(hotel.checkOut)
  if (checkIn && checkOut) return { startDate: checkIn, endDate: checkOut }
  const startDate = addDays(tripStart, startDay - 1)
  const endDate = addDays(tripStart, endDay - 1)
  if (startDate && endDate) return { startDate, endDate }
  return { startDate: null, endDate: null }
}

function toStay(days, tripStart, fallbackCurrency) {
  const first = days[0]
  const last = days[days.length - 1]
  const hotel = first.hotel
  const dates = stayDates(hotel, first.dayNumber, last.dayNumber, tripStart)
  const currency = text(hotel.currency) || text(fallbackCurrency) || null
  return {
    hotelName: text(hotel.name),
    location: text(hotel.location),
    startDay: first.dayNumber,
    endDay: last.dayNumber,
    dayCount: last.dayNumber - first.dayNumber + 1,
    startDate: dates.startDate,
    endDate: dates.endDate,
    plannedCost: hotel.plannedCost == null || hotel.plannedCost === "" ? null : Number(hotel.plannedCost),
    currency,
  }
}

export function aggregateHotelStays(days = [], { startDate = null, currency = null } = {}) {
  const rows = [...days]
    .filter((day) => day && Number.isFinite(Number(day.dayNumber)))
    .sort((a, b) => Number(a.dayNumber) - Number(b.dayNumber))
  let incomplete = false
  const stays = []
  let current = []

  const flush = () => {
    if (!current.length) return
    stays.push(toStay(current, startDate, currency))
    current = []
  }

  for (const day of rows) {
    const hotel = day.hotel
    const named = hotel && text(hotel.name)
    if (!named) {
      if (hotel && typeof hotel === "object" && Object.keys(hotel).length) incomplete = true
      flush()
      continue
    }
    const key = identity(hotel)
    const previous = current[current.length - 1]
    const consecutive = previous && Number(day.dayNumber) === Number(previous.dayNumber) + 1 && identity(previous.hotel) === key
    if (!consecutive) flush()
    current.push(day)
  }
  flush()

  return { stays, incomplete }
}

function costSentence(stay) {
  if (stay.plannedCost == null || Number.isNaN(stay.plannedCost)) return ""
  return ` Planned cost ${stay.currency || ""} ${stay.plannedCost}.`.replace(/\s+/g, " ")
}

function rangeLabel(stay) {
  if (stay.startDate && stay.endDate) {
    const start = formatStayDate(stay.startDate)
    const end = formatStayDate(stay.endDate)
    if (start && end) return start === end ? start : `${start}–${end}`
  }
  return stay.startDay === stay.endDay ? `Day ${stay.startDay}` : `Days ${stay.startDay}–${stay.endDay}`
}

export function describeHotelStays({ stays = [], incomplete = false } = {}, { totalDays = null } = {}) {
  if (!stays.length) return incomplete ? INCOMPLETE : NO_HOTEL
  if (stays.length === 1) {
    const stay = stays[0]
    const where = stay.location ? ` in ${stay.location}` : ""
    const cost = costSentence(stay)
    const coversTrip = stay.startDay === 1 && totalDays != null && stay.dayCount === Number(totalDays)
    if (stay.startDate && stay.endDate && stay.startDate !== stay.endDate) {
      const from = formatStayDate(stay.startDate)
      const to = formatStayDate(stay.endDate)
      if (coversTrip) return `Your planned hotel is ${stay.hotelName}${where}, for your ${stay.dayCount}-day trip, from ${from} to ${to}.${cost}`
      return `Your planned stay is ${stay.hotelName}${where}, from ${from} to ${to}.${cost}`
    }
    if (coversTrip) return `Your planned hotel is ${stay.hotelName}${where}, for your ${stay.dayCount}-day trip.${cost}`
    if (stay.startDay === stay.endDay) return `Your planned hotel is ${stay.hotelName}${where}, for day ${stay.startDay}.${cost}`
    return `Your planned hotel is ${stay.hotelName}${where}, for days ${stay.startDay}–${stay.endDay}.${cost}`
  }
  const count = COUNTS[stays.length] || String(stays.length)
  const lines = stays.map((stay) => `- ${rangeLabel(stay)}: ${stay.hotelName}`)
  return `Your trip has ${count} hotel stays:\n\n${lines.join("\n")}`
}

export function readHotelStays(context) {
  const aggregated = aggregateHotelStays(context?.days || [], {
    startDate: context?.trip?.startDate || null,
    currency: context?.trip?.budget?.currency || null,
  })
  return {
    stays: aggregated.stays,
    reply: describeHotelStays(aggregated, { totalDays: context?.trip?.totalDays || null }),
  }
}

export function daySpanLabel(start, end) {
  const from = Number(start)
  const to = Number(end || start)
  if (!Number.isInteger(from) || from < 1) return ""
  if (from === to) return `Day ${from}`
  return `Days ${Math.min(from, to)}–${Math.max(from, to)}`
}

export function staysOverlapping(stays = [], start, end) {
  const from = Number(start)
  const to = Number(end || start)
  if (!Number.isInteger(from) || from < 1) return stays
  const low = Math.min(from, to)
  const high = Math.max(from, to)
  return stays.filter((stay) => stay.endDay >= low && stay.startDay <= high)
}

function daysInStay(stay, start, end) {
  const low = Math.max(stay.startDay, Math.min(Number(start), Number(end || start)))
  const high = Math.min(stay.endDay, Math.max(Number(start), Number(end || start)))
  const days = []
  for (let day = low; day <= high; day += 1) days.push(day)
  return days
}

export function selectCheaperHotelDays(context, start, end) {
  const target = hotelTargetForDays(context, start, end)
  if (target.kind === "missing" || target.kind === "ambiguous") return target
  if (target.kind === "stay") {
    return { kind: "stay", dayNumbers: target.dayNumbers, anchorDay: target.dayNumbers[0], stay: target.stay, stays: target.stays }
  }
  const first = target.stays[0]
  if (!first) return { kind: "none", stays: [] }
  const dayNumbers = []
  for (let day = first.startDay; day <= first.endDay; day += 1) dayNumbers.push(day)
  return { kind: "stay", dayNumbers, anchorDay: first.startDay, stay: first, stays: [first] }
}

export function hotelTargetForDays(context, start, end) {
  const read = readHotelStays(context)
  if (!start) return { kind: "unspecified", stays: read.stays }
  const matched = staysOverlapping(read.stays, start, end)
  const label = daySpanLabel(start, end)
  if (!matched.length) {
    const single = Number(start) === Number(end || start)
    return {
      kind: "missing",
      stays: [],
      reply: single ? `${label} doesn't have a planned hotel yet.` : `${label} don't have a planned hotel yet.`,
    }
  }
  if (matched.length > 1) {
    const lines = matched.map((stay) => `- ${daySpanLabel(stay.startDay, stay.endDay)}: ${stay.hotelName}`)
    return {
      kind: "ambiguous",
      stays: matched,
      reply: `${label} cover more than one hotel stay:\n\n${lines.join("\n")}`,
    }
  }
  const stay = matched[0]
  return { kind: "stay", stay, dayNumbers: daysInStay(stay, start, end), stays: matched }
}
