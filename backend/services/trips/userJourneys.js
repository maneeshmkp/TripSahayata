/**
 * Journeys that belong to one traveler: trips they own, plus catalog trips
 * they have attached their own photos to. A newer planned trip stays in the
 * list. A trip with their photos is listed first.
 */
import mongoose from "mongoose"
import Itinerary from "../../models/Itinerary.js"
import TripMemory from "../../models/TripMemory.js"
import "../../models/Day.js"
import "../../models/Activity.js"
import { withBrowseItineraryScope } from "../../utils/itineraryVisibility.js"
import { coverForDisplay } from "../destinationImageTrust.js"

const SELECT = "title destination startDate createdAt ownerId days coverImage highlights tags"
const DAY_POPULATE = { path: "days", populate: { path: "activities", select: "name skipped visitStatus" } }

function dayDate(startDate, dayNumber) {
  if (!startDate || !dayNumber) return null
  const date = new Date(startDate)
  if (Number.isNaN(date.getTime())) return null
  date.setDate(date.getDate() + (dayNumber - 1))
  return date.toISOString()
}

export function composeUserJourneys(itineraries, memoryGroups = []) {
  const byTrip = new Map()
  for (const row of memoryGroups) {
    const tripId = row?.tripId ? String(row.tripId) : ""
    if (!tripId) continue
    const bucket = byTrip.get(tripId) || { total: 0, byDay: new Map() }
    const count = Number(row.count) || 0
    bucket.total += count
    const dayId = row.dayId ? String(row.dayId) : ""
    if (dayId) bucket.byDay.set(dayId, (bucket.byDay.get(dayId) || 0) + count)
    byTrip.set(tripId, bucket)
  }

  const cards = (itineraries || [])
    .filter((trip) => trip?._id)
    .map((trip) => {
      const id = String(trip._id)
      const photos = byTrip.get(id) || { total: 0, byDay: new Map() }
      const days = (trip.days || [])
        .filter((day) => day && typeof day === "object" && day.dayNumber)
        .slice()
        .sort((a, b) => a.dayNumber - b.dayNumber)
        .map((day) => {
          const activities = (day.activities || []).filter((activity) => activity && typeof activity === "object")
          const active = activities.filter((activity) => activity.name && !activity.skipped)
          return {
            dayNumber: day.dayNumber,
            dayLabel: typeof day.dayLabel === "string" ? day.dayLabel : "",
            hotel: day.hotel?.name || "",
            activityCount: active.length,
            memoryCount: photos.byDay.get(String(day._id)) || 0,
            date: dayDate(trip.startDate, day.dayNumber),
          }
        })
      const visitedCount = (trip.days || []).reduce((sum, day) => {
        if (!day || typeof day !== "object") return sum
        return (
          sum +
          (day.activities || []).filter(
            (activity) => activity && typeof activity === "object" && activity.visitStatus === "visited" && !activity.skipped,
          ).length
        )
      }, 0)
      return {
        id,
        title: trip.title || "",
        destination: trip.destination || "",
        createdAt: trip.createdAt || null,
        owned: Boolean(trip.ownerId),
        memoryCount: photos.total,
        visitedCount,
        highlights: Array.isArray(trip.highlights) ? trip.highlights : [],
        tags: Array.isArray(trip.tags) ? trip.tags : [],
        coverImage: trip.coverImage || null,
        days,
      }
    })

  cards.sort((a, b) => {
    if (a.memoryCount !== b.memoryCount) return b.memoryCount - a.memoryCount
    if (a.visitedCount !== b.visitedCount) return b.visitedCount - a.visitedCount
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  })
  return cards
}

/** Attach the same validated destination cover used by itinerary cards. */
export function withJourneyCovers(cards) {
  return (cards || []).map((card) => ({
    ...card,
    coverImage: coverForDisplay(
      {
        destination: card?.destination,
        title: card?.title,
        highlights: card?.highlights,
        tags: card?.tags,
      },
      card?.coverImage,
    ),
  }))
}

export async function listUserJourneys(userId) {
  if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) return []
  const uid = new mongoose.Types.ObjectId(String(userId))
  return withBrowseItineraryScope(null, async () => {
    const groups = await TripMemory.aggregate([
      { $match: { ownerId: uid, tripId: { $type: "objectId" } } },
      { $group: { _id: { tripId: "$tripId", dayId: "$dayId" }, count: { $sum: 1 } } },
    ])
    const memoryGroups = groups.map((row) => ({
      tripId: row._id?.tripId,
      dayId: row._id?.dayId,
      count: row.count,
    }))
    const memoryIds = [...new Set(memoryGroups.map((row) => String(row.tripId)).filter(Boolean))]
    const [owned, remembered] = await Promise.all([
      Itinerary.find({ ownerId: uid }).select(SELECT).populate(DAY_POPULATE).lean(),
      memoryIds.length
        ? Itinerary.find({ _id: { $in: memoryIds } }).select(SELECT).populate(DAY_POPULATE).lean()
        : [],
    ])
    const seen = new Set()
    const itineraries = []
    for (const trip of [...owned, ...remembered]) {
      const id = String(trip._id)
      if (seen.has(id)) continue
      seen.add(id)
      itineraries.push(trip)
    }
    return composeUserJourneys(itineraries, memoryGroups)
  })
}
