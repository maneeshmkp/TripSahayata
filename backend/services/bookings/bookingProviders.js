import { sanitizeBookingUrl } from "../../utils/bookingUrlValidator.js"

/**
 * Booking providers plug in here later.
 * A provider may search, hand the user a continuation URL, or — only if
 * issuesReservations is true and the provider API confirms it — create a reservation.
 * Nothing in this file issues a hotel or flight ticket.
 */
export const bookingProviders = {
  internal_record: {
    id: "internal_record",
    issuesReservations: false,
  },
  external_continuation: {
    id: "external_continuation",
    issuesReservations: false,
    continuationUrl(url) {
      return sanitizeBookingUrl(url)
    },
  },
}

export function assertTravelPlanDidNotReserve(providerId) {
  const provider = bookingProviders[providerId] || bookingProviders.internal_record
  return { providerId: provider.id, issued: provider.issuesReservations === true }
}
