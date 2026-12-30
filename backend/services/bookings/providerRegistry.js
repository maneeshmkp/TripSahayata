import { bookingProviders } from "./bookingProviders.js"

/**
 * Provider adapters normalize a confirmation into a TravelPlan booking.
 * A live adapter may search, create, fetch, or cancel only when that
 * provider's API actually supports the operation.
 *
 * MakeMyTrip, and the current flight/bus/train partner links, only open
 * an external website. They do not confirm a reservation back to TravelPlan.
 */

const adapters = new Map()

function continuationAdapter(id) {
  const source = bookingProviders[id] || bookingProviders.internal_record
  return {
    id,
    issuesReservations: source.issuesReservations === true,
    supportsWebhook: false,
    supportsRetrieval: false,
    supportsSearch: false,
    supportsCancel: false,
    search() {
      return unsupported(id, "search")
    },
    createBooking() {
      return unsupported(id, "createBooking")
    },
    getBooking() {
      return unsupported(id, "getBooking")
    },
    cancelBooking() {
      return unsupported(id, "cancelBooking")
    },
    normalizeBooking() {
      return unsupported(id, "normalizeBooking")
    },
  }
}

function unsupported(provider, operation) {
  const error = new Error(`${provider} does not support ${operation}`)
  error.statusCode = 501
  error.code = "provider_capability_unavailable"
  return Promise.reject(error)
}

export function registerBookingProvider(adapter) {
  if (!adapter?.id) throw new Error("provider id is required")
  adapters.set(adapter.id, adapter)
  return adapter
}

export function unregisterBookingProvider(id) {
  adapters.delete(id)
}

export function getBookingProvider(id) {
  const key = String(id || "").trim()
  if (adapters.has(key)) return adapters.get(key)
  if (key === "makemytrip") return continuationAdapter("makemytrip")
  if (bookingProviders[key]) return continuationAdapter(key)
  return null
}

export function listBookingProviders() {
  return [
    continuationAdapter("internal_record"),
    continuationAdapter("external_continuation"),
    continuationAdapter("makemytrip"),
    ...adapters.values(),
  ]
}
