import { createHmac, timingSafeEqual } from "crypto"
import { normalizeBookingStatus, normalizePaymentStatus } from "../../constants/bookingStatuses.js"
import { normalizeBookingType } from "../../constants/bookingTypes.js"
import { sanitizeAttachments } from "../../utils/bookingHelpers.js"
import { getBookingProvider } from "./providerRegistry.js"

function fail(message, statusCode, code) {
  const error = new Error(message)
  error.statusCode = statusCode
  error.code = code
  return error
}

function logIngestion(event, fields) {
  import("../../logger/index.js")
    .then(({ logBooking }) => logBooking.info(event, fields))
    .catch(() => {})
}

export function verifyWebhookSignature(rawBody, signature, secret) {
  if (!secret || !signature || rawBody == null) return false
  const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody))
  const expected = createHmac("sha256", secret).update(payload).digest("hex")
  const left = Buffer.from(expected)
  const right = Buffer.from(String(signature).trim())
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export function resolveIngestedStatus(adapter, normalized) {
  if (!adapter?.issuesReservations) {
    return { ok: false, code: "provider_does_not_confirm" }
  }
  const providerConfirmed = normalized?.providerConfirmed === true
  const paymentStatus = normalizePaymentStatus(normalized?.paymentStatus, "pending")
  if (normalized?.status === "cancelled") {
    return { ok: true, status: "cancelled", paymentStatus, providerConfirmed }
  }
  if (!providerConfirmed) {
    return { ok: true, status: "pending", paymentStatus, providerConfirmed: false }
  }
  const status = normalizeBookingStatus(normalized.status, "confirmed")
  return {
    ok: true,
    status: status === "confirmed" || status === "completed" || status === "upcoming" ? status : "confirmed",
    paymentStatus,
    providerConfirmed: true,
  }
}

export function buildIngestionPatch(existing, normalized, resolved) {
  const plannedCost = existing?.plannedCost == null ? money(normalized.plannedCost) : existing.plannedCost
  const actual = money(normalized.actualBookingCost ?? normalized.price)
  const patch = {
    providerKey: normalized.providerKey,
    providerBookingId: normalized.providerBookingId,
    provider: text(normalized.provider, 200),
    bookingType: normalizeBookingType(normalized.bookingType),
    bookingReference: text(normalized.bookingReference || normalized.providerBookingId, 120),
    confirmationNumber: text(normalized.confirmationNumber, 120),
    status: resolved.status,
    paymentStatus: resolved.paymentStatus,
    recordKind: "provider_record",
    price: actual == null ? Number(existing?.price) || 0 : actual,
    currency: text(normalized.currency || existing?.currency || "USD", 8).toUpperCase(),
    departureDate: dateOrUndefined(normalized.departure),
    arrivalDate: dateOrUndefined(normalized.arrival),
    checkIn: dateOrUndefined(normalized.checkIn),
    checkOut: dateOrUndefined(normalized.checkOut),
    originCode: text(normalized.origin, 8).toUpperCase(),
    destinationCode: text(normalized.destination, 8).toUpperCase(),
    flightNumber: text(normalized.flightNumber || (normalized.bookingType === "flight" ? normalized.transportNumber : ""), 12).toUpperCase(),
    transportNumber: text(normalized.transportNumber, 40),
    seatNumber: text(normalized.seat, 40),
    gate: text(normalized.gate, 20),
    terminal: text(normalized.terminal, 20),
    coach: text(normalized.coach, 20),
    travelerNames: Array.isArray(normalized.travelers)
      ? normalized.travelers.map((name) => text(name, 80)).filter(Boolean).slice(0, 20)
      : existing?.travelerNames || [],
    phone: text(normalized.contact?.phone, 40),
    email: text(normalized.contact?.email, 200),
    locationName: text(normalized.locationName || normalized.provider, 200),
  }
  if (plannedCost != null) patch.plannedCost = plannedCost
  if (actual != null) patch.actualBookingCost = actual
  const attachments = attachmentPlan(normalized.documents)
  if (attachments.length) patch.attachments = attachments
  return patch
}

function attachmentPlan(documents) {
  if (!Array.isArray(documents) || !documents.length) return []
  return sanitizeAttachments(
    documents
      .filter((row) => row?.dataUrl)
      .map((row) => ({
        name: row.name,
        mimeType: row.mimeType,
        category: row.category || "other",
        dataUrl: row.dataUrl,
      })),
  )
}

function money(value) {
  if (value == null || value === "") return null
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0) return null
  return amount
}

function text(value, max) {
  return String(value || "").replace(/[$\u0000]/g, "").trim().slice(0, max)
}

