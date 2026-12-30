function norm(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

export function bookingLock(activity, bookings = []) {
  const id = activity?._id || activity?.id
  const name = norm(activity?.name)
  for (const booking of bookings) {
    const status = String(booking.status || "").toLowerCase()
    if (status === "cancelled") continue
    const linked = booking.planLink?.activityId && id && String(booking.planLink.activityId) === String(id)
    const titled = name && norm(booking.locationName || booking.provider) === name
    if (!linked && !titled) continue
    if (status === "confirmed" || status === "completed" || status === "pending") {
      return { status, bookingId: String(booking._id || booking.id || "") }
    }
  }
  return null
}

export function stayLock(bookings = [], type) {
  const match = bookings.find((booking) => {
    const kind = booking.bookingType || booking.type
    const same = type === "activity" ? kind === "activity" || kind === "restaurant" : kind === type
    const status = String(booking.status || "").toLowerCase()
    return same && (status === "confirmed" || status === "completed" || status === "pending")
  })
  if (!match) return null
  return { status: String(match.status).toLowerCase() }
}

export function assertStayMutable(bookings, type, { userConfirmed = false } = {}) {
  const lock = stayLock(bookings, type)
  if (!lock) return
  if (lock.status === "confirmed" || lock.status === "completed") {
    const err = new Error(`This ${type} has a ${lock.status} booking, so I haven't changed it.`)
    err.statusCode = 409
    throw err
  }
  if (lock.status === "pending" && !userConfirmed) {
    const err = new Error(`This ${type} has a pending booking. Confirm the change before it is applied.`)
    err.statusCode = 409
    throw err
  }
}

export function assertActivityMutable(activity, bookings, { userConfirmed = false } = {}) {
  const lock = bookingLock(activity, bookings)
  if (!lock) return
  if (lock.status === "confirmed" || lock.status === "completed") {
    const err = new Error(`${activity.name} is a ${lock.status} booking and cannot be moved or removed.`)
    err.statusCode = 409
    throw err
  }
  if (lock.status === "pending" && !userConfirmed) {
    const err = new Error(`${activity.name} has a pending booking. Confirm the change before it is applied.`)
    err.statusCode = 409
    throw err
  }
}
