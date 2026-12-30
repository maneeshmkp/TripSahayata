import mongoose from "mongoose"
import TripMemory from "../../models/TripMemory.js"
import TripStory from "../../models/TripStory.js"
import logger from "../../logger/index.js"
import { getRedis, isRedisReady } from "../../config/redis.js"
import { findItineraryDocument, canViewItineraryInBrowse } from "../../utils/itineraryVisibility.js"
import { getTenantContext } from "../../utils/tenantScope.js"
import { cacheGet, cacheSet } from "../cacheService.js"
import { RedisKeys, TTL } from "../redisKeys.js"
import { llmChatJson } from "../aiService.js"
import { memoryListFilter } from "../memories/memoryAccess.js"
import { toPublicMemory } from "../memories/memoryService.js"
import {
  STORY_QUOTA_MAX,
  STORY_QUOTA_WINDOW_SECONDS,
  applyNarrative,
  buildStoryContext,
  cleanLine,
  presentStory,
  storyAccessError,
  storyQuotaKey,
  storySystemPrompt,
} from "./storyFacts.js"

const log = logger.child({ domain: "story" })

function statusError(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function userIdOf(user) {
  return user?._id || user?.id || null
}

async function loadReadableTrip(tripId, user) {
  const found = await findItineraryDocument(tripId, (query) =>
    query.populate({ path: "days", populate: { path: "activities" } }),
  )
  if (found.status === "invalid") throw statusError("Invalid trip id", 400)
  if (found.status !== "found") throw statusError("Trip not found", 404)
  const tenantId = getTenantContext()?.tenantId ?? null
  if (!canViewItineraryInBrowse(found.itinerary, user, tenantId)) throw statusError("Trip not found", 404)
  const denied = storyAccessError(found.itinerary, user)
  if (denied) throw statusError(denied, 403)
  return found.itinerary
}

async function loadMemories(itinerary, userId) {
  const rows = await TripMemory.find({ tripId: itinerary._id, ...memoryListFilter(itinerary, userId) })
    .sort({ createdAt: 1, _id: 1 })
    .limit(200)
  return Promise.all(rows.map((row) => toPublicMemory(row, itinerary)))
}

function narrativeFromDoc(doc) {
  return {
    title: doc.title,
    subtitle: doc.subtitle,
    closing: doc.closing,
    heroMemoryId: doc.heroMemoryId ? String(doc.heroMemoryId) : "",
    days: (doc.days || []).map((day) => ({
      dayNumber: day.dayNumber,
      title: day.title,
      summary: day.summary,
      memoryIds: (day.memoryIds || []).map(String),
      activityIds: (day.activityIds || []).map(String),
    })),
  }
}

function cacheKey(tripId, version) {
  return RedisKeys.tripStory(tripId, version)
}

async function readCached(tripId, version) {
  return cacheGet(cacheKey(tripId, version))
}

async function writeCached(tripId, version, narrative) {
  await cacheSet(cacheKey(tripId, version), narrative, TTL.TRIP_STORY)
}

async function consumeQuota(tripId, userId) {
  try {
    const redis = await getRedis()
    if (!redis || !isRedisReady()) return
    const key = RedisKeys.rateLimit("story", storyQuotaKey(tripId, userId))
    const count = await redis.incr(key)
    if (count === 1) await redis.expire(key, STORY_QUOTA_WINDOW_SECONDS)
    if (count > STORY_QUOTA_MAX) {
      throw statusError("You can refresh this story a few times each hour.", 429)
    }
  } catch (err) {
    if (err.statusCode) throw err
  }
}

function emptyPayload(version) {
  return { status: "empty", currentVersion: version, stale: false, story: null }
}

function responseFrom(doc, context, memories, { generated, stale }) {
  const narrative = doc ? narrativeFromDoc(doc) : applyNarrative(context, null)
  const kind = doc?.kind === "ai" ? "ai" : "recap"
  return presentStory({
    narrative,
    context,
    memories,
    kind,
    generated: doc ? generated : false,
    stale,
    currentVersion: context.version,
    userTitle: doc?.userTitle || "",
    userSubtitle: doc?.userSubtitle || "",
    omittedDayNumbers: doc?.omittedDayNumbers || [],
    generationCount: doc?.generationCount || 0,
  })
}

export async function readTripStory(user, tripId) {
  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  const memories = await loadMemories(itinerary, userId)
  const context = buildStoryContext(itinerary, memories)
  if (!context.memories.length && !context.counts.memories) return emptyPayload(context.version)
  if (!context.counts.memories) return emptyPayload(context.version)
  const saved = await TripStory.findOne({ tripId: itinerary._id })
  if (!saved) return responseFrom(null, context, memories, { generated: false, stale: false })
  const stale = saved.sourceVersion !== context.version
  if (!stale) {
    const cached = await readCached(String(itinerary._id), context.version)
    if (cached?.title) {
      saved.title = cached.title
      saved.subtitle = cached.subtitle
      saved.closing = cached.closing
      saved.heroMemoryId = cached.heroMemoryId
      saved.days = cached.days
      saved.kind = cached.kind || saved.kind
    }
  }
  return responseFrom(saved, context, memories, { generated: true, stale })
}

async function generateNarrative(context, tripId) {
  const started = Date.now()
  log.info("story generation requested", { tripId: String(tripId) })
  try {
    const result = await llmChatJson({
      system: storySystemPrompt(),
      user: context.prompt,
      cache: false,
    })
    const elapsed = Date.now() - started
    if (result?.demo || !result?.parsed) {
      log.info("story generation fallback", { tripId: String(tripId), provider: "none", ms: elapsed })
      return { narrative: applyNarrative(context, null), kind: "recap", provider: "" }
    }
    const narrative = applyNarrative(context, result.parsed)
    const kind = narrative.aiKept ? "ai" : "recap"
    log.info("story generation succeeded", {
      tripId: String(tripId),
      provider: result.provider || "",
      kind,
      ms: elapsed,
    })
    return { narrative, kind, provider: result.provider || "" }
  } catch (err) {
    log.warn("story generation failed", { tripId: String(tripId), message: String(err?.message || "failed").slice(0, 120), ms: Date.now() - started })
    return { narrative: applyNarrative(context, null), kind: "recap", provider: "" }
  }
}

export async function generateTripStory(user, tripId) {
  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  const memories = await loadMemories(itinerary, userId)
  const context = buildStoryContext(itinerary, memories)
  if (!context.counts.memories) throw statusError("Your story starts with a memory.", 400)
  await consumeQuota(String(itinerary._id), userId)
  const { narrative, kind, provider } = await generateNarrative(context, itinerary._id)
  const existing = await TripStory.findOne({ tripId: itinerary._id })
  const doc = existing || new TripStory({ tripId: itinerary._id, sourceVersion: context.version })
  doc.sourceVersion = context.version
  doc.kind = kind
  doc.title = narrative.title
  doc.subtitle = narrative.subtitle
  doc.closing = narrative.closing
  doc.heroMemoryId = narrative.heroMemoryId && mongoose.Types.ObjectId.isValid(narrative.heroMemoryId) ? narrative.heroMemoryId : null
  doc.days = narrative.days.map((day) => ({
    dayNumber: day.dayNumber,
    title: day.title,
    summary: day.summary,
    memoryIds: day.memoryIds.filter((id) => mongoose.Types.ObjectId.isValid(id)),
    activityIds: day.activityIds.filter((id) => mongoose.Types.ObjectId.isValid(id)),
  }))
  doc.provider = provider
  doc.generationCount = (doc.generationCount || 0) + 1
  doc.omittedDayNumbers = (doc.omittedDayNumbers || []).filter((dayNumber) => context.days.some((day) => day.dayNumber === dayNumber))
  await doc.save()
  await writeCached(String(itinerary._id), context.version, {
    title: doc.title,
    subtitle: doc.subtitle,
    closing: doc.closing,
    heroMemoryId: doc.heroMemoryId ? String(doc.heroMemoryId) : "",
    days: narrative.days,
    kind: doc.kind,
  })
  log.info("story stored", { tripId: String(itinerary._id), kind, generationCount: doc.generationCount, provider })
  if (kind === "ai") {
    import("../notifications/notificationService.js")
      .then(({ createNotification }) =>
        createNotification({
          userId,
          tripId: itinerary._id,
          type: "STORY_READY",
          title: "Your trip story is ready",
          message: context.shortDestination
            ? `Your ${context.shortDestination} story was created with AI from your itinerary and memories.`
            : "Your trip story was created with AI from your itinerary and memories.",
          actionUrl: `/itineraries/${itinerary._id}#story`,
          sendEmail: true,
          metadata: { dedupKey: `story:${itinerary._id}:${context.version}`, tripTitle: itinerary.title },
        }),
      )
      .catch(() => null)
  }
  return responseFrom(doc, context, memories, { generated: true, stale: false })
}

export async function updateTripStory(user, tripId, body = {}) {
  const userId = userIdOf(user)
  const itinerary = await loadReadableTrip(tripId, user)
  const memories = await loadMemories(itinerary, userId)
  const context = buildStoryContext(itinerary, memories)
  if (!context.counts.memories) throw statusError("Your story starts with a memory.", 400)
  let doc = await TripStory.findOne({ tripId: itinerary._id })
  if (!doc) {
    const narrative = applyNarrative(context, null)
    doc = new TripStory({
      tripId: itinerary._id,
      sourceVersion: context.version,
      kind: "recap",
      title: narrative.title,
      subtitle: narrative.subtitle,
      closing: narrative.closing,
      heroMemoryId: narrative.heroMemoryId || null,
      days: narrative.days,
    })
  }
  if ("title" in body) doc.userTitle = cleanLine(body.title, 80)
  if ("subtitle" in body) doc.userSubtitle = cleanLine(body.subtitle, 180)
  const known = new Set(context.days.map((day) => day.dayNumber))
  const omitted = new Set(doc.omittedDayNumbers || [])
  if (body.omitDay != null) {
    const dayNumber = Number(body.omitDay)
    if (!known.has(dayNumber)) throw statusError("That day is not part of this trip.", 400)
    omitted.add(dayNumber)
  }
  if (body.restoreDay != null) omitted.delete(Number(body.restoreDay))
  doc.omittedDayNumbers = [...omitted]
  await doc.save()
  return responseFrom(doc, context, memories, {
    generated: true,
    stale: doc.sourceVersion !== context.version,
  })
}
