import mongoose from "mongoose"
import Itinerary from "../../models/Itinerary.js"
import Booking from "../../models/Booking.js"
import TripExpense from "../../models/TripExpense.js"
import TravelDocument from "../../models/TravelDocument.js"
import { canEditItinerary } from "../../utils/itineraryAccess.js"
import { sanitizeBookingUrl } from "../../utils/bookingUrlValidator.js"
import { isValidCurrency } from "../../constants/currencies.js"
import { publishAsync, DOMAIN_EVENTS } from "../../events/index.js"
import { assertTravelPlanDidNotReserve } from "./bookingProviders.js"

const KINDS = new Set(["hotel", "activity", "restaurant", "flight"])

function fail(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function cleanToken(value, label, max = 120) {
  const text = String(value || "").trim()
  if (!text || text.length > max || /[$\u0000]/.test(text)) throw fail(`${label} is invalid`, 400)
  return text
}

export function moneyOrNull(value) {
  if (value == null || value === "") return null
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0) return null
  return amount
}

export function reconcileBookingPrice(plannedCost, actualBookingCost) {
  const planned = moneyOrNull(plannedCost)
  const actual = moneyOrNull(actualBookingCost)
  if (planned == null || actual == null) {
    return { plannedCost: planned, actualBookingCost: actual, difference: null }
  }
  return {
    plannedCost: planned,
    actualBookingCost: actual,
    difference: Math.round((actual - planned) * 100) / 100,
  }
}

export function planItemKey(kind, ids) {
  if (kind === "hotel") return `hotel:${ids.dayId}`
  if (kind === "flight") return `transfer:${ids.transferId}`
  return `activity:${ids.activityId}`
}

export function isDuplicateKeyError(error) {
  return error?.code === 11000
}

function dayDate(startDate, dayNumber) {
  if (!startDate) return null
  const date = new Date(startDate)
  if (Number.isNaN(date.getTime())) return null
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() + (Number(dayNumber) - 1))
  return date
}

function airportCode(value) {
  const code = String(value || "").trim().toUpperCase()
  return /^[A-Z]{3}$/.test(code) ? code : ""
}

function plannedPrice(record, activity) {
  if (record?.plannedCost != null) return { amount: moneyOrNull(record.plannedCost), currency: record.currency || "" }
  if (activity?.discovery?.currency && activity.cost != null && Number(activity.cost) > 0) {
    return { amount: moneyOrNull(activity.cost), currency: activity.discovery.currency }
  }
  return { amount: null, currency: "" }
}

export function locatePlannedItem(itinerary, body = {}) {
  const kind = String(body.kind || body.type || "").trim()
  if (!KINDS.has(kind)) throw fail("kind must be hotel, activity, restaurant, or flight", 400)
  const dayNumber = Number(body.dayNumber)
  if (!Number.isInteger(dayNumber) || dayNumber < 1) throw fail("dayNumber is required", 400)
  const day = (itinerary?.days || []).find((row) => Number(row.dayNumber) === dayNumber)
  if (!day) throw fail("Day not found on this trip", 404)

  if (kind === "hotel") {
    if (!day.hotel?.name || !day.hotel?.discovery?.sourceId) {
      throw fail("This day has no planned hotel from discovery", 404)
    }
    const price = plannedPrice(day.hotel)
    return {
      kind,
      day,
      name: day.hotel.name,
      location: day.hotel.location || "",
      discovery: day.hotel.discovery,
      plannedCost: price.amount,
      currency: price.currency,
      when: dayDate(itinerary.startDate, dayNumber),
      itemKey: planItemKey("hotel", { dayId: day._id }),
    }
  }

  if (kind === "flight") {
    const transferId = body.transferId ? cleanToken(body.transferId, "transferId", 40) : ""
    const transfer = (day.transfers || []).find((row) => {
      if (row.mode !== "flight") return false
      if (transferId) return String(row._id) === transferId
      return Boolean(row.discovery?.sourceId)
    })
    if (!transfer) throw fail("Planned flight not found on this day", 404)
    const price = plannedPrice(transfer)
    return {
      kind,
      day,
      transfer,
      name: `${transfer.from} → ${transfer.to}`,
      location: transfer.to || "",
      discovery: transfer.discovery || {},
      plannedCost: price.amount,
      currency: price.currency,
      when: dayDate(itinerary.startDate, dayNumber),
      origin: transfer.from,
      destination: transfer.to,
      itemKey: planItemKey("flight", { transferId: transfer._id }),
    }
  }

  const activityId = body.activityId ? cleanToken(body.activityId, "activityId", 40) : ""
  const activity = (day.activities || []).find((row) => {
    if (!row?.discovery?.sourceId) return false
    if (activityId) return String(row._id) === activityId
    return kind === "restaurant" ? row.category === "dining" : row.category !== "dining"
  })
  if (!activity) throw fail("Planned activity not found on this day", 404)
  const resolvedKind = activity.category === "dining" ? "restaurant" : kind === "restaurant" ? "restaurant" : "activity"
  const price = plannedPrice(null, activity)
  return {
    kind: resolvedKind,
    day,
    activity,
    name: activity.name,
    location: activity.location || "",
    discovery: activity.discovery,
    plannedCost: price.amount,
    currency: price.currency,
    when: dayDate(itinerary.startDate, dayNumber),
    itemKey: planItemKey(resolvedKind, { activityId: activity._id }),
  }
}

