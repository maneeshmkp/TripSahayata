import mongoose from "mongoose"
import Itinerary from "../../models/Itinerary.js"
import Day from "../../models/Day.js"
import Activity from "../../models/Activity.js"
import TripExpense from "../../models/TripExpense.js"
import { canEditItinerary } from "../../utils/itineraryAccess.js"
import { buildActivityCreatePayload } from "../../utils/activityPayload.js"
import { persistItineraryBudgetTotals } from "../../utils/budgetCalculations.js"
import { publishAsync, DOMAIN_EVENTS } from "../../events/index.js"
import { buildJourneyTimeline } from "../trips/journeyTimeline.js"

const TYPES = new Set(["hotel", "restaurant", "activity", "attraction", "flight"])

function fail(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function httpsUrl(value) {
  const url = String(value || "").trim()
  if (!url) return ""
  if (!url.startsWith("https://") || url.length > 500) return ""
  return url
}

function cleanId(value, label, max = 120) {
  const text = String(value || "").trim()
  if (!text || text.length > max || /[$\u0000]/.test(text)) {
    throw fail(`${label} is invalid`, 400)
  }
  return text
}

export function normalizePlanItem(body = {}) {
  const type = String(body.type || "").trim()
  if (!TYPES.has(type)) throw fail("type must be hotel, restaurant, activity, attraction, or flight", 400)
  const item = body.item || {}
  const name = cleanId(item.name, "name", 200)
  const source = cleanId(item.source, "source", 40)
  const sourceId = cleanId(item.sourceId, "sourceId", 120)
  if (source === "mock" || source === "mock-fallback" || sourceId.startsWith("mock-")) {
    throw fail("Sample results cannot be planned as a provider stay", 400)
  }
  const dayNumber = Number(body.dayNumber)
  if (!Number.isInteger(dayNumber) || dayNumber < 1) throw fail("dayNumber is required", 400)
  const price = item.price == null || item.price === "" ? null : Number(item.price)
  if (price != null && (!Number.isFinite(price) || price < 0)) throw fail("price is invalid", 400)
  const rating = item.rating == null || item.rating === "" ? null : Number(item.rating)
  const safeRating = rating != null && rating >= 1 && rating <= 5 ? rating : null
  return {
    type,
    dayNumber,
    time: String(body.time || "").trim().slice(0, 40),
    allowDuplicate: body.allowDuplicate === true,
    item: {
      name,
      source,
      sourceId,
      provider: String(item.provider || source).trim().slice(0, 40),
      address: String(item.address || item.location?.name || item.location?.address || "").trim().slice(0, 300),
      latitude: Number.isFinite(Number(item.location?.lat)) ? Number(item.location.lat) : undefined,
      longitude: Number.isFinite(Number(item.location?.lng)) ? Number(item.location.lng) : undefined,
      price,
      currency: price == null ? "" : String(item.currency || "").trim().slice(0, 8),
      rating: safeRating,
      url: httpsUrl(item.bookingUrl || item.url),
      duration: String(item.duration || "").trim().slice(0, 80),
      openingHours: String(item.openingHours || "").trim().slice(0, 120),
      origin: String(item.origin || "").trim().slice(0, 80),
      destination: String(item.destination || "").trim().slice(0, 80),
    },
  }
}

export function discoveryKey(record) {
  const source = record?.discovery?.source || record?.source
  const sourceId = record?.discovery?.sourceId || record?.sourceId
  if (!source || !sourceId) return ""
  return `${source}:${sourceId}`
}

export function findPlannedDuplicate(day, plan) {
  const key = `${plan.item.source}:${plan.item.sourceId}`
  if (plan.type === "hotel") {
    return discoveryKey(day.hotel) === key ? day.hotel : null
  }
  if (plan.type === "flight") {
    return (day.transfers || []).find((row) => discoveryKey(row) === key) || null
  }
  return (day.activities || []).find((row) => discoveryKey(row) === key) || null
}

function activityCategory(type) {
  if (type === "restaurant") return "dining"
  return "sightseeing"
}

export function tripPlanAccess(itinerary, userId) {
  if (!itinerary) return 404
  if (!canEditItinerary(itinerary, userId)) return 403
  return 200
}

/** A rating stays only when this provider result includes it, or the same provider stay already has one. */
export function providerStayRating(item, currentHotel) {
  if (item?.rating != null) return item.rating
  const sameStay =
    item?.source &&
    item?.sourceId &&
    currentHotel?.discovery?.source &&
    currentHotel?.discovery?.sourceId &&
    String(item.source) === String(currentHotel.discovery.source) &&
    String(item.sourceId) === String(currentHotel.discovery.sourceId)
  if (sameStay && currentHotel.rating != null) return currentHotel.rating
  return null
}

export async function addDiscoveryToTrip(userId, tripId, body) {
  if (!mongoose.Types.ObjectId.isValid(tripId)) throw fail("Invalid trip id", 400)
  const plan = normalizePlanItem(body)
  const beforeExpenses = await TripExpense.countDocuments({ itineraryId: tripId, userId })

  const itinerary = await Itinerary.findById(tripId).populate({
    path: "days",
    populate: { path: "activities" },
  })
  const access = tripPlanAccess(itinerary, userId)
  if (access === 404) throw fail("Trip not found", 404)
  if (access === 403) throw fail("Not authorized for this trip", 403)

  const day = (itinerary.days || []).find((row) => Number(row.dayNumber) === plan.dayNumber)
  if (!day) throw fail("Day not found on this trip", 404)

  const existing = findPlannedDuplicate(day, plan)
  if (existing && !plan.allowDuplicate) {
    return { duplicate: true, created: false, type: plan.type, dayNumber: plan.dayNumber }
  }
  if (existing && plan.allowDuplicate && plan.type === "hotel") {
    throw fail("A day has one hotel stay. Choose another day or replace it by adding without forcing a duplicate.", 409)
  }

  if (plan.type === "hotel") {
    const rating = providerStayRating(plan.item, day.hotel)
    day.hotel = {
      name: plan.item.name,
      location: plan.item.address || itinerary.destination || plan.item.name,
      ...(rating != null ? { rating } : {}),
      checkIn: plan.time || day.hotel?.checkIn || "",
      checkOut: day.hotel?.checkOut || "",
      ...(plan.item.price != null ? { plannedCost: plan.item.price, currency: plan.item.currency } : {}),
      discovery: {
        source: plan.item.source,
        sourceId: plan.item.sourceId,
        provider: plan.item.provider,
        url: plan.item.url,
      },
    }
    await day.save()
  } else if (plan.type === "flight") {
    day.transfers.push({
      type: "airport",
      from: plan.item.origin || "Not provided",
      to: plan.item.destination || plan.item.name,
      time: plan.time || "",
      mode: "flight",
      ...(plan.item.price != null ? { plannedCost: plan.item.price, currency: plan.item.currency } : {}),
      discovery: {
        source: plan.item.source,
        sourceId: plan.item.sourceId,
        provider: plan.item.provider,
        url: plan.item.url,
      },
    })
    await day.save()
  } else {
    let created
    try {
      created = await Activity.create(
        buildActivityCreatePayload({
          name: plan.item.name,
          description: plan.item.address || plan.item.openingHours || plan.item.name,
          time: plan.time || "09:00",
          location: plan.item.address || itinerary.destination || plan.item.name,
          category: activityCategory(plan.type),
          duration: plan.item.duration || "2 hours",
          cost: plan.item.price != null ? plan.item.price : 0,
          latitude: plan.item.latitude,
          longitude: plan.item.longitude,
          discovery: {
            source: plan.item.source,
            sourceId: plan.item.sourceId,
            provider: plan.item.provider,
            url: plan.item.url,
            currency: plan.item.currency,
          },
        }),
      )
      day.activities.push(created._id)
      await day.save()
    } catch (err) {
      if (created?._id) await Activity.findByIdAndDelete(created._id)
      throw err
    }
  }

  await persistItineraryBudgetTotals(tripId)
  const afterExpenses = await TripExpense.countDocuments({ itineraryId: tripId, userId })
  publishAsync(DOMAIN_EVENTS.TRIP_UPDATED, {
    userId: String(userId),
    tripId: String(tripId),
    itineraryId: String(tripId),
    summary: `Planned ${plan.type}: ${plan.item.name}`,
  })

  const refreshed = await Itinerary.findById(tripId).populate({ path: "days", populate: { path: "activities" } }).lean()
  return {
    duplicate: false,
    created: true,
    type: plan.type,
    dayNumber: plan.dayNumber,
    expenseCountUnchanged: beforeExpenses === afterExpenses,
    journeyDays: buildJourneyTimeline({
      startDate: refreshed?.startDate,
      days: refreshed?.days || [],
      bookings: [],
    }),
  }
}

export async function listEditableTrips(userId) {
  return Itinerary.find({
    $or: [{ ownerId: userId }, { "collaborators.userId": userId }],
  })
    .select("title destination totalDays startDate")
    .sort({ updatedAt: -1 })
    .limit(50)
    .lean()
}
