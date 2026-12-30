import { bookingLock } from "./bookingGuard.js"
import { optimizeActivityOrder } from "./routeOptimizer.js"
import { buildChangePreview } from "./agentPreview.js"

function dayOf(context, dayNumber) {
  const days = context?.days || []
  if (dayNumber) return days.find((day) => Number(day.dayNumber) === Number(dayNumber)) || null
  return days[0] || null
}

function items(day) {
  return (day?.activities || []).map((activity) => ({
    id: activity.id,
    title: activity.name,
    time: activity.time || "",
    cost: activity.cost,
  }))
}

export function planAgentChange(context, intent) {
  const day = dayOf(context, intent.dayNumber)
  if (!day) return { error: "That day is not on this trip." }
  const bookings = context.bookings || []

  if (intent.name === "optimize_route") {
    const locked = new Set()
    for (const activity of day.activities) {
      const lock = bookingLock(activity, bookings)
      if (lock && (lock.status === "confirmed" || lock.status === "completed" || lock.status === "pending")) {
        locked.add(String(activity.id))
      }
    }
    const hotel = day.hotel
    const start = hotel?.latitude != null ? { lat: hotel.latitude, lng: hotel.longitude } : null
    const result = optimizeActivityOrder(day.activities, { start, lockedIds: locked })
    const changed = result.originalOrder.join("|") !== result.optimizedOrder.join("|")
    return {
      preview: buildChangePreview({
        beforeItems: items(day),
        afterItems: result.activities.map((activity) => ({
          id: activity.id,
          title: activity.name,
          time: activity.time || "",
          cost: activity.cost,
        })),
        changes: changed
          ? [{ type: "reorder", dayNumber: day.dayNumber, summary: "Activities reordered to shorten estimated travel." }]
          : [],
        travel: { before: result.before, after: result.after, saved: result.saved },
      }),
      operations: changed
        ? [{ action: "reorder_activities", dayNumber: day.dayNumber, activityIds: result.activities.map((activity) => activity.id) }]
        : [],
      note: result.skipped.length
        ? `Skipped optimization for ${result.skipped.join(", ")} because coordinates are missing.`
        : "Travel times are estimates, not live traffic.",
      fixed: [...locked],
    }
  }

  if (intent.name === "remove_activities") {
    const hits = day.activities.filter((activity) => {
      if (intent.matchName) return String(activity.name || "").toLowerCase().includes(intent.matchName)
      return false
    })
    const changes = []
    const operations = []
    const blocked = []
    for (const activity of hits) {
      const lock = bookingLock(activity, bookings)
      if (lock && lock.status !== "cancelled") {
        blocked.push(`${activity.name} (${lock.status})`)
        continue
      }
      changes.push({ type: "remove", summary: `${activity.name} removed` })
      operations.push({ action: "remove_activity", activityName: activity.name, activityId: activity.id })
    }
    return {
      preview: buildChangePreview({
        beforeItems: items(day),
        afterItems: items(day).filter((item) => !operations.some((op) => op.activityId === item.id)),
        changes,
      }),
      operations,
      note: blocked.length ? `Left unchanged because of a booking: ${blocked.join(", ")}.` : "",
    }
  }

  if (intent.name === "move_activity") {
    const activity = day.activities.find((row) => row.name.toLowerCase().includes(String(intent.activityName || "").toLowerCase()))
    if (!activity) return { error: "I could not find that activity on the trip." }
    const lock = bookingLock(activity, bookings)
    if (lock && (lock.status === "confirmed" || lock.status === "completed")) {
      return { error: `${activity.name} is a ${lock.status} booking, so I have not moved it.` }
    }
    return {
      preview: buildChangePreview({
        beforeItems: items(day),
        afterItems: items(day).map((item) => (item.id === activity.id ? { ...item, time: intent.time || item.time } : item)),
        changes: [{ type: "update", summary: `${activity.name} moved to ${intent.time || "a new time"}` }],
      }),
      operations: [{ action: "update_activity", activityId: activity.id, activityName: activity.name, time: intent.time }],
      note: lock ? "This activity has a pending booking record. Applying will change the plan only." : "",
    }
  }

  if (intent.name === "make_cheaper") {
    const priced = day.activities.filter((activity) => Number(activity.cost) > 0 && !bookingLock(activity, bookings))
    if (!priced.length) {
      return { error: "I don't have prices for replaceable activities, so I have not estimated a saving." }
    }
    const target = [...priced].sort((a, b) => Number(b.cost) - Number(a.cost))[0]
    return {
      preview: buildChangePreview({
        beforeItems: items(day),
        afterItems: items(day).filter((item) => item.id !== target.id),
        changes: [{ type: "remove", summary: `${target.name} removed` }],
        cost: {
          before: day.activities.reduce((sum, activity) => sum + (Number(activity.cost) || 0), 0),
          after: day.activities.reduce((sum, activity) => sum + (activity.id === target.id ? 0 : Number(activity.cost) || 0), 0),
          currency: context.trip?.budget?.currency || null,
        },
      }),
      operations: [{ action: "remove_activity", activityName: target.name, activityId: target.id }],
      note: "This changes planned activity cost only. Money already spent is unchanged.",
    }
  }

  return { error: "I need a clearer change before I edit the trip." }
}
