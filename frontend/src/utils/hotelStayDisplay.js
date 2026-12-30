export function hotelStayDayCount(stay) {
  const count = Number(stay?.endDay) - Number(stay?.startDay) + 1
  return Number.isFinite(count) && count > 0 ? count : 0
}

export function hotelStayDuration(stay) {
  const count = hotelStayDayCount(stay)
  if (!count) return ""
  return count === 1 ? "1-day stay" : `${count}-day stay`
}

export function hotelStayRange(stay) {
  const start = Number(stay?.startDay)
  const end = Number(stay?.endDay)
  if (!start || !end) return ""
  return start === end ? `Day ${start}` : `Day ${start} → Day ${end}`
}

export function hotelStayLabel(stay) {
  const name = String(stay?.hotelName || "").trim()
  const place = String(stay?.location || "").trim()
  const range = hotelStayRange(stay)
  const duration = hotelStayDuration(stay)
  return [name, place, range, duration].filter(Boolean).join(", ")
}
