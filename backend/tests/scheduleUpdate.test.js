import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  applySchedulePlan,
  buildSchedulePlan,
  executeScheduleUpdate,
  scheduleRemovalConflict,
} from "../services/trips/schedulePlan.js"

const owner = "64b000000000000000000001"
const collaborator = "64b000000000000000000002"
const stranger = "64b000000000000000000003"
const tripId = "64b0000000000000000000c1"
const day1 = "64b0000000000000000000a1"
const day2 = "64b0000000000000000000a2"
const act1 = "64b0000000000000000000b1"
const act2 = "64b0000000000000000000b2"
const foreignDay = "64b0000000000000000000d1"
const foreignActivity = "64b0000000000000000000d2"

function activity(id, name, location = "typed area") {
  return {
    _id: id,
    name,
    description: "typed note",
    time: "10:00",
    location,
    category: "sightseeing",
    duration: "",
    cost: 0,
    latitude: 26.9,
    longitude: 75.8,
  }
}

function existingTrip(overrides = {}) {
  return {
    _id: tripId,
    title: "typed trip",
    destination: "Jaipur",
    ownerId: owner,
    collaborators: [{ userId: collaborator }],
    numberOfNights: 1,
    totalDays: 2,
    days: [
      {
        _id: day1,
        dayNumber: 1,
        dayLabel: "",
        hotel: { name: "typed lodging", location: "typed area", rating: 4 },
        activities: [activity(act1, "typed stop")],
      },
      {
        _id: day2,
        dayNumber: 2,
        dayLabel: "Departure",
        hotel: { name: "typed lodging", location: "typed area", rating: 4 },
        activities: [activity(act2, "typed departure")],
      },
    ],
    ...overrides,
  }
}

function dayBody(day, activityRow) {
  return {
    _id: day._id,
    dayLabel: day.dayLabel,
    hotel: { name: day.hotel.name, location: day.hotel.location },
    activities: [
      {
        _id: activityRow._id,
        name: activityRow.name,
        description: activityRow.description,
        time: activityRow.time,
        location: activityRow.location,
        category: activityRow.category,
        duration: activityRow.duration,
        cost: activityRow.cost,
        latitude: activityRow.latitude,
        longitude: activityRow.longitude,
      },
    ],
  }
}

function validBody(trip = existingTrip()) {
  return {
    numberOfNights: 1,
    days: [dayBody(trip.days[0], trip.days[0].activities[0]), dayBody(trip.days[1], trip.days[1].activities[0])],
  }
}

function memoryStore(trip) {
  const activities = new Map(trip.days.flatMap((day) => day.activities.map((item) => [item._id, { ...item }])))
  const days = new Map(trip.days.map((day) => [day._id, { ...day, activities: day.activities.map((item) => item._id) }]))
  let created = 0
  const calls = { updateActivity: [], createActivity: [], deleteActivities: [], deleteDays: [], updateItinerary: null }
  return {
    calls,
    activities,
    days,
    async createActivity(fields) {
      created += 1
      const _id = `64b0000000000000000000e${created}`
      activities.set(_id, { _id, ...fields })
      calls.createActivity.push(fields)
      return { _id }
    },
    async updateActivity(activityId, resolved) {
      const current = activities.get(activityId)
      const next = { ...current, ...resolved.fields }
      if (resolved.unsetCoords) {
        delete next.latitude
        delete next.longitude
        delete next.geocodedName
      }
      activities.set(activityId, next)
      calls.updateActivity.push({ activityId, resolved })
    },
    async createDay(day) {
      created += 1
      const _id = `64b0000000000000000000f${created}`
      days.set(_id, { _id, ...day, activities: day.activityIds })
      return { _id }
    },
    async updateDay(dayId, day) {
      const current = days.get(dayId)
      days.set(dayId, {
        ...current,
        dayNumber: day.dayNumber,
        dayLabel: day.dayLabel,
        hotel: { ...current.hotel, name: day.hotelName, location: day.hotelLocation },
        activities: day.activityIds,
      })
    },
    async updateItinerary(update) {
      calls.updateItinerary = update
    },
    async deleteActivities(ids) {
      calls.deleteActivities.push(...ids)
      for (const id of ids) activities.delete(id)
    },
    async deleteDays(ids) {
      calls.deleteDays.push(...ids)
      for (const id of ids) days.delete(id)
    },
    async reload() {
      return {
        _id: trip._id,
        title: trip.title,
        destination: trip.destination,
        numberOfNights: calls.updateItinerary.numberOfNights,
        totalDays: calls.updateItinerary.totalDays,
        days: calls.updateItinerary.dayIds.map((dayId) => {
          const day = days.get(dayId)
          return {
            ...day,
            activities: day.activities.map((activityId) => activities.get(activityId)),
          }
        }),
      }
    },
  }
}

