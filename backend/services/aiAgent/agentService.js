import Booking from "../../models/Booking.js"
import { canEditItinerary } from "../../utils/itineraryAccess.js"
import { findItineraryDocument, resolveAgentTripAccess } from "../../utils/itineraryVisibility.js"
import { getTenantContext } from "../../utils/tenantScope.js"
import { loadExpenseSummary } from "../copilot/copilotContext.js"
import { applyItineraryMutation } from "../copilot/itineraryMutations.js"
import { getWeatherForDate } from "../weatherService.js"
import { searchActivities, searchHotels, searchPlaces } from "../discovery/discoveryService.js"
import {
  activityOperations,
  assessForecast,
  bookingReplacement,
  collectAlternatives,
  expenseWarning,
  hotelStayOperations,
  tripActivity,
  tripHotel,
} from "./alternativeSearch.js"
import { compactTripContext } from "./tripContext.js"
import { parseAgentIntent, nextConversationState } from "./agentIntent.js"
import { answerTravelQuestion, continuesTravel } from "../copilot/copilotTravelActions.js"
import { answerGuideQuestion, guideAgentTurn } from "../knowledge/guideAnswer.js"
import { selectAlternativeTool } from "./agentToolCall.js"
import { compactCandidateSet, loadCandidateContext, recentOptionsSummary, saveCandidateContext } from "./candidateContext.js"
import {
  CANDIDATE_COPY,
  ambiguousNameCopy,
  applyClientSelection,
  buildFollowUpResult,
  decideFollowUp,
  decideModelFollowUp,
  invalidPositionCopy,
  isCandidateFollowUp,
} from "./candidateFollowUp.js"
import { hotelTargetForDays, readHotelStays, selectCheaperHotelDays } from "./hotelStays.js"
import { planAgentChange } from "./agentPlanner.js"
import { signPreview, verifyPreview } from "./agentPreview.js"
import { claimPreviewNonce } from "./previewClaim.js"
import { recordAiMetric, recordDomainEvent } from "../monitoring/metricsStore.js"
import { describeTravelNow, getTravelMode, travelModeAiContext } from "../trips/travelMode/travelModeService.js"

