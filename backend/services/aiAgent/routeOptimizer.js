/** City-speed estimate. Not live traffic. */
const ESTIMATE_KMH = 30

function haversineKm(a, b) {
  if (![a?.lat, a?.lng, b?.lat, b?.lng].every((n) => Number.isFinite(Number(n)))) return null
  const r = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLng = ((b.lng - a.lng) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)))
}

function point(activity) {
  const lat = Number(activity?.latitude ?? activity?.lat)
  const lng = Number(activity?.longitude ?? activity?.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

function travelMinutes(km) {
  if (km == null) return null
  return Math.round((km / ESTIMATE_KMH) * 60)
}

function pathStats(items, start) {
  let km = 0
  let cursor = start || null
  let missing = 0
  for (const item of items) {
    const next = point(item)
    if (!next) {
      missing += 1
      continue
    }
    if (cursor) {
      const leg = haversineKm(cursor, next)
      if (leg != null) km += leg
    }
    cursor = next
  }
  return {
    distanceKm: Math.round(km * 10) / 10,
    travelMinutes: travelMinutes(km),
    missingCoordinates: missing,
    estimate: true,
    traffic: false,
  }
}

/**
 * Nearest-neighbor order. Locked items stay at their original index.
 * Items without coordinates keep their relative order and are not dropped.
 */
export function optimizeActivityOrder(activities = [], { start = null, lockedIds = new Set() } = {}) {
  const original = activities.map((activity, index) => ({ activity, index }))
  const slots = activities.map((activity) => {
    const id = String(activity.id || activity._id || "")
    return lockedIds.has(id) ? activity : null
  })
  const flexible = original.filter((row) => !lockedIds.has(String(row.activity.id || row.activity._id || "")))
  const withoutCoords = flexible.filter((row) => !point(row.activity))
  const withCoords = flexible.filter((row) => point(row.activity))

  const remaining = [...withCoords]
  let cursor = start
  const placed = []
  while (remaining.length) {
    let best = 0
    let bestKm = Infinity
    if (cursor) {
      remaining.forEach((row, index) => {
        const km = haversineKm(cursor, point(row.activity))
        if (km != null && km < bestKm) {
          bestKm = km
          best = index
        }
      })
    }
    const [next] = remaining.splice(best, 1)
    placed.push(next)
    cursor = point(next.activity) || cursor
  }

  const open = []
  for (let i = 0; i < slots.length; i += 1) {
    if (!slots[i]) open.push(i)
  }
  const queue = [...placed, ...withoutCoords]
  queue.forEach((row, index) => {
    const slot = open[index]
    if (slot != null) slots[slot] = row.activity
  })

  const optimized = slots.filter(Boolean)
  const before = pathStats(activities, start)
  const after = pathStats(optimized, start)
  const savedKm = Math.round((before.distanceKm - after.distanceKm) * 10) / 10
  const savedMinutes =
    before.travelMinutes == null || after.travelMinutes == null ? null : before.travelMinutes - after.travelMinutes

  return {
    originalOrder: activities.map((activity) => activity.name),
    optimizedOrder: optimized.map((activity) => activity.name),
    activities: optimized,
    before,
    after,
    saved: { distanceKm: savedKm, travelMinutes: savedMinutes },
    unchangedFixed: [...lockedIds],
    skipped: withoutCoords.map((row) => row.activity.name),
    conflicts: [],
  }
}
