import { hashPayload } from "../redisKeys.js"
import { canAddMemory } from "../memories/memoryAccess.js"

export const STORY_MEMORY_LIMIT = 50
export const STORY_QUOTA_MAX = 3
export const STORY_QUOTA_WINDOW_SECONDS = 60 * 60

const STOP = new Set(
  "a an the and or of in on to for with from at by as is was are were be been being it its this that these those your you day days trip story photo photos memory memories place places hotel hotels activity activities included include after before during around through into over near next first last then when where while about into onto per via".split(
    " ",
  ),
)

function idOf(row) {
  return String(row?.id || row?._id || "")
}

function timeOf(row) {
  const raw = row?.takenAt || row?.createdAt || 0
  const time = new Date(raw).getTime()
  return Number.isNaN(time) ? 0 : time
}

function byTime(a, b) {
  return timeOf(a) - timeOf(b) || idOf(a).localeCompare(idOf(b))
}

export function storyQuotaKey(tripId, userId) {
  return `${tripId}:${userId}`
}

export function storyAccessError(itinerary, user) {
  if (!canAddMemory(itinerary, user)) return "You cannot view this story"
  return null
}

export function cleanLine(value, max = 180) {
  if (typeof value !== "string") return ""
  const text = value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim()
  if (!text) return ""
  return text.length > max ? text.slice(0, max).trim() : text
}

