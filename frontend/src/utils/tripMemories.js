export const MEMORY_ACCEPT = "image/jpeg,image/png,image/webp"
export const MEMORY_MAX_BYTES = 8 * 1024 * 1024
export const MEMORY_CONCURRENCY = 2

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"])

export function isAllowedMemoryFile(file) {
  if (!file) return false
  if (!ALLOWED.has(file.type)) return false
  return file.size > 0 && file.size <= MEMORY_MAX_BYTES
}

const TRANSFERRED = new Set(["done", "ready", "processing", "uploaded"])

export function uploadCounts(items) {
  const uploaded = items.filter((item) => TRANSFERRED.has(item.status)).length
  const failed = items.filter((item) => item.status === "failed").length
  const remaining = items.filter((item) => item.status === "queued" || item.status === "uploading" || item.status === "retrying").length
  return { uploaded, failed, remaining, total: items.length }
}

export function uploadStatusLabel(item) {
  if (item?.status === "uploading") return `Uploading ${item.progress || 0}%`
  if (item?.status === "uploaded") return "Uploaded"
  if (item?.status === "processing") return "Processing"
  if (item?.status === "ready" || item?.status === "done") return "Ready"
  if (item?.status === "failed") return "Failed"
  if (item?.status === "retrying") return "Retrying"
  return "Queued"
}

/** Small gallery tiles use the thumbnail so a grid does not download every original. */
export function memoryCardSource(memory) {
  if (memory?.processing && !memory?.thumbnailUrl) return { kind: "processing" }
  if (memory?.thumbnailUrl) return { kind: "image", url: memory.thumbnailUrl }
  if (!memory?.processing && memory?.imageUrl) return { kind: "image", url: memory.imageUrl }
  return { kind: "processing" }
}

/** Full-size viewing uses the stored original. The thumbnail is only a fallback. */
export function memoryViewSource(memory) {
  if (memory?.imageUrl) return { kind: "image", url: memory.imageUrl }
  if (memory?.thumbnailUrl) return { kind: "image", url: memory.thumbnailUrl }
  return { kind: "processing" }
}

export function putDirect(url, file, headers, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("PUT", url)
    Object.entries(headers || {}).forEach(([key, value]) => {
      if (key.toLowerCase() === "content-length") return
      xhr.setRequestHeader(key, value)
    })
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || typeof onProgress !== "function") return
      onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else reject(new Error("upload"))
    }
    xhr.onerror = () => reject(new Error("network"))
    xhr.send(file)
  })
}

export function groupMemoriesByDay(memories, days) {
  const rows = memories || []
  const ordered = [...(days || [])].sort((a, b) => (a.dayNumber || 0) - (b.dayNumber || 0))
  const groups = []
  for (const day of ordered) {
    const items = rows.filter((memory) => memory.dayId && String(memory.dayId) === String(day._id))
    if (!items.length) continue
    groups.push({
      id: String(day._id),
      dayNumber: day.dayNumber,
      label: typeof day.dayLabel === "string" ? day.dayLabel : "",
      items,
    })
  }
  const placed = new Set(groups.flatMap((group) => group.items.map((item) => item.id)))
  const loose = rows.filter((memory) => !placed.has(memory.id))
  if (loose.length) groups.push({ id: "unassigned", dayNumber: null, label: "", items: loose })
  return groups
}

/** Photos stay with the place the traveler assigned. Unassigned photos are not treated as a visit. */
export function groupMemoriesByPlace(memories, activities) {
  const rows = memories || []
  const places = []
  for (const activity of activities || []) {
    if (!activity?._id) continue
    const items = rows.filter((memory) => memory.activityId && String(memory.activityId) === String(activity._id))
    if (!items.length) continue
    places.push({
      id: String(activity._id),
      name: activity.name || "Place",
      visitStatus: activity.visitStatus === "visited" || activity.visitStatus === "skipped" ? activity.visitStatus : "planned",
      items,
    })
  }
  const placed = new Set(places.flatMap((place) => place.items.map((item) => item.id)))
  return { places, unassigned: rows.filter((memory) => !placed.has(memory.id)) }
}

export function applyVisitStatus(itinerary, activityId, status) {
  if (!itinerary) return itinerary
  return {
    ...itinerary,
    days: (itinerary.days || []).map((day) => ({
      ...day,
      activities: (day.activities || []).map((activity) =>
        String(activity._id) === String(activityId)
          ? { ...activity, visitStatus: status, visitedAt: status === "visited" ? activity.visitedAt || new Date().toISOString() : null }
          : activity,
      ),
    })),
  }
}

export function countVisitedPlaces(itinerary) {
  let visited = 0
  let planned = 0
  for (const day of itinerary?.days || []) {
    for (const activity of day.activities || []) {
      if (!activity?.name || activity.skipped) continue
      planned += 1
      if (activity.visitStatus === "visited") visited += 1
    }
  }
  return { visited, planned }
}
