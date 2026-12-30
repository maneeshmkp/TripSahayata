import { on } from "../EventBus.js"
import { DOMAIN_EVENTS } from "../catalog.js"
import { emitToTrip, emitToUser } from "../../socket/index.js"

/** Itinerary changes are shared with collaborators. Bookings, expenses, and documents stay per-user. */
export const TRIP_SHARED_EVENTS = new Set([DOMAIN_EVENTS.TRIP_UPDATED, DOMAIN_EVENTS.TRIP_DELETED])

/** Collaborators get only the event name and trip id, never the actor's summary or record ids. */
export function tripRoomMessage(eventName, ctx, tripId) {
  return {
    eventName,
    eventId: ctx.eventId,
    publishedAt: ctx.publishedAt,
    payload: { tripId: String(tripId), shared: true },
  }
}

/**
 * Socket.IO subscriber — real-time domain event fan-out to the acting user.
 */
async function socketOnEvent(payload, ctx) {
  const userId = payload.userId || ctx.userId
  if (!userId) return
  if (payload.skipSocket) return

  // NotificationCreated already emits via notificationService — skip duplicate
  if (ctx.eventName === DOMAIN_EVENTS.NOTIFICATION_CREATED) return

  try {
    emitToUser(String(userId), "domain:event", {
      eventName: ctx.eventName,
      eventId: ctx.eventId,
      correlationId: ctx.correlationId,
      publishedAt: ctx.publishedAt,
      payload: {
        id: payload.id || payload._id,
        tripId: payload.tripId || payload.itineraryId,
        status: payload.status,
        type: payload.type,
        summary: payload.summary,
      },
    })
    const tripId = payload.tripId || payload.itineraryId
    if (tripId && TRIP_SHARED_EVENTS.has(ctx.eventName)) {
      emitToTrip(String(tripId), "domain:event", tripRoomMessage(ctx.eventName, ctx, tripId), {
        exceptUserId: String(userId),
      })
    }
  } catch {
    /* socket may be uninitialized in workers/tests */
  }
}

export function registerSocketHandlers() {
  for (const ev of Object.values(DOMAIN_EVENTS)) {
    on(ev, socketOnEvent, { name: "SocketIONotifications" })
  }
}
