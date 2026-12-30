import { canEditItinerary } from "../../utils/itineraryAccess.js"

export const ACTIVITY_CATEGORIES = ["sightseeing", "adventure", "cultural", "relaxation", "dining", "shopping"]

const OBJECT_ID = /^[a-f\d]{24}$/i

function idOf(value) {
  if (value == null || value === "") return ""
  if (typeof value === "object" && (value._id || value.id)) return String(value._id || value.id)
  return String(value)
}

function validation(details) {
  return {
    ok: false,
    status: 400,
    body: { success: false, error: "Validation failed", details },
  }
}

function detail(path, msg) {
  return { path, msg }
}

function readCost(value) {
  if (value === undefined || value === null || value === "") return { value: 0 }
  if (typeof value === "string" && !/^\d+(\.\d{1,2})?$/.test(value.trim())) return { error: true }
  const number = typeof value === "number" ? value : Number(String(value).trim())
  if (!Number.isFinite(number) || number < 0 || number > 1e9) return { error: true }
  return { value: Math.round(number * 100) / 100 }
}

function readCoord(value, min, max) {
  if (value === undefined || value === null || value === "") return { omit: true }
  const number = Number(value)
  if (!Number.isFinite(number) || number < min || number > max) return { error: true }
  return { value: number }
}

function ownedMaps(existing) {
  const days = new Map()
  const activities = new Map()
  for (const day of existing?.days || []) {
    if (!day) continue
    const dayId = idOf(day)
    if (!dayId) continue
    days.set(dayId, day)
    for (const activity of day.activities || []) {
      const activityId = idOf(activity)
      if (activityId) activities.set(activityId, { activity, dayId })
    }
  }
  return { days, activities }
}

/**
 * Validate a schedule body against the itinerary that was loaded for this request.
 * Does not write. Rejects foreign and duplicate ids before any removal check.
 */
