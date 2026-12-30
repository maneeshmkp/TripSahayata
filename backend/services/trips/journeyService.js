import mongoose from "mongoose"
import Booking from "../../models/Booking.js"
import TripExpense from "../../models/TripExpense.js"
import Notification from "../../models/Notification.js"
import CalendarEventLink from "../../models/CalendarEventLink.js"
import { canAccessTripData } from "../../utils/itineraryAccess.js"
import { findItineraryDocument } from "../../utils/itineraryVisibility.js"
import { listDocuments } from "../documents/documentService.js"
import { buildJourneyTimeline } from "./journeyTimeline.js"
import { memoriesForJourney } from "../memories/memoryService.js"
import {
  resolvePlannedBudget,
  buildBudgetComparison,
  roundMoney,
} from "../../utils/expenseCalculations.js"
import { normalizeCost } from "../../utils/budgetCalculations.js"

export function journeyAccessStatus(itinerary, userId) {
  if (!itinerary) return 404
  if (!canAccessTripData(itinerary, userId)) return 403
  return 200
}

function statusError(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function deriveStatus(itinerary) {
  if (!itinerary?.startDate) return "planned"
  const start = new Date(itinerary.startDate)
  if (Number.isNaN(start.getTime())) return "planned"
  const totalDays = Math.max(1, Number(itinerary.totalDays) || itinerary.days?.length || 1)
  const end = new Date(start)
  end.setDate(end.getDate() + totalDays - 1)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  start.setHours(0, 0, 0, 0)
  end.setHours(0, 0, 0, 0)
  if (end < today) return "completed"
  if (start > today) return "upcoming"
  return "active"
}

function endDateFor(itinerary) {
  if (!itinerary?.startDate) return null
  const start = new Date(itinerary.startDate)
  if (Number.isNaN(start.getTime())) return null
  const totalDays = Math.max(1, Number(itinerary.totalDays) || itinerary.days?.length || 1)
  start.setDate(start.getDate() + totalDays - 1)
  return start.toISOString()
}

async function optional(promise, fallback) {
  try {
    return await promise
  } catch {
    return fallback
  }
}

function publicDocument(doc) {
  return {
    id: doc.id,
    documentType: doc.documentType,
    documentTypeLabel: doc.documentTypeLabel,
    title: doc.title,
    expiryDate: doc.expiryDate || null,
    expiryStatus: doc.expiryStatus || null,
    mimeType: doc.mimeType || "",
    thumbnailUrl: doc.fileUrl || "",
  }
}

function summarizeExpenses(itinerary, expenses) {
  const currency = itinerary?.budget?.currency || "USD"
  const rows = Array.isArray(expenses) ? expenses : []
  const sameCurrency = rows.filter((row) => (row.currency || currency) === currency)
  const total = roundMoney(sameCurrency.reduce((sum, row) => sum + normalizeCost(row.amount), 0))
  const planned = resolvePlannedBudget(itinerary, { totalBudget: itinerary?.totalBudget })
  const comparison = buildBudgetComparison(planned, total)
  const categoryTotals = {}
  for (const row of sameCurrency) {
    const key = row.category || "other"
    categoryTotals[key] = roundMoney((categoryTotals[key] || 0) + normalizeCost(row.amount))
  }
  const recent = [...rows]
    .sort((a, b) => new Date(b.spentAt || 0) - new Date(a.spentAt || 0))
    .slice(0, 8)
    .map((row) => ({
      id: String(row._id),
      category: row.category,
      description: row.description,
      amount: normalizeCost(row.amount),
      currency: row.currency || currency,
      dayNumber: row.dayNumber || null,
      spentAt: row.spentAt || null,
    }))

  return {
    total,
    budget: planned,
    remaining: comparison.remaining,
    percentUsed: comparison.percentUsed,
    overBudget: comparison.overBudget,
    currency,
    count: rows.length,
    categoryTotals,
    items: recent,
  }
}

export function composeJourneyView(itinerary, parts = {}) {
  const bookings = parts.bookings || []
  const expenses = parts.expenses || []
  const documents = parts.documents || []
  const alerts = parts.alerts || []
  const calendarLinks = parts.calendarLinks || []

  const days = buildJourneyTimeline({
    startDate: itinerary.startDate,
    days: itinerary.days || [],
    bookings,
    calendarLinks,
  })

  const expenseSummary = summarizeExpenses(itinerary, expenses)
  const plannedActivities = days.reduce(
    (count, day) => count + day.items.filter((item) => item.type === "activity" && item.status !== "skipped").length,
    0,
  )

  return {
    trip: {
      id: String(itinerary._id),
      title: itinerary.title || "",
      destination: itinerary.destination || "",
      startDate: itinerary.startDate || null,
      endDate: endDateFor(itinerary),
      status: deriveStatus(itinerary),
      totalDays: Math.max(itinerary.days?.length || 0, Number(itinerary.totalDays) || 0),
    },
    days,
    bookings: bookings.map((booking) => ({
      id: String(booking._id),
      type: booking.bookingType,
      status: booking.status,
      title: booking.locationName || booking.provider || booking.flightNumber || booking.bookingType,
      startAt: booking.departureDate || booking.checkIn || booking.eventDate || null,
      endAt: booking.arrivalDate || booking.checkOut || null,
      currency: booking.currency,
      price: booking.price ?? 0,
    })),
    expenses: expenseSummary,
    documents: documents.map(publicDocument),
    alerts: alerts.map((alert) => ({
      id: String(alert._id),
      type: alert.type,
      title: alert.title,
      message: alert.message,
      status: alert.status,
      priority: alert.priority,
      actionUrl: alert.actionUrl || "",
      createdAt: alert.createdAt,
    })),
    calendar: {
      linkedCount: calendarLinks.length,
    },
    summary: {
      plannedActivities,
      bookings: bookings.length,
      expenses: expenseSummary.count,
      documents: documents.length,
      alerts: alerts.length,
    },
  }
}

export async function getTripJourney(userId, tripId) {
  if (!mongoose.Types.ObjectId.isValid(tripId)) {
    throw statusError("Invalid trip id", 400)
  }

  const found = await findItineraryDocument(tripId, (query) =>
    query.populate({ path: "days", populate: { path: "activities" } }).lean(),
  )
  if (found.status === "invalid") throw statusError("Invalid trip id", 400)
  const itinerary = found.itinerary || null

  const access = journeyAccessStatus(itinerary, userId)
  if (access === 404) throw statusError("Trip not found", 404)
  if (access === 403) throw statusError("Not authorized for this trip", 403)

  const user = userId
  const [bookings, expenses, documents, alerts, calendarLinks] = await Promise.all([
    Booking.find({ userId: user, tripId: itinerary._id }).sort({ departureDate: 1, checkIn: 1 }).lean(),
    TripExpense.find({ userId: user, itineraryId: itinerary._id }).sort({ spentAt: -1 }).lean(),
    optional(listDocuments(user, { tripId: String(itinerary._id), limit: 20 }), { items: [] }),
    optional(
      Notification.find({ user, trip: itinerary._id })
        .sort({ createdAt: -1 })
        .limit(8)
        .select("title message type status priority actionUrl createdAt")
        .lean(),
      [],
    ),
    optional(
      CalendarEventLink.find({ userId: user, tripId: itinerary._id }).select("sourceType sourceId provider").lean(),
      [],
    ),
  ])

  const view = composeJourneyView(itinerary, {
    bookings,
    expenses,
    documents: documents.items || [],
    alerts: alerts || [],
    calendarLinks,
  })
  const memories = await memoriesForJourney(user, itinerary)
  const byDay = new Map()
  for (const memory of memories) {
    const key = memory.dayNumber == null ? "unassigned" : memory.dayNumber
    if (!byDay.has(key)) byDay.set(key, [])
    byDay.get(key).push(memory)
  }
  const memoryCountByActivity = new Map()
  for (const memory of memories) {
    if (!memory.activityId) continue
    const key = String(memory.activityId)
    memoryCountByActivity.set(key, (memoryCountByActivity.get(key) || 0) + 1)
  }
  view.days = view.days.map((day) => ({
    ...day,
    memories: byDay.get(day.dayNumber) || [],
    items: (day.items || []).map((item) => ({
      ...item,
      memoryCount: item.activityId ? memoryCountByActivity.get(String(item.activityId)) || 0 : 0,
    })),
  }))
  view.unassignedMemories = byDay.get("unassigned") || []
  view.summary = { ...view.summary, memories: memories.length }
  return view
}