export function buildInternalBookingPayload(userId, itinerary, target) {
  const providerId = target.discovery?.url ? "external_continuation" : "internal_record"
  const issued = assertTravelPlanDidNotReserve(providerId)
  if (issued.issued) throw fail("TravelPlan cannot mark a reservation confirmed", 409)

  const providerUrl = sanitizeBookingUrl(target.discovery?.url) || ""
  const currency = target.plannedCost == null ? "USD" : String(target.currency || "").toUpperCase()
  if (target.plannedCost != null && !isValidCurrency(currency)) throw fail("currency is invalid", 400)

  const provider = String(target.discovery?.provider || target.discovery?.source || "").trim().slice(0, 200)
  if (!provider) throw fail("provider is invalid", 400)

  const payload = {
    userId,
    tripId: itinerary._id,
    bookingType: target.kind === "restaurant" ? "restaurant" : target.kind,
    provider,
    bookingReference: `plan:${String(target.discovery.sourceId).slice(0, 100)}`,
    confirmationNumber: "",
    status: "pending",
    paymentStatus: "pending",
    currency,
    locationName: String(target.name || "").slice(0, 200),
    notes: "Internal booking record created from a planned item. TravelPlan has not reserved this with a provider.",
    recordKind: providerUrl ? "provider_continuation" : "internal_record",
    providerUrl,
    website: providerUrl,
    planLink: {
      kind: target.kind,
      dayNumber: Number(target.day.dayNumber),
      dayId: target.day._id,
      activityId: target.activity?._id,
      transferId: target.transfer?._id,
      source: String(target.discovery.source || "").slice(0, 40),
      sourceId: String(target.discovery.sourceId || "").slice(0, 120),
      itemKey: target.itemKey,
    },
  }

  if (target.plannedCost != null) payload.plannedCost = target.plannedCost
  if (target.kind === "hotel") payload.checkIn = target.when || undefined
  else if (target.kind === "flight") {
    payload.departureDate = target.when || undefined
    payload.originCode = airportCode(target.origin)
    payload.destinationCode = airportCode(target.destination)
    payload.hotelAddress = ""
  } else payload.eventDate = target.when || undefined
  if (target.location) payload.hotelAddress = String(target.location).slice(0, 500)

  return payload
}

export function applyRecordedOutcome(booking, body = {}) {
  const next = {
    plannedCost: booking.plannedCost == null ? null : booking.plannedCost,
    actualBookingCost: booking.actualBookingCost == null ? null : booking.actualBookingCost,
    status: booking.status,
    confirmationNumber: booking.confirmationNumber || "",
    price: booking.price,
    expenseId: booking.expenseId || null,
  }
  if (body.actualBookingCost != null && body.actualBookingCost !== "") {
    const amount = Number(body.actualBookingCost)
    if (!Number.isFinite(amount) || amount < 0) throw fail("actualBookingCost is invalid", 400)
    next.actualBookingCost = amount
    next.price = amount
  }
  if (body.confirmationNumber != null) {
    const ref = String(body.confirmationNumber).trim()
    if (/[$\u0000]/.test(ref) || ref.length > 120) throw fail("confirmationNumber is invalid", 400)
    next.confirmationNumber = ref
  }
  if (body.markConfirmed === true) next.status = "confirmed"
  if (body.cancel === true) next.status = "cancelled"
  if (body.markConfirmed === true && body.cancel === true) throw fail("Choose confirm or cancel", 400)
  return next
}