export function buildSchedulePlan(existing, body) {
  const details = []
  const nights = body?.numberOfNights
  const nightsOk = Number.isInteger(nights) && nights >= 1 && nights <= 30
  if (!nightsOk) {
    details.push(detail("numberOfNights", "Number of nights must be a whole number from 1 to 30."))
  }
  if (!Array.isArray(body?.days) || body.days.length < 1) {
    details.push(detail("days", "At least one day is required."))
  }
  if (details.length) return validation(details)

  if (body.days.length !== nights + 1) {
    return validation([
      detail("days", `Schedule must have ${nights + 1} days for ${nights} nights.`),
    ])
  }

  const { days: ownedDays, activities: ownedActivities } = ownedMaps(existing)
  const seenDays = new Set()
  const seenActivities = new Set()
  const plannedDays = []

  body.days.forEach((day, dayIndex) => {
    const path = `days[${dayIndex}]`
    const rawDayId = day?._id ?? day?.id
    let dayId = null
    if (rawDayId != null && rawDayId !== "") {
      dayId = String(rawDayId)
      if (!OBJECT_ID.test(dayId) || !ownedDays.has(dayId)) {
        details.push(detail(`${path}._id`, "That day does not belong to this itinerary."))
      } else if (seenDays.has(dayId)) {
        details.push(detail(`${path}._id`, "The same day is listed more than once."))
      } else {
        seenDays.add(dayId)
      }
    }

    const dayLabel = String(day?.dayLabel ?? "").trim()
    if (dayLabel.length > 200) {
      details.push(detail(`${path}.dayLabel`, "Day label must be at most 200 characters."))
    }
    const hotelName = String(day?.hotel?.name ?? "").trim()
    const hotelLocation = String(day?.hotel?.location ?? "").trim()
    if (!hotelName) details.push(detail(`${path}.hotel.name`, "Hotel name is required."))
    if (!hotelLocation) details.push(detail(`${path}.hotel.location`, "Hotel location is required."))

    const activities = Array.isArray(day?.activities) ? day.activities : null
    if (!activities || activities.length < 1) {
      details.push(detail(`${path}.activities`, "At least one activity is required."))
    }

    const plannedActivities = []
    ;(activities || []).forEach((activity, activityIndex) => {
      const activityPath = `${path}.activities[${activityIndex}]`
      const rawActivityId = activity?._id ?? activity?.id
      let activityId = null
      let existingActivity = null
      if (rawActivityId != null && rawActivityId !== "") {
        activityId = String(rawActivityId)
        const owned = ownedActivities.get(activityId)
        if (!OBJECT_ID.test(activityId) || !owned) {
          details.push(detail(`${activityPath}._id`, "That activity does not belong to this itinerary."))
        } else if (seenActivities.has(activityId)) {
          details.push(detail(`${activityPath}._id`, "The same activity is listed more than once."))
        } else {
          seenActivities.add(activityId)
          existingActivity = owned.activity
        }
      }

      const name = String(activity?.name ?? "").trim()
      const description = String(activity?.description ?? "").trim()
      const time = String(activity?.time ?? "").trim()
      const location = String(activity?.location ?? "").trim()
      if (!name) details.push(detail(`${activityPath}.name`, "Activity name is required."))
      if (!description) details.push(detail(`${activityPath}.description`, "Activity description is required."))
      if (!time) details.push(detail(`${activityPath}.time`, "Activity time is required."))
      if (!location) details.push(detail(`${activityPath}.location`, "Activity location is required."))

      const category = String(activity?.category ?? "").trim() || "sightseeing"
      if (!ACTIVITY_CATEGORIES.includes(category)) {
        details.push(detail(`${activityPath}.category`, "Activity category is not supported."))
      }
      const duration = String(activity?.duration ?? "").trim()
      if (duration.length > 80) {
        details.push(detail(`${activityPath}.duration`, "Activity duration must be at most 80 characters."))
      }
      const cost = readCost(activity?.cost)
      if (cost.error) details.push(detail(`${activityPath}.cost`, "Activity cost must be a non-negative number."))

      const latitude = readCoord(activity?.latitude, -90, 90)
      const longitude = readCoord(activity?.longitude, -180, 180)
      if (latitude.error) details.push(detail(`${activityPath}.latitude`, "Activity latitude must be between -90 and 90."))
      if (longitude.error) details.push(detail(`${activityPath}.longitude`, "Activity longitude must be between -180 and 180."))
      if (latitude.omit !== longitude.omit && !latitude.error && !longitude.error) {
        details.push(detail(activityPath, "Activity latitude and longitude must be provided together."))
      }

      const previousLocation = String(existingActivity?.location ?? "").trim()
      plannedActivities.push({
        activityId,
        locationChanged: Boolean(activityId) && previousLocation !== location,
        explicitCoords: !latitude.omit && !longitude.omit && !latitude.error && !longitude.error,
        fields: {
          name,
          description,
          time,
          location,
          category,
          duration,
          cost: cost.error ? 0 : cost.value,
          ...(latitude.omit || latitude.error ? {} : { latitude: latitude.value }),
          ...(longitude.omit || longitude.error ? {} : { longitude: longitude.value }),
        },
      })
    })

    plannedDays.push({
      dayId,
      dayNumber: dayIndex + 1,
      dayLabel,
      hotelName,
      hotelLocation,
      activities: plannedActivities,
    })
  })

  if (details.length) return validation(details.slice(0, 20))

  const removedActivityIds = [...ownedActivities.keys()].filter((activityId) => !seenActivities.has(activityId))
  const removedDayIds = [...ownedDays.keys()].filter((dayId) => !seenDays.has(dayId))

  return {
    ok: true,
    plan: {
      numberOfNights: nights,
      totalDays: nights + 1,
      days: plannedDays,
      removedActivityIds,
      removedDayIds,
    },
  }
}

function activityName(existing, activityId) {
  for (const day of existing?.days || []) {
    for (const activity of day?.activities || []) {
      if (idOf(activity) === activityId) return String(activity.name || "This activity")
    }
  }
  return "This activity"
}

function dayNumber(existing, dayId) {
  const day = (existing?.days || []).find((item) => idOf(item) === dayId)
  return day?.dayNumber || ""
}

/**
 * Block destructive changes while linked memories, stories, and bookings stay untouched.
 * Cancelled bookings do not block removal.
 */
export function scheduleRemovalConflict(existing, plan, links) {
  const details = []
  const memoryActivityIds = new Set((links?.memories || []).map((memory) => idOf(memory.activityId)).filter(Boolean))
  const memoryDayIds = new Set((links?.memories || []).map((memory) => idOf(memory.dayId)).filter(Boolean))
  const storyIds = new Set((links?.storyActivityIds || []).map((activityId) => String(activityId)))
  const bookingIds = new Set(
    (links?.bookings || [])
      .filter((booking) => String(booking.status || "").toLowerCase() !== "cancelled")
      .map((booking) => idOf(booking.activityId || booking.planLink?.activityId))
      .filter(Boolean),
  )

  for (const activityId of plan.removedActivityIds) {
    const name = activityName(existing, activityId)
    if (memoryActivityIds.has(activityId)) {
      details.push(detail("activities", `${name} is linked to a memory and cannot be removed.`))
    }
    if (storyIds.has(activityId)) {
      details.push(detail("activities", `${name} is linked to a story and cannot be removed.`))
    }
    if (bookingIds.has(activityId)) {
      details.push(detail("activities", `${name} has a booking that is not cancelled and cannot be removed.`))
    }
  }
  for (const dayId of plan.removedDayIds) {
    if (memoryDayIds.has(dayId)) {
      const number = dayNumber(existing, dayId)
      details.push(detail("days", `Day ${number} is linked to a memory and cannot be removed.`))
    }
  }
  if (!details.length) return null
  return {
    success: false,
    error: "An activity linked to a memory, story, or booking cannot be removed.",
    details,
  }
}

