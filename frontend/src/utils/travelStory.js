/**
 * Homepage travel-story view model.
 * Images are shown only when the source marks them as belonging to that destination.
 * This module never invents a caption, a quote, a date, a hotel, or a user photo.
 * memoryPreview is used only when a signed-in traveler has a real photo on the selected day.
 */

const LOCAL_ART = /\/fallbacks\/|default-travel\.svg|picsum\.photos/i

export function tripOwnerId(trip) {
  return trip?.ownerId?._id || trip?.ownerId || null
}

export function ownedTrips(rows, userId) {
  if (!userId) return []
  return (rows || []).filter((trip) => {
    const owner = tripOwnerId(trip)
    return owner && String(owner) === String(userId)
  })
}

function padDay(n) {
  return String(n).padStart(2, "0")
}

function dayDate(startDate, dayNumber) {
  if (!startDate || !dayNumber) return null
  const date = new Date(startDate)
  if (Number.isNaN(date.getTime())) return null
  date.setDate(date.getDate() + (dayNumber - 1))
  return date.toISOString()
}

export function verifiedStoryImage(cover) {
  const url = cover?.url
  if (!url || cover.associated !== true) return null
  if (LOCAL_ART.test(url)) return null
  const alt = String(cover.alt || "").trim()
  if (!alt) return null
  return { url, alt, kind: "destination" }
}

export function normalizeMemories(rows) {
  return (rows || [])
    .map((row) => {
      const full = typeof row?.imageUrl === "string" ? row.imageUrl : ""
      const thumb = typeof row?.thumbnailUrl === "string" ? row.thumbnailUrl : ""
      const url = full || thumb
      if (!url) return null
      const caption = typeof row.caption === "string" ? row.caption.trim() : ""
      const place = typeof row.placeName === "string" ? row.placeName.trim() : ""
      return {
        id: String(row.id || ""),
        url,
        thumbUrl: thumb || url,
        alt: caption || place || "Trip memory",
        caption,
        place,
        dayNumber: row.dayNumber || null,
        dayLabel: typeof row.dayLabel === "string" ? row.dayLabel : "",
      }
    })
    .filter(Boolean)
}

export function storyMemoryForDay(story, dayNumber) {
  if (!story || dayNumber == null) return null
  return (story.memories || []).find((memory) => memory.dayNumber === dayNumber) || null
}

/** Every photo the traveler attached to this day. Other days are not included. */
export function memoriesForDay(story, dayNumber) {
  if (!story || dayNumber == null) return []
  return (story.memories || []).filter((memory) => memory.dayNumber === dayNumber)
}

/** Photos for the selected day. A trip whose photos are not on a day still shows those photos. */
export function photosForStoryDay(story, dayNumber) {
  const onDay = memoriesForDay(story, dayNumber)
  if (onDay.length) return onDay
  const dated = (story?.memories || []).some((memory) => memory.dayNumber)
  if (dated) return []
  return story?.memories || []
}

export const JOURNEY_STORY_LIMIT = 6

/** Every trip returned for this traveler, in API order. */
export function journeyCardsForGrid(cards) {
  return (cards || []).filter((card) => card?.id)
}

/** Trips the traveler has photographed, each ready for its own story. */
export function photographedJourneys(cards) {
  return (cards || []).filter((card) => card?.id && (card.memoryCount || 0) > 0).slice(0, JOURNEY_STORY_LIMIT)
}

/** Planned trips that are not already shown as a photographed story. */
export function plannedJourneys(cards) {
  const shown = new Set(photographedJourneys(cards).map((card) => card.id))
  return (cards || []).filter((card) => card?.id && !shown.has(card.id))
}

/**
 * A journey card from GET /itineraries/journeys plus this traveler's photos.
 * Catalog trips the traveler photographed are included even when they do not own the trip record.
 */
