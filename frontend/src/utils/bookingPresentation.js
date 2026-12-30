const TYPE_FIELDS = {
  flight: ["flightNumber", "originCode", "destinationCode", "departureDate", "arrivalDate", "terminal", "gate", "seatNumber", "confirmationNumber"],
  bus: ["transportNumber", "originCode", "destinationCode", "departureDate", "arrivalDate", "seatNumber", "confirmationNumber"],
  train: ["transportNumber", "originCode", "destinationCode", "departureDate", "arrivalDate", "coach", "seatNumber", "confirmationNumber"],
  hotel: ["checkIn", "checkOut", "hotelAddress", "travelerNames", "confirmationNumber"],
}

export function bookingRouteLabel(booking) {
  const from = booking?.originCode || ""
  const to = booking?.destinationCode || ""
  if (from && to) return `${from} → ${to}`
  return booking?.locationName || ""
}

export function bookingReferenceLabel(booking) {
  if (!booking?.confirmationNumber && !booking?.bookingReference) return ""
  if (booking.bookingType === "flight" || booking.bookingType === "bus" || booking.bookingType === "train") {
    return booking.confirmationNumber ? `PNR: ${booking.confirmationNumber}` : booking.bookingReference
  }
  return booking.confirmationNumber || booking.bookingReference
}

export function visibleBookingFields(booking) {
  const keys = TYPE_FIELDS[booking?.bookingType] || ["confirmationNumber", "departureDate", "locationName"]
  return keys.filter((key) => {
    const value = booking?.[key]
    return Array.isArray(value) ? value.length > 0 : Boolean(value)
  })
}