async function sideEffects(booking, phase) {
  const result = { notification: "skipped", calendar: "skipped" }
  const bookingId = String(booking._id)
  const tripId = String(booking.tripId)
  const userId = String(booking.userId)
  try {
    const { jobs } = await import("../../queues/index.js")
    const { NOTIFICATION_TYPES } = await import("../../constants/notificationTypes.js")
    const copy = {
      created: {
        type: NOTIFICATION_TYPES.BOOKING_UPDATED,
        title: "Booking record created",
        message: "A booking record was saved. TravelPlan has not reserved this with a provider.",
      },
      confirmed: {
        type: NOTIFICATION_TYPES.BOOKING_CONFIRMED,
        title: "Booking confirmation recorded",
        message: "You recorded a confirmation. TravelPlan did not issue this reservation.",
      },
      cancelled: {
        type: NOTIFICATION_TYPES.BOOKING_CANCELLED,
        title: "Booking record cancelled",
        message: "The booking record was cancelled. No expense was created.",
      },
    }[phase] || {
      type: NOTIFICATION_TYPES.BOOKING_UPDATED,
      title: "Booking record updated",
      message: "The booking record was updated.",
    }
    const queued = await jobs.notification(
      {
        userId,
        tripId,
        type: copy.type,
        title: copy.title,
        message: copy.message,
        priority: "MEDIUM",
        actionUrl: `/bookings/${bookingId}`,
        metadata: { dedupKey: `booking-${phase}-${bookingId}` },
      },
      { jobId: `booking-notice-${phase}-${bookingId}` },
    )
    result.notification = queued ? "queued" : "skipped"
  } catch {
    result.notification = "failed"
  }

  if (phase === "confirmed") {
    try {
      const { jobs } = await import("../../queues/index.js")
      const queued = await jobs.notification(
        { task: "booking-calendar-sync", userId, tripId, bookingId },
        { jobId: `booking-calendar-${bookingId}` },
      )
      result.calendar = queued ? "queued" : "skipped"
    } catch {
      result.calendar = "failed"
    }
  }
  return result
}

function present(booking, extra = {}) {
  const reconciliation = reconcileBookingPrice(booking.plannedCost, booking.actualBookingCost)
  return {
    id: String(booking._id),
    tripId: String(booking.tripId),
    bookingType: booking.bookingType,
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    recordKind: booking.recordKind,
    provider: booking.provider,
    providerUrl: booking.providerUrl || "",
    issuedByTravelPlan: false,
    ...reconciliation,
    currency: booking.currency,
    planLink: booking.planLink || null,
    expenseId: booking.expenseId ? String(booking.expenseId) : null,
    ...extra,
  }
}