export function storyFromJourney(card, memoryRows = []) {
  const id = card?.id || card?.tripId
  if (!id) return null
  const days = (card.days || [])
    .filter((day) => day?.dayNumber)
    .slice()
    .sort((a, b) => a.dayNumber - b.dayNumber)
    .map((day) => ({
      dayNumber: day.dayNumber,
      label: padDay(day.dayNumber),
      dayLabel: typeof day.dayLabel === "string" ? day.dayLabel : "",
      place: "",
      hotel: day.hotel || "",
      activityCount: day.activityCount || 0,
      date: day.date || null,
    }))
  return {
    tripId: String(id),
    title: card.title || "",
    destination: card.destination || "",
    image: null,
    coverImage: card.coverImage?.url ? card.coverImage : null,
    highlights: card.highlights || [],
    tags: card.tags || [],
    memories: normalizeMemories(memoryRows),
    memoryCount: Number(card.memoryCount) || 0,
    visitedCount: card.visitedCount || 0,
    userPhotos: [],
    days,
  }
}

/** A real photo for the homepage. Prefer the selected day, then a photo that is not tied to another day. */
export function storyLeadMemory(story, dayNumber) {
  return storyMemoryForDay(story, dayNumber) || (story?.memories || []).find((memory) => !memory.dayNumber) || null
}

export function storyFromItinerary(itinerary, userId, memoryRows = []) {
  if (!itinerary) return null
  const owner = tripOwnerId(itinerary)
  if (!userId || !owner || String(owner) !== String(userId)) return null
  const id = itinerary._id || itinerary.id
  if (!id) return null

  const days = (itinerary.days || [])
    .filter((day) => day?.dayNumber)
    .slice()
    .sort((a, b) => a.dayNumber - b.dayNumber)
    .map((day) => {
      const activities = (day.activities || []).filter((activity) => activity?.name && !activity.skipped)
      const dayLabel = typeof day.dayLabel === "string" ? day.dayLabel.trim() : ""
      return {
        dayNumber: day.dayNumber,
        label: padDay(day.dayNumber),
        dayLabel,
        place: activities[0]?.name || "",
        hotel: day.hotel?.name || "",
        activityCount: activities.length,
        date: dayDate(itinerary.startDate, day.dayNumber),
      }
    })

  return {
    tripId: String(id),
    title: itinerary.title || "",
    destination: itinerary.destination || "",
    image: verifiedStoryImage(itinerary.coverImage),
    memories: normalizeMemories(memoryRows),
    visitedCount: (itinerary.days || []).reduce(
      (sum, day) => sum + (day.activities || []).filter((activity) => activity?.visitStatus === "visited" && !activity.skipped).length,
      0,
    ),
    userPhotos: [],
    days,
  }
}

function displayTitle(dest) {
  const destination = String(dest?.destination || "")
  const title = String(dest?.title || "").trim()
  const tokens = destination
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4)
  if (title && tokens.some((token) => title.toLowerCase().includes(token))) return title
  return destination
}

function highlightLines(highlights) {
  return (highlights || [])
    .filter((item) => typeof item === "string" && item.trim() && item.trim().length <= 80)
    .map((item) => item.trim())
    .slice(0, 3)
}

function placeKey(destination) {
  return String(destination || "").split(",")[0].trim().toLowerCase()
}

export function editorialStops(destinations, limit = 4) {
  const rows = (destinations || []).filter((dest) => dest?.destination)
  const ranked = rows
    .map((dest) => ({ dest, image: verifiedStoryImage(dest.coverImage) }))
    .sort((a, b) => Number(Boolean(b.image)) - Number(Boolean(a.image)))
  const seen = new Set()
  const unique = []
  for (const row of ranked) {
    const key = placeKey(row.dest.destination)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(row)
    if (unique.length >= limit) break
  }

  return unique.map(({ dest, image }) => ({
    id: String(dest.destination),
    destination: dest.destination,
    title: displayTitle(dest),
    nightsMin: dest.nightRange?.min ?? null,
    nightsMax: dest.nightRange?.max ?? null,
    count: Number(dest.itineraryCount) || 0,
    highlights: highlightLines(dest.highlights),
    image,
  }))
}

export function storyPreviewMode({ isAuthenticated, story, stops }) {
  if (story?.tripId) return "tripPreview"
  if (!isAuthenticated && stops?.length) return "destinationPreview"
  return "empty"
}