function fail(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

async function loadViewableTrip(userId, tripId) {
  const found = await findItineraryDocument(tripId, (query) =>
    query.populate({ path: "days", populate: { path: "activities" } }),
  )
  const access = resolveAgentTripAccess(found, { _id: userId }, getTenantContext()?.tenantId)
  if (access.statusCode !== 200) throw fail(access.message, access.statusCode)
  return access.itinerary
}

async function loadEditableTrip(userId, tripId) {
  const itinerary = await loadViewableTrip(userId, tripId)
  if (!canEditItinerary(itinerary, userId)) throw fail("Not authorized for this trip", 403)
  return itinerary
}

function describeItinerary(context) {
  const lines = (context.days || []).map((day) => {
    const names = (day.activities || []).map((activity) => `${activity.time || "—"} ${activity.name}`).join(", ")
    return `Day ${day.dayNumber}: ${names || "No activities"}`
  })
  return lines.join("\n") || "This trip has no activities yet."
}

export function describePlannedHotel(context) {
  return readHotelStays(context).reply
}

export function describeDestination(context) {
  const destination = context?.trip?.destination
  if (!destination) return "This trip doesn't have a destination yet."
  return `This trip is to ${destination}.`
}

export function describeUnplannedHotelSearch({ destination, startDate, totalDays, items = [], warning = "" }) {
  const when = startDate ? ` Trip dates start ${String(startDate).slice(0, 10)}${totalDays ? `, ${totalDays} days` : ""}.` : ""
  const rows = items.slice(0, 3).map((item) => {
    if (item?.price == null || item.price === "") return `${item.name}: provider price not returned`
    return `${item.name}: ${item.currency || ""} ${item.price}`.replace(/\s+/g, " ").trim()
  })
  const found = rows.length
    ? `Provider results for ${destination}: ${rows.join("; ")}.`
    : warning || "The provider did not return hotels."
  return `This trip doesn't have a planned hotel yet, so I can't compare a cheaper stay.${when} ${found} Nothing was added to the trip.`
}

function describeBudget(context) {
  const planned = (context.days || []).reduce(
    (sum, day) => sum + (day.activities || []).reduce((inner, activity) => inner + (Number(activity.cost) || 0), 0),
    0,
  )
  const spent = context.expenses?.total
  const max = context.trip?.budget?.max
  const currency = context.trip?.budget?.currency || context.expenses?.currency || ""
  const parts = []
  if (max != null && max !== "") parts.push(`Trip budget: ${max} ${currency}`.trim())
  else parts.push("This trip doesn't have a budget maximum saved.")
  parts.push(`Planned activity cost: ${planned} ${currency}`.trim())
  if (spent == null) parts.push("Actual expenses are not loaded.")
  else parts.push(`Spent: ${spent} ${currency}`.trim())
  if (max != null && spent != null) {
    parts.push(spent > max ? "You are over the trip budget." : "You are within the trip budget.")
  }
  parts.push("Planned costs and money already spent are kept separate.")
  return parts.join(" ")
}

function withTokens(userId, tripId, current, rows, operationsFor) {
  return rows.map((candidate) => ({
    name: candidate.name,
    price: candidate.price,
    currency: candidate.currency,
    rating: candidate.rating ?? null,
    distanceKm: candidate.distanceKm ?? null,
    reasons: candidate.reasons || [],
    preview: operationsFor
      ? {
          token: signPreview({ userId: String(userId), tripId: String(tripId), operations: operationsFor(candidate) }),
          current: [],
          proposed: [{ title: candidate.name, time: "", cost: candidate.price }],
          changes: [{ type: "replace", summary: `Replace with ${candidate.name}` }],
          cost: candidate.price == null ? null : { before: current?.price ?? null, after: candidate.price, currency: candidate.currency, difference: candidate.priceDifference ?? null },
        }
      : null,
  }))
}

async function openCandidateRedis() {
  try {
    const { getRedis, isRedisReady } = await import("../../config/redis.js")
    if (!isRedisReady()) return null
    return await getRedis()
  } catch {
    return null
  }
}

function followUpText(decision) {
  if (decision.type === "expired") return CANDIDATE_COPY.expired
  if (decision.type === "invalid") return invalidPositionCopy(decision.count)
  if (decision.type === "ambiguous") return ambiguousNameCopy(decision.names)
  if (decision.type === "unclear") return CANDIDATE_COPY.unclear
  if (decision.type === "missing_price") return "The provider did not return comparable prices for those options."
  if (decision.type === "missing") return CANDIDATE_COPY.missing
  return CANDIDATE_COPY.unavailable
}

function followUpConversation(agentState) {
  return nextConversationState(agentState, { name: "select_candidate", dayNumber: agentState?.dayNumber || null })
}

async function rememberFollowUp(set, candidate, redis) {
  if (!redis) return
  await saveCandidateContext({ ...set, selectedPosition: candidate.position }, redis, { preserveExpiry: true })
}

async function completeFollowUp({ userId, itinerary, context, bookings, expenses, decision, redis }) {
  const hotel = decision.set.targetType === "hotel"
  const live = hotel ? tripHotel(context, decision.set.dayNumber) : tripActivity(context, decision.set.dayNumber)
  const lock = bookingReplacement(context.bookings || bookings, hotel ? "hotel" : "activity")
  const warning = expenseWarning(expenses, live?.name || decision.set.current?.name)
  const result = buildFollowUpResult({
    set: decision.set,
    candidate: decision.candidate,
    action: decision.action,
    live,
    lock,
    warning,
    userId,
    tripId: itinerary._id,
  })
  await rememberFollowUp(decision.set, decision.candidate, redis)
  if (decision.action === "preview" && result.preview?.token) recordAiMetric("candidateMutationPreview")
  else if (decision.action === "select") recordAiMetric("candidateSelection")
  else recordAiMetric("candidateResolved")
  return result
}

function unansweredFollowUp(decision, agentState) {
  if (decision.type === "expired") recordAiMetric("candidateExpired")
  else recordAiMetric("candidateResolutionFailed")
  return {
    handled: true,
    reply: followUpText(decision),
    tool: "selectCandidate",
    conversation: followUpConversation(agentState),
  }
}

async function suggestAlternatives({ userId, itinerary, context, intent, expenses, redis }) {
  recordAiMetric("alternatives")
  const conversation = { dayNumber: intent.dayNumber || context.days?.[0]?.dayNumber || null, lastIntent: intent.name }
  const remember = async (rows) => {
    if (!rows?.length) return
    const packed = compactCandidateSet({
      userId,
      tripId: itinerary._id,
      targetType: hotel ? "hotel" : "activity",
      dayNumber: current?.dayNumber || intent.dayNumber,
      dayNumbers: current?.dayNumbers,
      current: current || { name: "", price: null },
      candidates: rows,
    })
    const saved = await saveCandidateContext(packed, redis)
    if (!saved.stored) return
    recordAiMetric("candidateContextCreated")
    conversation.candidateSetId = packed.candidateSetId
  }
  if (intent.name === "find_cheaper_flight") {
    const lock = bookingReplacement(context.bookings, "flight")
    if (!lock.allowed) {
      return { handled: true, reply: `This flight has a ${lock.status} booking, so I haven't changed it.`, tool: "findCheaperAlternative", conversation }
    }
    return { handled: true, reply: "I haven't replaced a flight. A planned flight can only change through a preview, and I did not receive a provider price for a replacement.", tool: "findCheaperAlternative", conversation }
  }

  const hotel = intent.name === "find_cheaper_hotel"
  const weather = intent.name === "find_weather_alternative"
  const similar = intent.name === "find_similar"
  let forecastNote = ""
  if (weather) {
    let forecast = null
    try {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      forecast = await getWeatherForDate(context.trip.destination, tomorrow.toISOString().slice(0, 10))
    } catch {
      forecast = null
    }
    const assessed = assessForecast(forecast)
    if (!assessed.usable) return { handled: true, reply: assessed.message, tool: "findWeatherAlternative", conversation }
    forecastNote = assessed.condition ? `Forecast: ${assessed.condition}. ` : ""
  }

  let current = hotel ? null : tripActivity(context, intent.dayNumber, { outdoorOnly: weather })
  if (hotel) {
    const target = selectCheaperHotelDays(context, intent.dayNumber, intent.dayEnd)
    if (target.kind === "missing" || target.kind === "ambiguous") {
      return { handled: true, reply: target.reply, tool: "findCheaperAlternative", conversation }
    }
    if (target.kind === "stay") {
      const planned = tripHotel(context, target.anchorDay)
      current = planned ? { ...planned, dayNumbers: target.dayNumbers } : null
    }
  }
  if (!current && hotel) {
    const destination = context.trip?.destination
    if (!destination) {
      return {
        handled: true,
        reply: "This trip doesn't have a planned hotel or a destination yet, so I haven't searched.",
        tool: "findCheaperAlternative",
        conversation,
      }
    }
    let items = []
    let warning = ""
    try {
      const result = await searchHotels({ q: destination, currency: context.trip?.budget?.currency || "INR", limit: 5 })
      items = (result?.items || []).filter((item) => item?.name).slice(0, 3)
      warning = result?.warning || ""
    } catch {
      recordAiMetric("toolFailures")
      warning = "Discovery is unavailable, so I haven't changed the itinerary."
    }
    return {
      handled: true,
      reply: describeUnplannedHotelSearch({
        destination,
        startDate: context.trip?.startDate,
        totalDays: context.trip?.totalDays,
        items,
        warning,
      }),
      tool: "findCheaperAlternative",
      conversation,
      alternatives: {
        current: null,
        candidates: items.map((item) => ({
          name: item.name,
          price: item.price ?? null,
          currency: item.currency || null,
          rating: item.rating ?? null,
          reasons: ["Provider result for the trip destination. Not a cheaper comparison, because no hotel is planned."],
          preview: null,
        })),
      },
    }
  }
  if (!current) {
    return {
      handled: true,
      reply: weather
        ? "I couldn't find an outdoor activity with a known category, so I haven't changed the itinerary."
        : "I couldn't find that item on the trip.",
      tool: weather ? "findWeatherAlternative" : "findSimilarAlternative",
      conversation,
    }
  }

  const lock = bookingReplacement(context.bookings, hotel ? "hotel" : "activity")
  const destination = context.trip.destination
  const collected = await collectAlternatives({
    current,
    mode: hotel || intent.name === "find_cheaper_activity" ? "cheaper" : weather ? "weather" : "similar",
    search: () => (hotel ? searchHotels({ q: destination, currency: current.currency || "USD", limit: 10 }) : searchActivities({ q: destination, currency: current.currency || "USD", limit: 10 })),
  })
  recordAiMetric("toolCalls")
  if (collected.reason === "timeout" || collected.reason === "unavailable") recordAiMetric("toolFailures")
  const tool = weather ? "findWeatherAlternative" : similar ? "findSimilarAlternative" : "findCheaperAlternative"
  if (!collected.candidates.length) {
    return { handled: true, reply: `${forecastNote}${collected.message}`, tool, conversation, alternatives: { current, candidates: [] } }
  }
  if (!lock.allowed) {
    await remember(collected.candidates)
    return {
      handled: true,
      reply: `This ${hotel ? "hotel" : "item"} has a ${lock.status} booking, so I haven't changed it. These are provider results only.`,
      tool: "findCheaperAlternative",
      conversation,
      alternatives: { current, candidates: withTokens(userId, itinerary._id, current, collected.candidates, null), locked: true },
    }
  }
  const warning = expenseWarning(expenses, current.name)
  const operationsFor = hotel
    ? (candidate) => hotelStayOperations(current.dayNumbers || [current.dayNumber], candidate)
    : (candidate) => activityOperations(current, candidate)
  recordAiMetric("previewCreated")
  await remember(collected.candidates)
  return {
    handled: true,
    reply: `${forecastNote}${collected.message}${warning ? ` ${warning}` : ""}${lock.needsConfirmation ? " Applying a pending booking change still needs your confirmation." : ""}`,
    tool,
    conversation,
    alternatives: {
      current,
      warning,
      candidates: withTokens(userId, itinerary._id, current, collected.candidates, operationsFor),
    },
  }
}

async function loadTripBundle(userId, tripId) {
  const itinerary = await loadViewableTrip(userId, tripId)
  const [bookings, expenses] = await Promise.all([
    Booking.find({ userId, tripId: itinerary._id }).select("status bookingType locationName provider plannedCost actualBookingCost planLink").lean(),
    loadExpenseSummary(userId, itinerary._id).catch(() => null),
  ])
  return { itinerary, bookings, expenses, context: compactTripContext({ itinerary, bookings, expenses }) }
}

export async function runTravelAgent({ userId, tripId, message, agentState, retrieve, loadTrip, selectTool } = {}) {
  const readTrip = (uid, id) => (typeof loadTrip === "function" ? loadTrip(uid, id) : loadTripBundle(uid, id))
  const chooseTool = typeof selectTool === "function" ? selectTool : selectAlternativeTool
  recordAiMetric("requests")
  if (isCandidateFollowUp(message)) {
    const bundle = await readTrip(userId, tripId)
    const redis = await openCandidateRedis()
    if (!redis) return unansweredFollowUp({ type: "unavailable" }, agentState)
    const decision = decideFollowUp(await loadCandidateContext(userId, tripId, redis), message, agentState)
    if (decision.type !== "ok") return unansweredFollowUp(decision, agentState)
    return completeFollowUp({ userId, ...bundle, decision, redis })
  }

  let intent = parseAgentIntent(message, agentState)
  const conversation = nextConversationState(agentState, intent)
  if (intent.mode === "unknown" && agentState?.travelPrompt && continuesTravel(message)) {
    const bundle = await readTrip(userId, tripId)
    const travel = await answerTravelQuestion({
      messages: [{ content: agentState.travelPrompt }, { content: message }],
      itinerary: {
        id: bundle.itinerary._id,
        destination: bundle.context.trip?.destination,
        numberOfNights: bundle.context.trip?.totalDays,
      },
      userId,
    })
    if (travel) {
      return {
        handled: true,
        reply: travel.reply,
        tool: travel.tool,
        cards: travel.cards || [],
        followUps: travel.followUps || [],
        quickActions: travel.quickActions || [],
        conversation: { ...conversation, travelPrompt: travel.pendingPrompt || null },
        itineraryUpdated: Boolean(travel.itineraryUpdated),
      }
    }
  }

  if (intent.mode === "unknown") {
    const redis = await openCandidateRedis()
    const loaded = redis ? await loadCandidateContext(userId, tripId, redis) : null
    if (loaded && !loaded.expired) {
      const named = decideFollowUp(loaded, message, agentState)
      if (named.type !== "none") {
        if (named.type !== "ok") return unansweredFollowUp(named, agentState)
        const bundle = await readTrip(userId, tripId)
        return completeFollowUp({ userId, ...bundle, decision: named, redis })
      }
    }
    const contextSummary = [
      loaded && !loaded.expired ? recentOptionsSummary(applyClientSelection(loaded.set, agentState)) : "",
      agentState?.lastIntent ? `Previous request: ${agentState.lastIntent}. Day: ${agentState.dayNumber || "unspecified"}.` : "",
    ].filter(Boolean).join("\n")
    const selected = await chooseTool({ message, contextSummary }).catch(() => null)
    recordAiMetric(selected ? "toolSelected" : "toolFallback")
    if (selected?.clarify) {
      return {
        handled: true,
        reply: selected.clarify,
        clarification: { options: selected.options || [] },
        tool: "clarify",
        conversation: { ...conversation, lastIntent: "clarify" },
      }
    }
    if (selected?.followUp) {
      if (!redis) return unansweredFollowUp({ type: "unavailable" }, agentState)
      if (!loaded || loaded.expired) return unansweredFollowUp({ type: loaded?.expired ? "expired" : "missing" }, agentState)
      const decision = decideModelFollowUp(loaded.set, selected.followUp)
      if (decision.type !== "ok") return unansweredFollowUp(decision, agentState)
      const bundle = await readTrip(userId, tripId)
      return completeFollowUp({ userId, ...bundle, decision, redis })
    }
    if (!selected?.intent) return { handled: false, conversation }
    intent = selected.intent
    conversation.lastIntent = intent.name
    if (intent.dayNumber) conversation.dayNumber = intent.dayNumber
  }

  const { itinerary, bookings, expenses, context } = await readTrip(userId, tripId)
  recordAiMetric("toolCalls")

  if (["search_hotels", "search_flights", "search_attractions", "reduce_budget", "get_weather"].includes(intent.name)) {
    const travel = await answerTravelQuestion({
      messages: [{ content: message }],
      itinerary: {
        id: itinerary._id,
        destination: context.trip?.destination,
        numberOfNights: context.trip?.totalDays,
      },
      userId,
    })
    if (travel) {
      return {
        handled: true,
        reply: travel.reply,
        tool: travel.tool || intent.name,
        cards: travel.cards || [],
        followUps: travel.followUps || [],
        quickActions: travel.quickActions || [],
        conversation: { ...conversation, travelPrompt: travel.pendingPrompt || null },
        itineraryUpdated: Boolean(travel.itineraryUpdated),
      }
    }
  }

  if (intent.name === "get_guide") {
    const answer = await answerGuideQuestion({
      question: message,
      destination: context.trip?.destination,
      retrieve,
    })
    if (answer.status === "unavailable") recordAiMetric("toolFailures")
    return guideAgentTurn(answer, conversation)
  }

  if (intent.name === "travel_now") {
    const view = await getTravelMode(userId, String(itinerary._id)).catch(() => null)
    if (!view) recordAiMetric("toolFailures")
    return {
      handled: true,
      reply: view ? describeTravelNow(travelModeAiContext(view)) : "I couldn't load Travel Mode for this trip right now.",
      tool: "getTravelNow",
      conversation,
    }
  }

  if (intent.name === "get_itinerary") {
    return { handled: true, reply: describeItinerary(context), tool: "getItinerary", conversation, context: { destination: context.trip.destination } }
  }
  if (intent.name === "get_hotel") {
    const targeted = intent.dayNumber ? hotelTargetForDays(context, intent.dayNumber, intent.dayEnd) : null
    const hotelRead = !targeted || targeted.kind === "unspecified"
      ? readHotelStays(context)
      : { stays: targeted.stays, reply: targeted.kind === "stay" ? readHotelStays({ ...context, days: context.days.filter((day) => targeted.dayNumbers.includes(Number(day.dayNumber))) }).reply : targeted.reply }
    return { handled: true, reply: hotelRead.reply, hotelStays: hotelRead.stays, tool: "getHotel", conversation }
  }
  if (intent.name === "get_destination") {
    return { handled: true, reply: describeDestination(context), tool: "getDestination", conversation }
  }
  if (intent.name === "get_budget") {
    return { handled: true, reply: describeBudget(context), tool: "getBudget", conversation }
  }
  if (intent.name === "get_weather") {
    try {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      const forecast = await getWeatherForDate(context.trip.destination, tomorrow.toISOString().slice(0, 10))
      if (!forecast || forecast.demo) {
        recordAiMetric("toolFailures")
        return {
          handled: true,
          reply: "I couldn't retrieve the current forecast, so I haven't changed the itinerary based on weather.",
          tool: "getWeather",
          conversation,
        }
      }
      return {
        handled: true,
        reply: `Forecast for ${context.trip.destination}: ${forecast.condition || forecast.summary || "available"}. I have not changed the itinerary.`,
        tool: "getWeather",
        conversation,
      }
    } catch {
      recordAiMetric("toolFailures")
      recordDomainEvent("weather", false, "agent")
      return {
        handled: true,
        reply: "I couldn't retrieve the current forecast, so I haven't changed the itinerary based on weather.",
        tool: "getWeather",
        conversation,
      }
    }
  }
  if (intent.name === "search_discovery") {
    try {
      const near = context.days?.[0]?.hotel?.location || context.trip.destination
      const result = await searchPlaces({ q: near, limit: 5 }, intent.placeType)
      const names = (result.items || []).map((item) => item.name).filter(Boolean)
      if (!names.length) {
        return {
          handled: true,
          reply: result.warning || "I couldn't find places from the discovery provider, so I haven't added any.",
          tool: "searchDiscovery",
          conversation,
        }
      }
      return {
        handled: true,
        reply: `Places near ${near}: ${names.join(", ")}. Nothing was added to the trip.`,
        tool: "searchDiscovery",
        conversation,
      }
    } catch {
      recordAiMetric("toolFailures")
      return {
        handled: true,
        reply: "Discovery search failed, so I haven't added a place.",
        tool: "searchDiscovery",
        conversation,
      }
    }
  }

  if (intent.mode === "suggest") {
    const redis = await openCandidateRedis()
    return suggestAlternatives({ userId, itinerary, context, intent, expenses, redis })
  }

  if (intent.name === "review_hotel" || intent.name === "review_rebuild") {
    return {
      handled: true,
      reply: "That would change a large part of the trip. Tell me the specific day and item to preview. I have not deleted anything.",
      tool: intent.name,
      conversation,
    }
  }
  if (intent.name === "add_activity") {
    return {
      handled: true,
      reply: "I can add a place after you pick one from discovery. I have not invented an activity or a price.",
      tool: "addActivity",
      conversation,
    }
  }

  const planned = planAgentChange(context, intent)
  if (planned.error) {
    return { handled: true, reply: planned.error, tool: intent.name, conversation }
  }
  if (!planned.operations?.length) {
    return { handled: true, reply: planned.note || "No change is needed.", tool: intent.name, conversation, preview: planned.preview }
  }
  recordAiMetric("previews")
  if (intent.name === "optimize_route") recordAiMetric("optimizations")
  const token = signPreview({
    userId: String(userId),
    tripId: String(itinerary._id),
    operations: planned.operations,
  })
  return {
    handled: true,
    reply: planned.note || "Review the proposed changes. Nothing has been saved yet.",
    tool: intent.name,
    conversation,
    preview: { ...planned.preview, token },
  }
}

const ALLOWED_FIELDS = {
  remove_activity: ["action", "activityName", "activityId"],
  update_activity: ["action", "activityId", "activityName", "time"],
  reorder_activities: ["action", "dayNumber", "activityIds"],
  add_activity: ["action", "dayNumber", "activity"],
  replace_hotel: ["action", "dayNumber", "hotel"],
}

export function assertOperations(operations) {
  if (!Array.isArray(operations) || operations.length === 0 || operations.length > 20) {
    throw fail("Preview operations are invalid", 400)
  }
  for (const operation of operations) {
    const allowed = ALLOWED_FIELDS[operation?.action]
    if (!allowed) throw fail("Unsupported itinerary action", 400)
    for (const key of Object.keys(operation)) {
      if (!allowed.includes(key) || String(key).includes("$")) throw fail("Unsupported field", 400)
    }
  }
}

export async function applyTravelAgentPreview({ userId, token }) {
  const payload = verifyPreview(token, userId)
  assertOperations(payload.operations)
  await loadEditableTrip(userId, payload.tripId)
  const { getRedis, isRedisReady } = await import("../../config/redis.js")
  const redis = isRedisReady() ? await getRedis() : null
  const claim = await claimPreviewNonce(payload.nonce, redis)
  if (!claim.claimed) throw fail("This change was already applied.", 409)
  let snapshot = null
  for (const operation of payload.operations) {
    snapshot = await applyItineraryMutation(payload.tripId, operation, { userId, userConfirmed: true })
  }
  recordDomainEvent("ai", true)
  recordAiMetric("previewApplied")
  return { applied: true, itinerary: snapshot }
}

export function cancelTravelAgentPreview() {
  recordAiMetric("previewCancelled")
  return { cancelled: true }
}
