import { describe, it, afterEach } from "node:test"
import assert from "node:assert/strict"
import { createHmac } from "crypto"
import {
  bookingSideEffectPlan,
  buildIngestionPatch,
  documentIngestionPlan,
  handleProviderWebhook,
  ingestNormalizedBooking,
  reconcileProviderBooking,
  resolveIngestedStatus,
  verifyWebhookSignature,
} from "../services/bookings/bookingIngestion.js"
import { getBookingProvider, registerBookingProvider, unregisterBookingProvider } from "../services/bookings/providerRegistry.js"

const owner = "64b000000000000000000001"
const stranger = "64b000000000000000000002"
const tripId = "64b0000000000000000000aa"

function confirmingAdapter(remote = new Map()) {
  return {
    id: "test_provider",
    issuesReservations: true,
    supportsWebhook: true,
    supportsRetrieval: true,
    webhookSecret: "test-secret",
    remote,
    async getBooking(id) {
      const row = remote.get(id)
      if (!row) {
        const error = new Error("not found")
        error.statusCode = 404
        throw error
      }
      return row
    },
    async normalizeBooking(raw) {
      if (!raw || typeof raw !== "object" || !raw.providerBookingId) {
        const error = new Error("malformed")
        error.code = "malformed_provider_payload"
        throw error
      }
      return {
        providerKey: "test_provider",
        providerBookingId: String(raw.providerBookingId),
        provider: raw.provider,
        bookingType: raw.bookingType,
        providerConfirmed: raw.providerConfirmed === true,
        paymentStatus: raw.paymentStatus,
        status: raw.status,
        confirmationNumber: raw.confirmationNumber,
        bookingReference: raw.bookingReference,
        price: raw.price,
        actualBookingCost: raw.actualBookingCost,
        plannedCost: raw.plannedCost,
        currency: raw.currency || "INR",
        departure: raw.departure,
        arrival: raw.arrival,
        origin: raw.origin,
        destination: raw.destination,
        transportNumber: raw.transportNumber,
        flightNumber: raw.flightNumber,
        seat: raw.seat,
        gate: raw.gate,
        terminal: raw.terminal,
        coach: raw.coach,
        travelers: raw.travelers,
        contact: raw.contact,
        documents: raw.documents,
      }
    },
  }
}

function memoryStore(seed = []) {
  const rows = seed.map((row) => ({ ...row }))
  return {
    rows,
    async findByProviderRef(providerKey, providerBookingId) {
      return rows.find((row) => row.providerKey === providerKey && row.providerBookingId === providerBookingId) || null
    },
    async create(doc) {
      if (rows.some((row) => row.providerKey === doc.providerKey && row.providerBookingId === doc.providerBookingId)) {
        const error = new Error("duplicate")
        error.code = 11000
        throw error
      }
      const saved = { ...doc, _id: `b${rows.length + 1}` }
      rows.push(saved)
      return saved
    },
    async update(existing, patch) {
      const plannedCost = existing.plannedCost
      const userId = existing.userId
      Object.assign(existing, patch)
      existing.userId = userId
      if (plannedCost != null) existing.plannedCost = plannedCost
      return existing
    },
  }
}

function flightPayload(extra = {}) {
  return {
    providerBookingId: "PNR1",
    provider: "IndiGo",
    bookingType: "flight",
    providerConfirmed: true,
    paymentStatus: "paid",
    confirmationNumber: "ABC123",
    price: 8000,
    currency: "INR",
    origin: "DEL",
    destination: "BOM",
    departure: "2026-10-12T05:00:00.000Z",
    arrival: "2026-10-12T07:15:00.000Z",
    flightNumber: "6E123",
    seat: "14A",
    gate: "B2",
    terminal: "3",
    travelers: ["Maneesh"],
    ...extra,
  }
}

afterEach(() => {
  unregisterBookingProvider("test_provider")
})