export async function createBookingFromPlan(userId, tripId, body = {}) {
  if (!mongoose.Types.ObjectId.isValid(tripId)) throw fail("Invalid trip id", 400)
  if (body.userId && String(body.userId) !== String(userId)) throw fail("userId does not match the signed-in user", 400)

  const { recordBookingMetric } = await import("../monitoring/metricsStore.js")
  recordBookingMetric("attempt")

  const beforeExpenses = await TripExpense.countDocuments({ itineraryId: tripId, userId })
  const itinerary = await Itinerary.findById(tripId).populate({ path: "days", populate: { path: "activities" } })
  if (!itinerary) {
    recordBookingMetric("failed")
    throw fail("Trip not found", 404)
  }
  if (!canEditItinerary(itinerary, userId)) {
    recordBookingMetric("failed")
    throw fail("Not authorized for this trip", 403)
  }

  const target = locatePlannedItem(itinerary, body)
  const payload = buildInternalBookingPayload(userId, itinerary, target)
  if (body.clientRequestId) {
    const key = cleanToken(body.clientRequestId, "clientRequestId", 80)
    payload.clientRequestId = key
    const existing = await Booking.findOne({ userId, clientRequestId: key })
    if (existing) {
      recordBookingMetric("duplicate")
      return { duplicate: true, booking: present(existing), expenseCountUnchanged: true }
    }
  }

  let booking
  try {
    booking = await Booking.create(payload)
  } catch (err) {
    if (!isDuplicateKeyError(err)) {
      recordBookingMetric("failed")
      throw err
    }
    const existing = await Booking.findOne({ userId, tripId, "planLink.itemKey": payload.planLink.itemKey })
    if (!existing) {
      recordBookingMetric("failed")
      throw err
    }
    recordBookingMetric("duplicate")
    return { duplicate: true, booking: present(existing), expenseCountUnchanged: true }
  }

  const afterExpenses = await TripExpense.countDocuments({ itineraryId: tripId, userId })
  const followUp = await sideEffects(booking, "created")
  recordBookingMetric("created")
  if (booking.recordKind === "provider_continuation") recordBookingMetric("providerContinuation")

  publishAsync(
    DOMAIN_EVENTS.BOOKING_CREATED,
    {
      userId: String(userId),
      tripId: String(tripId),
      id: String(booking._id),
      bookingType: booking.bookingType,
      status: booking.status,
      summary: "Booking record created",
      skipEventNotification: true,
    },
    { source: "planBooking.create", userId: String(userId), dedupeKey: `booking:plan:${booking._id}` },
  )

  try {
    const { logBooking } = await import("../../logger/index.js")
    logBooking.info("Booking record created from plan", {
      bookingId: String(booking._id),
      recordKind: booking.recordKind,
      status: booking.status,
    })
  } catch {
    /* logging optional */
  }

  return {
    duplicate: false,
    booking: present(booking, { followUp }),
    expenseCountUnchanged: beforeExpenses === afterExpenses,
  }
}

export async function recordBookingOutcome(userId, bookingId, body = {}) {
  if (!mongoose.Types.ObjectId.isValid(bookingId)) throw fail("Invalid booking id", 400)
  const booking = await Booking.findOne({ _id: bookingId, userId })
  if (!booking) throw fail("Booking not found", 404)
  const patch = applyRecordedOutcome(booking, body)
  booking.actualBookingCost = patch.actualBookingCost == null ? undefined : patch.actualBookingCost
  if (patch.actualBookingCost != null) booking.price = patch.actualBookingCost
  booking.confirmationNumber = patch.confirmationNumber
  booking.status = patch.status
  await booking.save()

  const phase = patch.status === "confirmed" ? "confirmed" : patch.status === "cancelled" ? "cancelled" : "updated"
  const followUp = phase === "updated" ? { notification: "skipped", calendar: "skipped" } : await sideEffects(booking, phase)
  if (phase === "cancelled") {
    publishAsync(DOMAIN_EVENTS.BOOKING_CANCELLED, {
      userId: String(userId),
      tripId: String(booking.tripId),
      id: String(booking._id),
      status: "cancelled",
      skipEventNotification: true,
    })
  }
  return { booking: present(booking, { followUp }), expenseId: booking.expenseId ? String(booking.expenseId) : null }
}

export async function linkBookingDocument(userId, bookingId, documentId) {
  if (!mongoose.Types.ObjectId.isValid(bookingId) || !mongoose.Types.ObjectId.isValid(documentId)) {
    throw fail("Invalid id", 400)
  }
  const booking = await Booking.findOne({ _id: bookingId, userId }).select("_id tripId")
  if (!booking) throw fail("Booking not found", 404)
  const doc = await TravelDocument.findOne({ _id: documentId, userId })
  if (!doc) throw fail("Document not found", 404)
  if (doc.tripId && String(doc.tripId) !== String(booking.tripId)) {
    throw fail("Document belongs to another trip", 400)
  }
  doc.bookingId = booking._id
  if (!doc.tripId) doc.tripId = booking.tripId
  await doc.save()
  return { bookingId: String(booking._id), documentId: String(doc._id) }
}
