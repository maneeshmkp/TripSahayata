import Booking from "../../models/Booking.js"
import { publishAsync, DOMAIN_EVENTS } from "../../events/index.js"
import { bookingSideEffectPlan } from "./bookingIngestion.js"

export function mongoBookingStore() {
  return {
    async findByProviderRef(providerKey, providerBookingId) {
      return Booking.findOne({ providerKey, providerBookingId })
    },
    async create(doc) {
      try {
        return await Booking.create(doc)
      } catch (error) {
        if (error?.code !== 11000) throw error
        const existing = await Booking.findOne({
          providerKey: doc.providerKey,
          providerBookingId: doc.providerBookingId,
        })
        if (!existing) throw error
        return applyPatch(existing, doc)
      }
    },
    async update(existing, patch) {
      return applyPatch(existing, patch)
    },
  }
}

async function applyPatch(existing, patch) {
  const plannedCost = existing.plannedCost
  const userId = existing.userId
  const tripId = existing.tripId
  Object.assign(existing, patch)
  existing.userId = userId
  existing.tripId = tripId
  if (plannedCost != null) existing.plannedCost = plannedCost
  return existing.save()
}

export async function queueBookingEffects({ booking, phase, created }) {
  const plan = bookingSideEffectPlan(booking, phase)
  const result = { notification: "skipped", calendar: "skipped" }
  try {
    const { jobs } = await import("../../queues/index.js")
    const { NOTIFICATION_TYPES } = await import("../../constants/notificationTypes.js")
    const queued = await jobs.notification(
      {
        userId: String(booking.userId),
        tripId: String(booking.tripId),
        type: phase === "confirmed" ? NOTIFICATION_TYPES.BOOKING_CONFIRMED : NOTIFICATION_TYPES.BOOKING_UPDATED,
        title: plan.notification.title,
        message: plan.notification.message,
        priority: "MEDIUM",
        actionUrl: `/bookings/${booking.id || booking._id}`,
        metadata: { dedupKey: plan.notification.dedupKey },
      },
      { jobId: plan.notification.jobId },
    )
    result.notification = queued ? "queued" : "skipped"
    if (plan.calendar.queue) {
      const calendar = await jobs.notification(
        {
          task: "booking-calendar-sync",
          userId: String(booking.userId),
          tripId: String(booking.tripId),
          bookingId: String(booking.id || booking._id),
        },
        { jobId: plan.calendar.jobId },
      )
      result.calendar = calendar ? "queued" : "skipped"
    }
  } catch {
    result.notification = result.notification === "queued" ? result.notification : "failed"
  }

  if (created) {
    publishAsync(
      DOMAIN_EVENTS.BOOKING_CREATED,
      {
        userId: String(booking.userId),
        tripId: String(booking.tripId),
        id: String(booking.id || booking._id),
        bookingType: booking.bookingType,
        status: booking.status,
      },
      { source: "bookingIngestion", userId: String(booking.userId) },
    )
  }
  return result
}