export function unknownTokens(text, corpus) {
  const allowed = new Set(String(corpus || "").toLowerCase().match(/[a-z0-9]{3,}/g) || [])
  const words = String(text || "").toLowerCase().match(/[a-z][a-z']{2,}/g) || []
  return [...new Set(words.filter((word) => {
    const bare = word.replace(/'s$/, "")
    return !STOP.has(word) && !STOP.has(bare) && !allowed.has(word) && !allowed.has(bare)
  }))]
}

function keepLine(value, corpus, fallback, max, mark) {
  const text = cleanLine(value, max)
  if (!text || unknownTokens(text, corpus).length) return fallback
  mark.kept = true
  return text
}

export function travelerPhotoAlt(memory, destination = "") {
  const day = memory?.dayNumber ? `Day ${memory.dayNumber}` : ""
  const place = memory?.placeName || String(destination || "").split(",")[0].trim()
  if (day && place) return `Traveler photo from ${day} in ${place}`
  if (day) return `Traveler photo from ${day}`
  if (place) return `Traveler photo in ${place}`
  return "Traveler photo"
}

export function chooseHero(memories) {
  const list = (memories || []).filter((memory) => memory && memory.includeInStory !== false && idOf(memory))
  if (!list.length) return null
  const featured = list.find((memory) => memory.featured === true)
  if (featured) return featured
  const captioned = list.filter((memory) => String(memory.caption || "").trim()).sort(byTime)
  if (captioned.length) return captioned[0]
  const sized = [...list].sort((a, b) => (Number(b.byteSize) || 0) - (Number(a.byteSize) || 0) || byTime(a, b))
  if ((Number(sized[0].byteSize) || 0) > 0) return sized[0]
  return [...list].sort(byTime)[0]
}

function groupKey(memory) {
  if (memory.dayNumber) return `day:${memory.dayNumber}`
  if (memory.dayId) return `day:${memory.dayId}`
  return "unassigned"
}

export function storyMemories(memories) {
  const eligible = (memories || []).filter((memory) => memory && memory.includeInStory !== false && idOf(memory))
  const hero = chooseHero(eligible)
  const rest = eligible.filter((memory) => idOf(memory) !== idOf(hero))
  const groups = new Map()
  for (const memory of rest) {
    const key = groupKey(memory)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(memory)
  }
  for (const list of groups.values()) list.sort(byTime)
  const keys = [...groups.keys()].sort((a, b) => {
    if (a === "unassigned") return 1
    if (b === "unassigned") return -1
    return a.localeCompare(b, undefined, { numeric: true })
  })
  const limit = STORY_MEMORY_LIMIT - (hero ? 1 : 0)
  const picked = []
  let index = 0
  while (picked.length < limit) {
    let added = false
    for (const key of keys) {
      const item = groups.get(key)[index]
      if (!item) continue
      picked.push(item)
      added = true
      if (picked.length >= limit) break
    }
    if (!added) break
    index += 1
  }
  if (hero) picked.push(hero)
  return picked.sort(byTime)
}

function ymd(value) {
  if (!value) return ""
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toISOString().slice(0, 10)
}

function addUtcDays(isoDate, days) {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function formatRange(startIso, endIso) {
  if (!startIso) return ""
  const fmt = (iso) => {
    const date = new Date(`${iso}T00:00:00Z`)
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
  }
  if (!endIso || endIso === startIso) return fmt(startIso)
  return `${fmt(startIso)} – ${fmt(endIso)}`
}

function activityFacts(day) {
  return (day?.activities || [])
    .filter((activity) => activity && typeof activity === "object" && !activity.skipped && activity.name)
    .map((activity) => ({
      id: idOf(activity),
      name: cleanLine(activity.name, 120),
      time: cleanLine(activity.time, 40),
      location: cleanLine(activity.location, 120),
      visit: activity.visitStatus === "visited" ? "visited" : "planned",
    }))
    .filter((activity) => activity.id && activity.name)
}

function transferFacts(day) {
  return (day?.transfers || [])
    .filter((item) => item?.from && item?.to)
    .map((item) => cleanLine(`${item.from} → ${item.to}`, 160))
    .filter(Boolean)
}

export function sourceVersion(itinerary, memories) {
  const parts = [
    String(itinerary?.updatedAt || ""),
    String(itinerary?.title || ""),
    String(itinerary?.destination || ""),
    String(itinerary?.description || ""),
    String(itinerary?.startDate || ""),
    String(itinerary?.totalDays || ""),
    ...(itinerary?.days || []).map((day) =>
      [
        day.dayNumber,
        day.dayLabel || "",
        day.hotel?.name || "",
        ...(day.activities || []).map(
          (activity) => `${idOf(activity)}:${activity?.name || ""}:${activity?.skipped ? 1 : 0}:${activity?.visitStatus === "visited" ? "visited" : "planned"}`,
        ),
      ].join(","),
    ),
    ...(memories || []).map(
      (memory) =>
        `${idOf(memory)}|${memory.updatedAt || ""}|${memory.caption || ""}|${memory.includeInStory === false ? 0 : 1}|${memory.dayId || ""}|${memory.activityId || ""}`,
    ),
  ]
  return hashPayload(parts.join("\n")).slice(0, 16)
}

export function buildStoryContext(itinerary, memories) {
  const selected = storyMemories(memories)
  const hero = chooseHero(selected)
  const destination = cleanLine(itinerary?.destination, 120)
  const shortDestination = destination.split(",")[0].trim()
  const start = ymd(itinerary?.startDate)
  const totalDays = Number(itinerary?.totalDays) || (itinerary?.days || []).length || 0
  const end = start && totalDays ? addUtcDays(start, Math.max(0, totalDays - 1)) : ""
  const selectedIds = new Set(selected.map(idOf))
  const days = [...(itinerary?.days || [])]
    .filter((day) => day && day.dayNumber)
    .sort((a, b) => a.dayNumber - b.dayNumber)
    .map((day) => {
      const activities = activityFacts(day)
      const hotel = cleanLine(day.hotel?.name, 120)
      const transfers = transferFacts(day)
      const dayMemories = selected.filter((memory) => {
        if (memory.dayNumber) return Number(memory.dayNumber) === Number(day.dayNumber)
        return memory.dayId && String(memory.dayId) === String(day._id || day.id)
      })
      const factualParts = [hotel, ...activities.map((activity) => activity.name), ...transfers].filter(Boolean)
      return {
        dayNumber: Number(day.dayNumber),
        date: start ? addUtcDays(start, Number(day.dayNumber) - 1) : "",
        dayLabel: cleanLine(day.dayLabel, 120),
        hotel,
        transfers,
        activities,
        activityIds: activities.map((activity) => activity.id),
        memoryIds: dayMemories.map(idOf),
        factual: factualParts.join(" · "),
        fallbackTitle: cleanLine(day.dayLabel, 80) || `Day ${day.dayNumber}`,
        notes: dayMemories.map((memory) => cleanLine(memory.caption, 280)).filter(Boolean),
      }
    })
  const unassigned = selected.filter((memory) => !days.some((day) => day.memoryIds.includes(idOf(memory))))
  const placeNames = new Set()
  for (const day of days) {
    if (day.hotel) placeNames.add(day.hotel)
    for (const activity of day.activities) placeNames.add(activity.name)
  }
  const corpus = [
    destination,
    cleanLine(itinerary?.title, 160),
    cleanLine(itinerary?.description, 400),
    formatRange(start, end),
    ...days.flatMap((day) => [
      day.dayLabel,
      day.hotel,
      day.date,
      day.factual,
      ...day.activities.flatMap((activity) => [activity.name, activity.location, activity.time]),
      ...day.transfers,
      ...day.notes,
    ]),
    ...unassigned.map((memory) => memory.caption || ""),
  ]
    .filter(Boolean)
    .join(" ")

  const promptDays = days.map((day) => ({
    dayNumber: day.dayNumber,
    date: day.date,
    label: day.dayLabel,
    hotel: day.hotel,
    activities: day.activities.map((activity) => [activity.time, activity.name, activity.location, activity.visit].filter(Boolean).join(" ")),
    transfers: day.transfers,
    captions: day.notes,
  }))
  const prompt = JSON.stringify({
    destination,
    title: cleanLine(itinerary?.title, 160),
    dates: formatRange(start, end),
    description: cleanLine(itinerary?.description, 400),
    days: promptDays,
    otherCaptions: unassigned.map((memory) => cleanLine(memory.caption, 280)).filter(Boolean),
  })

  return {
    version: sourceVersion(itinerary, memories),
    destination,
    shortDestination,
    title: cleanLine(itinerary?.title, 160),
    tripNote: cleanLine(itinerary?.description, 400),
    dateLabel: formatRange(start, end),
    days,
    memories: selected,
    heroId: hero ? idOf(hero) : "",
    counts: {
      memories: (memories || []).filter((memory) => memory?.includeInStory !== false && idOf(memory)).length,
      shown: selected.length,
      days: days.length,
      places: placeNames.size,
    },
    corpus,
    prompt,
    fallbackTitle: shortDestination ? `Your ${shortDestination} story` : "Your trip story",
    fallbackClosing: "",
    selectedIds,
  }
}

export function applyNarrative(context, draft) {
  const mark = { kept: false }
  const corpus = context.corpus
  const proposed = new Map(
    (Array.isArray(draft?.days) ? draft.days : [])
      .map((day) => [Number(day?.dayNumber), day])
      .filter(([dayNumber]) => Number.isInteger(dayNumber)),
  )
  const days = context.days.map((day) => {
    const source = proposed.get(day.dayNumber)
    const hasMemories = day.memoryIds.length > 0
    return {
      dayNumber: day.dayNumber,
      title: hasMemories ? keepLine(source?.title, corpus, day.fallbackTitle, 80, mark) : day.fallbackTitle,
      summary: hasMemories ? keepLine(source?.summary, corpus, day.factual, 220, mark) : day.factual,
      memoryIds: day.memoryIds,
      activityIds: day.activityIds,
    }
  })
  return {
    title: keepLine(draft?.title, corpus, context.fallbackTitle, 80, mark),
    subtitle: keepLine(draft?.subtitle, corpus, "", 180, mark),
    closing: keepLine(draft?.closing, corpus, context.fallbackClosing, 180, mark),
    heroMemoryId: context.heroId,
    days,
    aiKept: mark.kept,
  }
}

const STORY_SYSTEM = `You edit language for a personal trip recap. Return ONLY JSON with this shape:
{"title":"","subtitle":"","closing":"","days":[{"dayNumber":1,"title":"","summary":""}]}
Rules:
- Use only facts present in the user JSON. Do not add places, activities, people, emotions, weather, dates, costs, bookings, or events.
- A place was visited only when its fact says visited. Never describe a planned place as visited.
- Do not invent words that are not already in the facts, aside from short function words.
- If a day has no captions, return an empty summary for that day.
- Never choose photographs or return ids.
- No markdown.`

export function storySystemPrompt() {
  return STORY_SYSTEM
}

export function presentStory({ narrative, context, memories, kind, generated, stale, currentVersion, userTitle, userSubtitle, omittedDayNumbers, generationCount }) {
  const byId = new Map((memories || []).map((memory) => [idOf(memory), memory]))
  const omitted = new Set((omittedDayNumbers || []).map(Number))
  const days = (narrative?.days || [])
    .filter((day) => !omitted.has(Number(day.dayNumber)))
    .map((day) => {
      const source = context.days.find((item) => item.dayNumber === day.dayNumber)
      const photos = (day.memoryIds || [])
        .map((id) => byId.get(String(id)))
        .filter((memory) => memory && memory.includeInStory !== false)
        .map((memory) => ({
          ...memory,
          alt: travelerPhotoAlt(memory, context.destination),
        }))
      return {
        dayNumber: day.dayNumber,
        date: source?.date || "",
        title: cleanLine(day.title, 80) || source?.fallbackTitle || `Day ${day.dayNumber}`,
        summary: cleanLine(day.summary, 220),
        factual: source?.factual || "",
        subtle: photos.length === 0,
        hotel: source?.hotel || "",
        transfers: source?.transfers || [],
        activities: (source?.activities || []).filter((activity) => (day.activityIds || []).includes(activity.id)),
        memories: photos,
        notes: photos.map((memory) => memory.caption).filter(Boolean),
      }
    })
  const placed = new Set(days.flatMap((day) => day.memories.map((memory) => memory.id)))
  const loose = (context.memories || [])
    .filter((memory) => !placed.has(idOf(memory)) && byId.has(idOf(memory)) && memory.includeInStory !== false)
    .map((memory) => ({ ...byId.get(idOf(memory)), alt: travelerPhotoAlt(memory, context.destination) }))
  const shown = [...days.flatMap((day) => day.memories), ...loose]
  let hero = byId.get(String(narrative?.heroMemoryId || ""))
  if (!hero || hero.includeInStory === false || !shown.some((memory) => memory.id === idOf(hero))) {
    hero = shown[0] || null
  }
  if (hero) hero = { ...hero, alt: travelerPhotoAlt(hero, context.destination) }
  const placeCount = new Set(days.flatMap((day) => [day.hotel, ...day.activities.map((activity) => activity.name)].filter(Boolean))).size
  return {
    status: "ready",
    currentVersion,
    stale: Boolean(stale),
    story: {
      kind: kind === "ai" ? "ai" : "recap",
      generated: Boolean(generated),
      generationCount: Number(generationCount) || 0,
      label: kind === "ai" ? "AI travel story" : "Trip recap",
      disclosure: kind === "ai" ? "Created with AI from your trip itinerary and memories." : "",
      title: cleanLine(userTitle, 80) || narrative?.title || context.fallbackTitle,
      subtitle: cleanLine(userSubtitle, 180) || narrative?.subtitle || "",
      closing: narrative?.closing || "",
      destination: context.destination,
      dateLabel: context.dateLabel,
      tripNote: context.tripNote,
      hero,
      counts: {
        memories: context.counts.memories,
        days: context.counts.days,
        places: placeCount,
      },
      days,
      loose,
      omittedDayNumbers: [...omitted],
    },
  }
}