function dateOrUndefined(value) {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

export function documentIngestionPlan(documents) {
  const rows = Array.isArray(documents) ? documents : []
  const attached = rows.filter((row) => row?.dataUrl)
  if (!rows.length) return { stored: false, reason: "provider_did_not_return_a_document", count: 0 }
  if (!attached.length) {
    return { stored: false, reason: "provider_did_not_return_a_document", count: 0 }
  }
  return { stored: true, reason: "attached_to_booking", count: attached.length }
}

/**
 * Upsert one provider confirmation.
 * userId is the signed-in user for a synchronous booking.
 * Webhooks pass userId null and may only update a booking TravelPlan already owns.
 */
export async function ingestNormalizedBooking({ userId, tripId, adapter, normalized, store, effects }) {
  const providerKey = text(normalized?.providerKey || adapter?.id, 40)
  const providerBookingId = text(normalized?.providerBookingId, 120)
  if (!providerKey || !providerBookingId) throw fail("provider booking id is required", 400, "malformed_provider_payload")

  const resolved = resolveIngestedStatus(adapter, normalized)
  if (!resolved.ok) {
    logIngestion("booking.ingestion.failed", {
      provider: providerKey,
      providerBookingId,
      status: resolved.code,
    })
    return {
      ingested: false,
      code: resolved.code,
      message: "This provider does not send booking confirmations to TravelPlan.",
    }
  }

  const existing = await store.findByProviderRef(providerKey, providerBookingId)
  if (existing && userId && String(existing.userId) !== String(userId)) {
    throw fail("Not authorized for this booking", 403, "booking_forbidden")
  }
  if (!existing && !userId) {
    return {
      ingested: false,
      code: "ingestion_pending",
      message: "Provider confirmation was received, but TravelPlan has no matching booking to attach it to yet.",
    }
  }
  if (!existing && !tripId) throw fail("tripId is required", 400, "malformed_provider_payload")

  const patch = buildIngestionPatch(existing, { ...normalized, providerKey, providerBookingId }, resolved)
  let saved
  let created = false
  if (existing) {
    saved = await store.update(existing, patch)
  } else {
    try {
      saved = await store.create({ userId, tripId, ...patch })
      created = true
    } catch (error) {
      if (error?.code !== 11000) throw error
      const raced = await store.findByProviderRef(providerKey, providerBookingId)
      if (!raced) throw error
      if (userId && String(raced.userId) !== String(userId)) {
        throw fail("Not authorized for this booking", 403, "booking_forbidden")
      }
      saved = await store.update(raced, patch)
    }
  }

  const phase = saved.status === "cancelled" ? "cancelled" : saved.status === "pending" ? "pending" : "confirmed"
  const effectResult = effects
    ? await effects({ booking: saved, phase, created })
    : { notification: "skipped", calendar: phase === "confirmed" ? "queue" : "skipped" }

  logIngestion("booking.ingestion.success", {
    provider: providerKey,
    bookingType: saved.bookingType,
    providerBookingId,
    status: saved.status,
    created,
  })

  return {
    ingested: true,
    created,
    updated: !created,
    booking: saved,
    documents: documentIngestionPlan(normalized.documents),
    effects: effectResult,
  }
}

export function bookingSideEffectPlan(booking, phase) {
  const bookingId = String(booking.id || booking._id)
  const providerRef = `${booking.providerKey || "provider"}:${booking.providerBookingId || bookingId}`
  const plan = {
    notification: {
      dedupKey: `booking-${phase}-${providerRef}`,
      jobId: `booking-notice-${phase}-${providerRef}`,
      title: phase === "confirmed" ? `${booking.provider || "Booking"} booking is confirmed` : "Booking updated",
      message:
        phase === "confirmed"
          ? `Your ${booking.provider || "travel"} booking is confirmed.`
          : phase === "cancelled"
            ? "The booking was cancelled."
            : "The booking is still pending provider confirmation.",
    },
    calendar: phase === "confirmed" ? { queue: true, jobId: `booking-calendar-${bookingId}` } : { queue: false },
  }
  return plan
}

export async function handleProviderWebhook({ providerKey, rawBody, signature, body, store, effects }) {
  const adapter = getBookingProvider(providerKey)
  if (!adapter) {
    return { httpStatus: 404, body: { success: false, code: "unknown_provider" } }
  }
  if (!adapter.supportsWebhook) {
    return {
      httpStatus: 501,
      body: { success: false, code: "webhook_not_supported", message: `${adapter.id} does not provide booking webhooks.` },
    }
  }
  const headerSecret = adapter.webhookSecret
  if (!verifyWebhookSignature(rawBody, signature, headerSecret)) {
    return { httpStatus: 401, body: { success: false, code: "invalid_signature" } }
  }
  let normalized
  try {
    normalized = await adapter.normalizeBooking(body)
  } catch (error) {
    return { httpStatus: 400, body: { success: false, code: error.code || "malformed_provider_payload" } }
  }
  if (!normalized?.providerBookingId) {
    return { httpStatus: 400, body: { success: false, code: "malformed_provider_payload" } }
  }
  try {
    const result = await ingestNormalizedBooking({
      userId: null,
      tripId: null,
      adapter,
      normalized,
      store,
      effects,
    })
    if (!result.ingested) {
      return { httpStatus: 202, body: { success: true, ...result } }
    }
    return { httpStatus: 200, body: { success: true, id: String(result.booking.id || result.booking._id), created: result.created } }
  } catch (error) {
    return { httpStatus: error.statusCode || 500, body: { success: false, code: error.code || "ingestion_failed" } }
  }
}

export async function reconcileProviderBooking({ providerKey, providerBookingId, store, effects }) {
  const adapter = getBookingProvider(providerKey)
  if (!adapter?.supportsRetrieval || typeof adapter.getBooking !== "function") {
    return { reconciled: false, code: "retrieval_not_supported" }
  }
  const raw = await adapter.getBooking(providerBookingId)
  const normalized = await adapter.normalizeBooking(raw)
  return ingestNormalizedBooking({
    userId: null,
    tripId: null,
    adapter,
    normalized,
    store,
    effects,
  })
}