function quote(value) {
  return value == null ? "" : String(value)
}

/**
 * Apply an already-validated plan through the provided store.
 * Geocoding failure keeps the submitted location and does not invent coordinates.
 */
export async function applySchedulePlan({ existing, plan, geocode, store }) {
  const destination = quote(existing?.destination)
  const dayIds = []

  for (const day of plan.days) {
    const activityIds = []
    for (const activity of day.activities) {
      const resolved = await resolveActivityFields(activity, destination, geocode)
      if (activity.activityId) {
        await store.updateActivity(activity.activityId, resolved)
        activityIds.push(activity.activityId)
      } else {
        const created = await store.createActivity(resolved.fields)
        activityIds.push(idOf(created))
      }
    }

    if (day.dayId) {
      await store.updateDay(day.dayId, {
        dayNumber: day.dayNumber,
        dayLabel: day.dayLabel,
        hotelName: day.hotelName,
        hotelLocation: day.hotelLocation,
        activityIds,
      })
      dayIds.push(day.dayId)
    } else {
      const created = await store.createDay({
        dayNumber: day.dayNumber,
        dayLabel: day.dayLabel,
        hotelName: day.hotelName,
        hotelLocation: day.hotelLocation,
        activityIds,
      })
      dayIds.push(idOf(created))
    }
  }

  await store.updateItinerary({
    numberOfNights: plan.numberOfNights,
    totalDays: plan.totalDays,
    dayIds,
  })

  const ownedActivityIds = new Set(ownedMaps(existing).activities.keys())
  const ownedDayIds = new Set(ownedMaps(existing).days.keys())
  const activityDeletes = plan.removedActivityIds.filter((activityId) => ownedActivityIds.has(activityId))
  const dayDeletes = plan.removedDayIds.filter((dayId) => ownedDayIds.has(dayId))
  if (activityDeletes.length) await store.deleteActivities(activityDeletes)
  if (dayDeletes.length) await store.deleteDays(dayDeletes)
  return store.reload()
}

async function resolveActivityFields(activity, destination, geocode) {
  const fields = { ...activity.fields }
  if (!activity.locationChanged || activity.explicitCoords) {
    return { fields, unsetCoords: false }
  }
  delete fields.latitude
  delete fields.longitude
  try {
    const result = await geocode(fields, { destination })
    const latitude = result?.activity?.latitude
    const longitude = result?.activity?.longitude
    if (result?.geocoded && Number.isFinite(latitude) && Number.isFinite(longitude)) {
      fields.latitude = latitude
      fields.longitude = longitude
      const geocodedName = String(result.activity?.geocodedName || "").trim()
      if (geocodedName) fields.geocodedName = geocodedName.slice(0, 500)
      return { fields, unsetCoords: false }
    }
  } catch {
    // Location text is still saved. Coordinates are left unset.
  }
  return { fields, unsetCoords: true }
}

/**
 * Authorize, validate, and stop before any write when a linked activity would be removed.
 */
export async function executeScheduleUpdate({ itineraryId, user, body, deps }) {
  const existing = await deps.findItinerary(itineraryId)
  if (!existing) {
    return { status: 404, body: { success: false, error: "Itinerary not found" } }
  }
  if (!canEditItinerary(existing, user)) {
    return { status: 403, body: { success: false, error: "You do not have permission to edit this itinerary" } }
  }

  const planned = buildSchedulePlan(existing, body)
  if (!planned.ok) return { status: planned.status, body: planned.body }

  const links = await deps.findLinks(existing, planned.plan)
  const conflict = scheduleRemovalConflict(existing, planned.plan, links)
  if (conflict) return { status: 409, body: conflict }

  const itinerary = await deps.apply(existing, planned.plan)
  return { status: 200, itinerary }
}