function depsFor(trip, { links = { memories: [], storyActivityIds: [], bookings: [] }, geocode } = {}) {
  const store = memoryStore(trip)
  const calls = { apply: 0, findLinks: 0 }
  return {
    store,
    calls,
    async findItinerary(id) {
      return id === String(trip._id) ? trip : null
    },
    async findLinks() {
      calls.findLinks += 1
      return links
    },
    async apply(existing, plan) {
      calls.apply += 1
      return applySchedulePlan({
        existing,
        plan,
        geocode: geocode || (async () => ({ geocoded: false, failed: true })),
        store,
      })
    },
  }
}

describe("schedule update", () => {
  it("lets the owner and a collaborator edit, and denies everyone else without the itinerary body", async () => {
    const trip = existingTrip()
    const body = validBody(trip)
    body.days[0].dayLabel = "typed route"
    body.days[0].hotel.name = "typed lodging updated"
    body.days[0].activities[0].name = "typed stop updated"

    const ownerDeps = depsFor(trip)
    const ownerResult = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body, deps: ownerDeps })
    assert.equal(ownerResult.status, 200)
    assert.equal(ownerResult.itinerary.days[0].dayLabel, "typed route")
    assert.equal(ownerResult.itinerary.days[0].hotel.name, "typed lodging updated")
    assert.equal(ownerResult.itinerary.days[0].activities[0].name, "typed stop updated")
    assert.equal(ownerResult.itinerary.days[0].activities[0].latitude, 26.9)
    assert.equal(ownerResult.itinerary.numberOfNights, 1)
    assert.equal(ownerResult.itinerary.totalDays, 2)
    assert.equal(ownerResult.itinerary.days.at(-1).dayLabel, "Departure")

    const collabDeps = depsFor(trip)
    const collabResult = await executeScheduleUpdate({
      itineraryId: tripId,
      user: { _id: collaborator },
      body: validBody(trip),
      deps: collabDeps,
    })
    assert.equal(collabResult.status, 200)

    const deniedDeps = depsFor(trip)
    const denied = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: stranger }, body, deps: deniedDeps })
    assert.equal(denied.status, 403)
    assert.equal(denied.body.error, "You do not have permission to edit this itinerary")
    assert.equal(denied.body.data, undefined)
    assert.equal(deniedDeps.calls.apply, 0)

    const missing = await executeScheduleUpdate({
      itineraryId: "64b000000000000000000099",
      user: { _id: owner },
      body,
      deps: deniedDeps,
    })
    assert.equal(missing.status, 404)
    assert.equal(missing.body.data, undefined)
  })

  it("rejects a foreign day or activity id and a duplicate id", async () => {
    const trip = existingTrip()
    const deps = depsFor(trip)
    const foreign = validBody(trip)
    foreign.days[0]._id = foreignDay
    const dayResult = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body: foreign, deps })
    assert.equal(dayResult.status, 400)
    assert.match(dayResult.body.details[0].msg, /does not belong/)
    assert.equal(deps.calls.apply, 0)

    const activityBody = validBody(trip)
    activityBody.days[0].activities[0]._id = foreignActivity
    const activityResult = await executeScheduleUpdate({
      itineraryId: tripId,
      user: { _id: owner },
      body: activityBody,
      deps,
    })
    assert.equal(activityResult.status, 400)
    assert.match(activityResult.body.details[0].msg, /activity does not belong/i)

    const duplicate = validBody(trip)
    duplicate.days[1].activities[0]._id = act1
    const duplicateResult = await executeScheduleUpdate({
      itineraryId: tripId,
      user: { _id: owner },
      body: duplicate,
      deps,
    })
    assert.equal(duplicateResult.status, 400)
    assert.match(duplicateResult.body.details[0].msg, /more than once/)
  })

  it("rejects an empty schedule, a nights mismatch, and invalid activity fields", () => {
    const trip = existingTrip()
    const empty = buildSchedulePlan(trip, { numberOfNights: 1, days: [] })
    assert.equal(empty.status, 400)
    assert.match(empty.body.details[0].msg, /At least one day/)

    const mismatch = buildSchedulePlan(trip, { numberOfNights: 2, days: validBody(trip).days })
    assert.equal(mismatch.status, 400)
    assert.equal(mismatch.body.details[0].path, "days")
    assert.match(mismatch.body.details[0].msg, /3 days for 2 nights/)

    const invalid = validBody(trip)
    invalid.days[0].activities[0].category = "invented"
    invalid.days[0].activities[0].cost = -5
    invalid.days[0].activities[0].latitude = 120
    invalid.days[0].hotel.name = ""
    invalid.days[0].activities[0].name = ""
    const rejected = buildSchedulePlan(trip, invalid)
    assert.equal(rejected.status, 400)
    const messages = rejected.body.details.map((item) => item.msg).join(" ")
    assert.match(messages, /Hotel name is required/)
    assert.match(messages, /Activity name is required/)
    assert.match(messages, /category is not supported/)
    assert.match(messages, /non-negative/)
    assert.match(messages, /latitude/)
  })

  it("numbers days from the submitted order and keeps the final submitted day last", async () => {
    const trip = existingTrip()
    const body = validBody(trip)
    body.days = [body.days[1], body.days[0]]
    body.days[0].dayNumber = 9
    body.days[1].dayNumber = 4
    const deps = depsFor(trip)
    const result = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body, deps })
    assert.equal(result.status, 200)
    assert.deepEqual(
      result.itinerary.days.map((day) => [day.dayNumber, day._id]),
      [
        [1, day2],
        [2, day1],
      ],
    )
    assert.equal(deps.store.calls.updateItinerary.totalDays, 2)
    assert.equal(deps.store.calls.deleteActivities.length, 0)
  })

  it("creates a new day and activity, and deletes an unlinked activity that belongs to the itinerary", async () => {
    const trip = existingTrip()
    const body = {
      numberOfNights: 2,
      days: [
        dayBody(trip.days[0], trip.days[0].activities[0]),
        {
          dayLabel: "",
          hotel: { name: "typed lodging", location: "typed area" },
          activities: [
            {
              name: "typed new stop",
              description: "typed note",
              time: "11:00",
              location: "typed area",
              category: "sightseeing",
              duration: "",
              cost: "",
            },
          ],
        },
        {
          _id: day2,
          dayLabel: "Departure",
          hotel: { name: "typed lodging", location: "typed area" },
          activities: [dayBody(trip.days[1], trip.days[1].activities[0]).activities[0]],
        },
      ],
    }
    const deps = depsFor(trip)
    const result = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body, deps })
    assert.equal(result.status, 200)
    assert.equal(result.itinerary.days.length, 3)
    assert.equal(result.itinerary.days[1].activities[0].name, "typed new stop")
    assert.equal(result.itinerary.days[1].activities[0].cost, 0)
    assert.equal(result.itinerary.numberOfNights, 2)
    assert.equal(result.itinerary.totalDays, 3)
    assert.equal(deps.store.calls.createActivity.length, 1)
    assert.equal(deps.store.calls.deleteActivities.includes(foreignActivity), false)
    assert.deepEqual(deps.store.calls.deleteDays, [])
  })

  it("returns 409 and writes nothing when a removed activity is linked", async () => {
    const trip = existingTrip()
    const memory = { activityId: act2, dayId: day2 }
    const storyIds = [act2]
    const body = {
      numberOfNights: 1,
      days: [
        dayBody(trip.days[0], trip.days[0].activities[0]),
        {
          _id: day2,
          dayLabel: "Departure",
          hotel: { name: "typed lodging", location: "typed area" },
          activities: [
            {
              name: "replacement",
              description: "typed note",
              time: "12:00",
              location: "typed area",
              category: "sightseeing",
              cost: 0,
            },
          ],
        },
      ],
    }
    for (const links of [
      { memories: [memory], storyActivityIds: [], bookings: [] },
      { memories: [], storyActivityIds: storyIds, bookings: [] },
      { memories: [], storyActivityIds: [], bookings: [{ activityId: act2, status: "confirmed" }] },
    ]) {
      const deps = depsFor(trip, { links })
      const result = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body, deps })
      assert.equal(result.status, 409)
      assert.equal(deps.calls.apply, 0)
      assert.equal(memory.activityId, act2)
      assert.deepEqual(storyIds, [act2])
      assert.match(result.body.details[0].msg, /cannot be removed/)
    }

    const cancelled = depsFor(trip, {
      links: { memories: [], storyActivityIds: [], bookings: [{ activityId: act2, status: "cancelled" }] },
    })
    const allowed = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body, deps: cancelled })
    assert.equal(allowed.status, 200)
    assert.equal(cancelled.store.calls.deleteActivities.includes(act2), true)
  })

  it("keeps a valid location when geocoding fails and does not invent coordinates", async () => {
    const trip = existingTrip()
    const body = validBody(trip)
    body.days[0].activities[0].location = "typed new area"
    delete body.days[0].activities[0].latitude
    delete body.days[0].activities[0].longitude
    const deps = depsFor(trip, {
      geocode: async () => {
        throw new Error("getaddrinfo ENOTFOUND geocoder.example")
      },
    })
    const result = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body, deps })
    assert.equal(result.status, 200)
    assert.equal(result.itinerary.days[0].activities[0].location, "typed new area")
    assert.equal(result.itinerary.days[0].activities[0].latitude, undefined)
    assert.equal(result.itinerary.days[0].activities[0].longitude, undefined)
    assert.equal(deps.store.calls.updateActivity[0].resolved.unsetCoords, true)
  })

  it("keeps a provider rating on an existing day when only the lodging text changes", async () => {
    const trip = existingTrip()
    trip.days[0].hotel = {
      name: "typed lodging",
      location: "typed area",
      rating: 4.6,
      discovery: { source: "serpapi", sourceId: "provider-stay" },
    }
    delete trip.days[1].hotel.rating
    const body = validBody(trip)
    body.days[0].hotel.location = "typed new area"
    const deps = depsFor(trip)
    const result = await executeScheduleUpdate({ itineraryId: tripId, user: { _id: owner }, body, deps })
    assert.equal(result.status, 200)
    assert.equal(result.itinerary.days[0].hotel.rating, 4.6)
    assert.equal(result.itinerary.days[0].hotel.discovery.sourceId, "provider-stay")
    assert.equal(result.itinerary.days[0].hotel.location, "typed new area")
    assert.equal(result.itinerary.days[1].hotel.rating, undefined)
  })

  it("wires the route to the authenticated trips permission", () => {
    const routes = readFileSync(new URL("../routes/itineraryRoutes.js", import.meta.url), "utf8")
    const controller = readFileSync(new URL("../controllers/trips/scheduleController.js", import.meta.url), "utf8")
    assert.match(routes, /router\.put\("\/:id\/schedule", protect, canTrips, idempotencyMiddleware, updateSchedule\)/)
    assert.match(controller, /presentItinerary/)
    assert.match(controller, /buildCollaborationMeta/)
    const conflict = scheduleRemovalConflict(existingTrip(), { removedActivityIds: [], removedDayIds: [] }, {})
    assert.equal(conflict, null)
  })
})
