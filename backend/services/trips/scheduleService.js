import mongoose from "mongoose"
import Itinerary from "../../models/Itinerary.js"
import Day from "../../models/Day.js"
import Activity from "../../models/Activity.js"
import TripMemory from "../../models/TripMemory.js"
import TripStory from "../../models/TripStory.js"
import Booking from "../../models/Booking.js"
import { geocodeActivityFields } from "../activityGeocodingService.js"
import { persistItineraryBudgetTotals } from "../../utils/budgetCalculations.js"
import { applySchedulePlan, executeScheduleUpdate } from "./schedulePlan.js"

function sessionOptions(session) {
  return session ? { session } : {}
}

function isTransactionUnsupported(error) {
  const message = String(error?.message || "")
  return (
    error?.code === 20 ||
    /replica set member|transaction numbers are only allowed|transactions are not supported|does not support transactions/i.test(
      message,
    )
  )
}

async function runInScheduleTransaction(work) {
  let session
  try {
    session = await mongoose.startSession()
  } catch (error) {
    if (isTransactionUnsupported(error)) return work(null)
    throw error
  }
  try {
    let result
    await session.withTransaction(async () => {
      result = await work(session)
    })
    return result
  } catch (error) {
    if (isTransactionUnsupported(error)) return work(null)
    throw error
  } finally {
    await session.endSession()
  }
}

function createMongooseStore(itineraryId, session) {
  return {
    async createActivity(fields) {
      const doc = { ...fields }
      const created = session ? await Activity.create([doc], { session }) : [await Activity.create(doc)]
      return created[0]
    },
    async updateActivity(activityId, resolved) {
      const update = { $set: resolved.fields }
      if (resolved.unsetCoords) update.$unset = { latitude: 1, longitude: 1, geocodedName: 1 }
      await Activity.updateOne({ _id: activityId }, update, sessionOptions(session))
    },
    async createDay(day) {
      const doc = {
        dayNumber: day.dayNumber,
        dayLabel: day.dayLabel,
        hotel: { name: day.hotelName, location: day.hotelLocation },
        transfers: [],
        meals: [],
        activities: day.activityIds,
      }
      const created = session ? await Day.create([doc], { session }) : [await Day.create(doc)]
      return created[0]
    },
    async updateDay(dayId, day) {
      await Day.updateOne(
        { _id: dayId },
        {
          $set: {
            dayNumber: day.dayNumber,
            dayLabel: day.dayLabel,
            "hotel.name": day.hotelName,
            "hotel.location": day.hotelLocation,
            activities: day.activityIds,
          },
        },
        sessionOptions(session),
      )
    },
    async updateItinerary({ numberOfNights, totalDays, dayIds }) {
      await Itinerary.updateOne(
        { _id: itineraryId },
        { $set: { numberOfNights, totalDays, days: dayIds } },
        sessionOptions(session),
      )
    },
    async deleteActivities(ids) {
      await Activity.deleteMany({ _id: { $in: ids } }, sessionOptions(session))
    },
    async deleteDays(ids) {
      await Day.deleteMany({ _id: { $in: ids } }, sessionOptions(session))
    },
    async reload() {
      const query = Itinerary.findById(itineraryId).populate({
        path: "days",
        populate: { path: "activities", model: "Activity" },
      })
      if (session) query.session(session)
      return query
    },
  }
}

async function findItinerary(itineraryId) {
  return Itinerary.findById(itineraryId).populate({
    path: "days",
    populate: { path: "activities", model: "Activity" },
  })
}

async function findLinks(existing, plan) {
  if (!plan.removedActivityIds.length && !plan.removedDayIds.length) {
    return { memories: [], storyActivityIds: [], bookings: [] }
  }
  const tripId = existing._id
  const memoryOr = []
  if (plan.removedActivityIds.length) memoryOr.push({ activityId: { $in: plan.removedActivityIds } })
  if (plan.removedDayIds.length) memoryOr.push({ dayId: { $in: plan.removedDayIds } })
  const [memories, story, bookings] = await Promise.all([
    memoryOr.length
      ? TripMemory.find({ tripId, $or: memoryOr }).select("activityId dayId").lean()
      : [],
    plan.removedActivityIds.length ? TripStory.findOne({ tripId }).select("days.activityIds").lean() : null,
    plan.removedActivityIds.length
      ? Booking.find({
          tripId,
          status: { $ne: "cancelled" },
          "planLink.activityId": { $in: plan.removedActivityIds },
        })
          .select("status planLink.activityId")
          .lean()
      : [],
  ])
  const storyActivityIds = (story?.days || []).flatMap((day) => day.activityIds || [])
  return {
    memories,
    storyActivityIds,
    bookings: (bookings || []).map((booking) => ({
      status: booking.status,
      activityId: booking.planLink?.activityId,
    })),
  }
}

async function apply(existing, plan) {
  const itineraryId = existing._id
  await runInScheduleTransaction((session) =>
    applySchedulePlan({
      existing,
      plan,
      geocode: geocodeActivityFields,
      store: createMongooseStore(itineraryId, session),
    }),
  )
  try {
    await persistItineraryBudgetTotals(itineraryId)
  } catch {
    // The schedule is already stored. Totals refresh on the next read.
  }
  return findItinerary(itineraryId)
}

export function updateItinerarySchedule(args) {
  return executeScheduleUpdate({
    ...args,
    deps: args.deps || { findItinerary, findLinks, apply },
  })
}
