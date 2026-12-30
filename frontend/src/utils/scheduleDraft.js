import { itineraryRequestErrorMessage } from "./itineraryRequestError"

export const SCHEDULE_ACTIVITY_CATEGORIES = ["sightseeing", "adventure", "cultural", "relaxation", "dining", "shopping"]

function cloneActivity(activity) {
  const latitude = Number(activity?.latitude)
  const longitude = Number(activity?.longitude)
  return {
    _id: activity?._id ? String(activity._id) : undefined,
    clientKey: activity?._id ? String(activity._id) : undefined,
    name: activity?.name || "",
    description: activity?.description || "",
    time: activity?.time || "",
    location: activity?.location || "",
    category: activity?.category || "sightseeing",
    duration: activity?.duration || "",
    cost: activity?.cost === 0 || activity?.cost ? String(activity.cost) : "",
    latitude: Number.isFinite(latitude) ? latitude : undefined,
    longitude: Number.isFinite(longitude) ? longitude : undefined,
  }
}

function blankActivity() {
  return {
    clientKey: `new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: "",
    description: "",
    time: "",
    location: "",
    category: "sightseeing",
    duration: "",
    cost: "",
  }
}

function blankDay(dayNumber) {
  return {
    dayNumber,
    dayLabel: "",
    hotel: { name: "", location: "" },
    activities: [blankActivity()],
  }
}

function renumber(days) {
  return days.map((day, index) => ({ ...day, dayNumber: index + 1 }))
}

/** Copy the saved itinerary into a draft. Editing the draft does not change the saved object. */
export function scheduleDraftFromItinerary(itinerary) {
  const nights = Number(itinerary?.numberOfNights)
  return {
    numberOfNights: Number.isInteger(nights) ? nights : 0,
    days: (itinerary?.days || []).map((day) => ({
      _id: day?._id ? String(day._id) : undefined,
      dayNumber: day?.dayNumber,
      dayLabel: day?.dayLabel || "",
      hotel: {
        name: day?.hotel?.name || "",
        location: day?.hotel?.location || "",
      },
      activities: (day?.activities || []).map(cloneActivity),
    })),
  }
}

export function isScheduleConsistent(draft) {
  return Number.isInteger(draft?.numberOfNights) && draft.numberOfNights >= 1 && draft.days?.length === draft.numberOfNights + 1
}

export function addScheduleDay(draft) {
  const consistent = isScheduleConsistent(draft)
  if (consistent && draft.numberOfNights >= 30) return draft
  const days = draft.days?.length ? [...draft.days.slice(0, -1), blankDay(0), draft.days[draft.days.length - 1]] : [blankDay(1)]
  return {
    ...draft,
    days: renumber(days),
    numberOfNights: consistent ? draft.numberOfNights + 1 : draft.numberOfNights,
  }
}

export function removeScheduleDay(draft, index) {
  if (!draft.days || draft.days.length <= 1) return draft
  const consistent = isScheduleConsistent(draft)
  if (consistent && draft.days.length <= 2) return draft
  return {
    ...draft,
    days: renumber(draft.days.filter((_, dayIndex) => dayIndex !== index)),
    numberOfNights: consistent ? draft.numberOfNights - 1 : draft.numberOfNights,
  }
}

export function editScheduleDay(draft, dayIndex, field, value) {
  return {
    ...draft,
    days: draft.days.map((day, index) => {
      if (index !== dayIndex) return day
      if (field === "dayLabel") return { ...day, dayLabel: value }
      if (field === "hotel.name" || field === "hotel.location") {
        const key = field.slice("hotel.".length)
        return { ...day, hotel: { ...day.hotel, [key]: value } }
      }
      return day
    }),
  }
}

export function editScheduleActivity(draft, dayIndex, activityIndex, field, value) {
  return {
    ...draft,
    days: draft.days.map((day, index) => {
      if (index !== dayIndex) return day
      return {
        ...day,
        activities: day.activities.map((activity, activityAt) => {
          if (activityAt !== activityIndex) return activity
          const next = { ...activity, [field]: value }
          if (field === "location") {
            next.latitude = undefined
            next.longitude = undefined
          }
          return next
        }),
      }
    }),
  }
}

export function addScheduleActivity(draft, dayIndex) {
  return {
    ...draft,
    days: draft.days.map((day, index) => (index === dayIndex ? { ...day, activities: [...day.activities, blankActivity()] } : day)),
  }
}

export function removeScheduleActivity(draft, dayIndex, activityIndex) {
  return {
    ...draft,
    days: draft.days.map((day, index) => {
      if (index !== dayIndex) return day
      return { ...day, activities: day.activities.filter((_, activityAt) => activityAt !== activityIndex) }
    }),
  }
}

function activityPayload(activity) {
  const row = {
    name: activity.name,
    description: activity.description,
    time: activity.time,
    location: activity.location,
    category: activity.category || "sightseeing",
    duration: activity.duration || "",
    cost: activity.cost,
  }
  if (activity._id) row._id = activity._id
  const latitude = Number(activity.latitude)
  const longitude = Number(activity.longitude)
  if (Number.isFinite(latitude) && Number.isFinite(longitude) && activity.latitude !== undefined && activity.longitude !== undefined) {
    row.latitude = latitude
    row.longitude = longitude
  }
  return row
}

export function buildScheduleUpdatePayload(draft) {
  return {
    numberOfNights: draft.numberOfNights,
    days: (draft.days || []).map((day) => {
      const row = {
        dayNumber: day.dayNumber,
        dayLabel: day.dayLabel || "",
        hotel: { name: day.hotel?.name || "", location: day.hotel?.location || "" },
        activities: (day.activities || []).map(activityPayload),
      }
      if (day._id) row._id = day._id
      return row
    }),
  }
}

export function scheduleDraftIssues(draft) {
  const details = []
  const nights = draft?.numberOfNights
  if (!Number.isInteger(nights) || nights < 1 || nights > 30) {
    details.push({ path: "numberOfNights", msg: "Number of nights must be a whole number from 1 to 30." })
    return details
  }
  if (!Array.isArray(draft.days) || draft.days.length < 1) {
    details.push({ path: "days", msg: "At least one day is required." })
    return details
  }
  if (draft.days.length !== nights + 1) {
    details.push({ path: "days", msg: `Schedule must have ${nights + 1} days for ${nights} nights.` })
  }
  draft.days.forEach((day, dayIndex) => {
    if (!String(day.hotel?.name || "").trim()) {
      details.push({ path: `days[${dayIndex}].hotel.name`, msg: "Hotel name is required." })
    }
    if (!String(day.hotel?.location || "").trim()) {
      details.push({ path: `days[${dayIndex}].hotel.location`, msg: "Hotel location is required." })
    }
    if (!day.activities?.length) {
      details.push({ path: `days[${dayIndex}].activities`, msg: "At least one activity is required." })
    }
    ;(day.activities || []).forEach((activity, activityIndex) => {
      const path = `days[${dayIndex}].activities[${activityIndex}]`
      if (!String(activity.name || "").trim()) details.push({ path: `${path}.name`, msg: "Activity name is required." })
      if (!String(activity.description || "").trim()) {
        details.push({ path: `${path}.description`, msg: "Activity description is required." })
      }
      if (!String(activity.time || "").trim()) details.push({ path: `${path}.time`, msg: "Activity time is required." })
      if (!String(activity.location || "").trim()) {
        details.push({ path: `${path}.location`, msg: "Activity location is required." })
      }
      if (activity.cost !== "" && activity.cost != null && !/^\d+(\.\d{1,2})?$/.test(String(activity.cost).trim())) {
        details.push({ path: `${path}.cost`, msg: "Activity cost must be a non-negative number." })
      }
    })
  })
  return details
}

export function scheduleClientError(draft) {
  const details = scheduleDraftIssues(draft)
  if (!details.length) return ""
  return itineraryRequestErrorMessage(
    { response: { status: 400, data: { error: "Validation failed", details } } },
    "Could not save the schedule.",
  )
}