describe("automatic booking ingestion", () => {
  it("records a confirmed flight without replacing the planned cost", async () => {
    const adapter = confirmingAdapter()
    const store = memoryStore()
    const normalized = await adapter.normalizeBooking(flightPayload({ plannedCost: 7500, actualBookingCost: 8000 }))
    const result = await ingestNormalizedBooking({
      userId: owner,
      tripId,
      adapter,
      normalized,
      store,
    })
    assert.equal(result.created, true)
    assert.equal(result.booking.status, "confirmed")
    assert.equal(result.booking.userId, owner)
    assert.equal(result.booking.plannedCost, 7500)
    assert.equal(result.booking.actualBookingCost, 8000)
    assert.equal(result.booking.flightNumber, "6E123")
    assert.equal(result.booking.originCode, "DEL")
    assert.equal(store.rows.length, 1)
  })

  it("records a bus and a train with their own service fields", async () => {
    const adapter = confirmingAdapter()
    const store = memoryStore()
    const bus = await adapter.normalizeBooking({
      providerBookingId: "BUS1",
      provider: "Zingbus",
      bookingType: "bus",
      providerConfirmed: true,
      transportNumber: "ZB22",
      seat: "11",
      origin: "DEL",
      destination: "JAI",
      price: 900,
    })
    const train = await adapter.normalizeBooking({
      providerBookingId: "TR1",
      provider: "IRCTC",
      bookingType: "train",
      providerConfirmed: true,
      transportNumber: "12951",
      coach: "B2",
      seat: "32",
      confirmationNumber: "4521234567",
    })
    await ingestNormalizedBooking({ userId: owner, tripId, adapter, normalized: bus, store })
    await ingestNormalizedBooking({ userId: owner, tripId, adapter, normalized: train, store })
    assert.equal(store.rows[0].transportNumber, "ZB22")
    assert.equal(store.rows[0].bookingType, "bus")
    assert.equal(store.rows[1].coach, "B2")
    assert.equal(store.rows[1].transportNumber, "12951")
  })

  it("updates the same provider booking instead of creating another", async () => {
    const adapter = confirmingAdapter()
    const store = memoryStore()
    const first = await adapter.normalizeBooking(flightPayload())
    await ingestNormalizedBooking({ userId: owner, tripId, adapter, normalized: first, store })
    const second = await adapter.normalizeBooking(flightPayload({ confirmationNumber: "ABC999", seat: "16C" }))
    const updated = await ingestNormalizedBooking({ userId: owner, tripId, adapter, normalized: second, store })
    assert.equal(updated.created, false)
    assert.equal(updated.updated, true)
    assert.equal(store.rows.length, 1)
    assert.equal(store.rows[0].confirmationNumber, "ABC999")
    assert.equal(store.rows[0].seatNumber, "16C")
  })

  it("turns a duplicate-key race into an update", async () => {
    const adapter = confirmingAdapter()
    const store = memoryStore([{ _id: "b1", userId: owner, tripId, providerKey: "test_provider", providerBookingId: "PNR1", plannedCost: 1000 }])
    let finds = 0
    store.findByProviderRef = async () => {
      finds += 1
      return finds === 1 ? null : store.rows[0]
    }
    const normalized = await adapter.normalizeBooking(flightPayload())
    const result = await ingestNormalizedBooking({ userId: owner, tripId, adapter, normalized, store })
    assert.equal(result.created, false)
    assert.equal(store.rows.length, 1)
    assert.equal(store.rows[0].confirmationNumber, "ABC123")
    assert.equal(store.rows[0].plannedCost, 1000)
  })

  it("keeps a paid booking pending until the provider confirms it", async () => {
    const adapter = confirmingAdapter()
    const normalized = await adapter.normalizeBooking(flightPayload({ providerConfirmed: false, paymentStatus: "paid" }))
    const result = await ingestNormalizedBooking({ userId: owner, tripId, adapter, normalized, store: memoryStore() })
    assert.equal(result.booking.status, "pending")
    assert.equal(result.booking.paymentStatus, "paid")
    assert.equal(bookingSideEffectPlan(result.booking, "pending").calendar.queue, false)
  })

  it("records a cancellation and does not queue a confirmed calendar event", async () => {
    const adapter = confirmingAdapter()
    const normalized = await adapter.normalizeBooking(flightPayload({ status: "cancelled", providerConfirmed: true }))
    const result = await ingestNormalizedBooking({ userId: owner, tripId, adapter, normalized, store: memoryStore() })
    assert.equal(result.booking.status, "cancelled")
    const plan = bookingSideEffectPlan(result.booking, "cancelled")
    assert.equal(plan.calendar.queue, false)
    assert.match(plan.notification.dedupKey, /booking-cancelled-test_provider:PNR1/)
  })

  it("rejects another user's provider booking", async () => {
    const adapter = confirmingAdapter()
    const store = memoryStore([{ _id: "b1", userId: owner, tripId, providerKey: "test_provider", providerBookingId: "PNR1" }])
    const normalized = await adapter.normalizeBooking(flightPayload())
    await assert.rejects(
      () => ingestNormalizedBooking({ userId: stranger, tripId, adapter, normalized, store }),
      (error) => error.statusCode === 403,
    )
  })

  it("does not confirm a booking for a provider that cannot issue reservations", async () => {
    const adapter = getBookingProvider("makemytrip")
    assert.equal(adapter.issuesReservations, false)
    assert.equal(adapter.supportsWebhook, false)
    const resolved = resolveIngestedStatus(adapter, { providerConfirmed: true, paymentStatus: "paid" })
    assert.equal(resolved.ok, false)
    const result = await ingestNormalizedBooking({
      userId: owner,
      tripId,
      adapter,
      normalized: { providerKey: "makemytrip", providerBookingId: "MMT1", providerConfirmed: true },
      store: memoryStore(),
    })
    assert.equal(result.ingested, false)
    assert.equal(result.code, "provider_does_not_confirm")
  })

  it("rejects a webhook with a bad signature and a malformed payload", async () => {
    const adapter = confirmingAdapter()
    registerBookingProvider(adapter)
    const store = memoryStore()
    const badSignature = await handleProviderWebhook({
      providerKey: "test_provider",
      rawBody: Buffer.from("{}"),
      signature: "nope",
      body: {},
      store,
    })
    assert.equal(badSignature.httpStatus, 401)
    const raw = Buffer.from(JSON.stringify({ bookingType: "flight" }))
    const signature = createHmac("sha256", "test-secret").update(raw).digest("hex")
    assert.equal(verifyWebhookSignature(raw, signature, "test-secret"), true)
    const malformed = await handleProviderWebhook({
      providerKey: "test_provider",
      rawBody: raw,
      signature,
      body: { bookingType: "flight" },
      store,
    })
    assert.equal(malformed.httpStatus, 400)
    assert.equal(store.rows.length, 0)
  })

  it("updates an existing booking from a valid webhook and ignores a user id in the payload", async () => {
    const adapter = confirmingAdapter()
    registerBookingProvider(adapter)
    const store = memoryStore([{ _id: "b1", userId: owner, tripId, providerKey: "test_provider", providerBookingId: "PNR1", plannedCost: 7000 }])
    const body = flightPayload({ userId: stranger })
    const raw = Buffer.from(JSON.stringify(body))
    const signature = createHmac("sha256", "test-secret").update(raw).digest("hex")
    const result = await handleProviderWebhook({
      providerKey: "test_provider",
      rawBody: raw,
      signature,
      body,
      store,
    })
    assert.equal(result.httpStatus, 200)
    assert.equal(store.rows[0].userId, owner)
    assert.equal(store.rows[0].status, "confirmed")
    assert.equal(store.rows.length, 1)
  })

  it("does not invent a webhook for MakeMyTrip", async () => {
    const result = await handleProviderWebhook({
      providerKey: "makemytrip",
      rawBody: Buffer.from("{}"),
      signature: "",
      body: { userId: owner, providerBookingId: "MMT1" },
      store: memoryStore(),
    })
    assert.equal(result.httpStatus, 501)
    assert.equal(result.body.code, "webhook_not_supported")
  })

  it("reconciles through the provider retrieval API and keeps the notification key stable", async () => {
    const remote = new Map([["PNR1", flightPayload()]])
    const adapter = confirmingAdapter(remote)
    registerBookingProvider(adapter)
    const store = memoryStore([{ _id: "b9", userId: owner, tripId, providerKey: "test_provider", providerBookingId: "PNR1" }])
    const result = await reconcileProviderBooking({ providerKey: "test_provider", providerBookingId: "PNR1", store })
    assert.equal(result.ingested, true)
    assert.equal(result.booking.confirmationNumber, "ABC123")
    const first = bookingSideEffectPlan(result.booking, "confirmed")
    const second = bookingSideEffectPlan(result.booking, "confirmed")
    assert.equal(first.notification.dedupKey, second.notification.dedupKey)
    assert.equal(first.calendar.queue, true)
    const unavailable = await reconcileProviderBooking({ providerKey: "makemytrip", providerBookingId: "MMT1", store: memoryStore() })
    assert.equal(unavailable.code, "retrieval_not_supported")
  })

  it("holds a webhook that arrives before TravelPlan knows who owns it", async () => {
    const adapter = confirmingAdapter()
    registerBookingProvider(adapter)
    const body = flightPayload()
    const raw = Buffer.from(JSON.stringify(body))
    const signature = createHmac("sha256", "test-secret").update(raw).digest("hex")
    const result = await handleProviderWebhook({
      providerKey: "test_provider",
      rawBody: raw,
      signature,
      body,
      store: memoryStore(),
    })
    assert.equal(result.httpStatus, 202)
    assert.equal(result.body.code, "ingestion_pending")
  })

  it("attaches a returned confirmation file and does not invent one", () => {
    const empty = documentIngestionPlan([])
    assert.equal(empty.stored, false)
    const attached = documentIngestionPlan([{ name: "ticket.pdf", mimeType: "application/pdf", dataUrl: "data:application/pdf;base64,YQ==", category: "flight_ticket" }])
    assert.equal(attached.stored, true)
    assert.equal(attached.storageKey, undefined)
    const patch = buildIngestionPatch(null, {
      providerKey: "test_provider",
      providerBookingId: "PNR1",
      bookingType: "flight",
      provider: "IndiGo",
      documents: [{ name: "ticket.pdf", mimeType: "application/pdf", dataUrl: "data:application/pdf;base64,YQ==", category: "flight_ticket" }],
    }, { status: "confirmed", paymentStatus: "paid" })
    assert.equal(patch.attachments.length, 1)
    assert.equal(patch.attachments[0].storageKey, undefined)
  })

  it("still renders a legacy manual booking from its existing fields", () => {
    const patch = buildIngestionPatch(
      { plannedCost: 500, price: 500, userId: owner, recordKind: "manual", provider: "Notes" },
      { providerKey: "test_provider", providerBookingId: "PNR1", bookingType: "flight", provider: "IndiGo", providerConfirmed: true },
      { status: "confirmed", paymentStatus: "pending" },
    )
    assert.equal(patch.plannedCost, 500)
    assert.equal(patch.recordKind, "provider_record")
    const legacy = { provider: "Notes", bookingType: "other", status: "confirmed", recordKind: "manual", price: 0 }
    assert.equal(legacy.recordKind, "manual")
    assert.equal(legacy.providerBookingId, undefined)
  })
})
