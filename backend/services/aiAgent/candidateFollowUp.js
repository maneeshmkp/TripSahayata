/**
 * Resolves "the second one" against a stored candidate set.
 * Prices and mutations still come from the server, not from the model.
 */
import { signPreview } from "./agentPreview.js"
import { activityOperations, hotelStayOperations } from "./alternativeSearch.js"

export const CANDIDATE_COPY = {
  expired: "I can't use that earlier option anymore. Let me search again.",
  missing: "I don't have recent options to refer to. Ask me to search again.",
  unavailable: "I can't use an earlier option right now. Ask me to search again.",
  unclear: "Sure — which option do you mean?",
}

const ORDINALS = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  "1st": 1,
  "2nd": 2,
  "3rd": 3,
  "4th": 4,
  "5th": 5,
}

export function invalidPositionCopy(count) {
  return `I only found ${count} options. Which one would you like?`
}

export function ambiguousNameCopy(names) {
  return `I found more than one match: ${names.join(", ")}. Which one do you mean?`
}

export function parseCandidateReference(message) {
  const text = String(message || "").toLowerCase()
  const numbered = /\b(?:option|number|#)\s*(\d+)\b/.exec(text)
  if (numbered) return { kind: "position", position: Number(numbered[1]) }
  const word = /\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\b/.exec(text)
  if (word) return { kind: "position", position: ORDINALS[word[1]] }
  if (/\blast (one|option)\b/.test(text)) return { kind: "last" }
  if (/\b(this one|that one|the previous one)\b/.test(text)) return { kind: "current" }
  if (/\b(about it|with it|is it|does it|use it|replace it|for it|apply it)\b/.test(text)) return { kind: "current" }
  return null
}

export function isCandidateFollowUp(message) {
  const text = String(message || "").toLowerCase()
  const ref = parseCandidateReference(text)
  const earlier = /\b(cheaper option|cheapest|from earlier|earlier option)\b/.test(text)
  if (!ref && !earlier) return false
  if (/\b(first|second|third|fourth|fifth|1st|2nd|3rd|option|number|last one|this one|that one|the previous one)\b/.test(text)) {
    return true
  }
  if (earlier) return true
  if (/\b(cheaper hotel|cheaper stay|cheaper flight|cheaper activity|something similar|similar nearby|going to rain)\b/.test(text)) {
    return false
  }
  return true
}

function followUpAction(message) {
  const text = String(message || "").toLowerCase()
  if (/\b(replace|swap|i'?ll take|i will take|use|apply)\b/.test(text)) return "preview"
  if (/\b(cheaper|less expensive)\b/.test(text)) return "compare"
  if (/\brating\b/.test(text)) return "rating"
  if (/\b(tell me more|more about|what'?s|what is|show me|details|about)\b/.test(text)) return "details"
  return "select"
}

function uniqueLowest(candidates) {
  const priced = candidates.filter((candidate) => candidate.price != null)
  if (!priced.length) return { missingPrice: true }
  const lowest = Math.min(...priced.map((candidate) => candidate.price))
  const hits = priced.filter((candidate) => candidate.price === lowest)
  if (hits.length > 1) return { ambiguous: true, names: hits.map((candidate) => candidate.name) }
  return { candidate: hits[0] }
}

function matchName(message, candidates) {
  const text = String(message || "").toLowerCase()
  if (/\b(cheaper option|cheapest)\b/.test(text)) return uniqueLowest(candidates)
  const hits = candidates.filter((candidate) => candidate.name && text.includes(candidate.name.toLowerCase()))
  if (hits.length > 1) return { ambiguous: true, names: hits.map((candidate) => candidate.name) }
  if (hits.length === 1) return { candidate: hits[0] }
  return null
}

export function applyClientSelection(set, agentState) {
  if (!set) return set
  if (agentState?.candidateSetId && agentState.candidateSetId !== set.candidateSetId) return set
  const position = Number(agentState?.selectedPosition)
  if (!Number.isInteger(position)) return set
  if (!set.candidates.some((candidate) => candidate.position === position)) return set
  return { ...set, selectedPosition: position }
}

export function resolveAgainstSet(message, set) {
  if (!set?.candidates?.length) return { status: "none" }
  const named = matchName(message, set.candidates)
  if (named?.ambiguous) return { status: "ambiguous", names: named.names }
  if (named?.missingPrice) return { status: "missing_price" }
  const ref = parseCandidateReference(message)
  let candidate = named?.candidate || null
  if (!candidate && ref?.kind === "position") {
    candidate = set.candidates.find((row) => row.position === ref.position) || null
    if (!candidate) return { status: "invalid", count: set.candidates.length, position: ref.position }
  }
  if (!candidate && ref?.kind === "last") candidate = set.candidates[set.candidates.length - 1]
  if (!candidate && ref?.kind === "current") {
    candidate = set.candidates.find((row) => row.position === set.selectedPosition) || null
    if (!candidate) return { status: "unclear" }
  }
  if (!candidate) return { status: "none" }
  return { status: "ok", candidate, action: followUpAction(message) }
}

export function decideFollowUp(loaded, message, agentState) {
  if (!loaded) return { type: "missing" }
  if (loaded.expired || !loaded.set) return { type: "expired" }
  const set = applyClientSelection(loaded.set, agentState)
  const resolved = resolveAgainstSet(message, set)
  if (resolved.status === "none") return { type: "none" }
  if (resolved.status === "invalid") return { type: "invalid", count: resolved.count }
  if (resolved.status === "ambiguous") return { type: "ambiguous", names: resolved.names }
  if (resolved.status === "unclear") return { type: "unclear" }
  if (resolved.status === "missing_price") return { type: "missing_price" }
  return { type: "ok", set, candidate: resolved.candidate, action: resolved.action }
}

export function decideModelFollowUp(set, followUp) {
  if (!set?.candidates?.length) return { type: "missing" }
  const position = Number(followUp?.candidatePosition)
  if (!Number.isInteger(position)) return { type: "unclear" }
  const candidate = set.candidates.find((row) => row.position === position)
  if (!candidate) return { type: "invalid", count: set.candidates.length }
  let action = "select"
  if (followUp.intent === "candidate_replace") action = "preview"
  else if (followUp.questionType === "rating") action = "rating"
  else if (followUp.questionType === "compare" || followUp.questionType === "price") action = "compare"
  else if (followUp.intent === "candidate_question") action = "details"
  return { type: "ok", set, candidate, action }
}

function moneyLine(amount, currency) {
  if (amount == null) return null
  return `${currency || ""} ${amount}`.trim()
}

function selectionPayload(set, candidate, action) {
  return {
    handled: true,
    tool: action === "preview" ? "candidatePreview" : "selectCandidate",
    selection: { position: candidate.position, name: candidate.name, candidateSetId: set.candidateSetId },
    conversation: {
      dayNumber: set.dayNumber || null,
      lastIntent: action === "preview" ? "candidate_preview" : "select_candidate",
      selectedPosition: candidate.position,
      candidateSetId: set.candidateSetId,
    },
  }
}

export function buildFollowUpResult({ set, candidate, action, live, lock, warning, userId, tripId }) {
  const base = selectionPayload(set, candidate, action)
  const label = `Option ${candidate.position}, ${candidate.name}`
  if (action === "rating") {
    const reply = candidate.rating == null
      ? `The provider did not return a rating for ${candidate.name}. Nothing has been changed.`
      : `${label} has a provider rating of ${candidate.rating}. Nothing has been changed.`
    return { ...base, reply }
  }
  if (action === "compare") {
    const currentPrice = live?.price ?? set.current?.price
    const currentName = live?.name || set.current?.name || "the current item"
    if (candidate.price == null || currentPrice == null) {
      return { ...base, reply: "I can't compare prices because a provider price is missing. Nothing has been changed." }
    }
    const difference = Math.round((currentPrice - candidate.price) * 100) / 100
    const currency = candidate.currency || live?.currency || set.current?.currency || ""
    let reply
    if (difference > 0) reply = `${label} is ${moneyLine(difference, currency)} less than ${currentName}, using the prices already returned.`
    else if (difference < 0) reply = `${label} is ${moneyLine(Math.abs(difference), currency)} more than ${currentName}, using the prices already returned.`
    else reply = `${label} has the same provider-reported price as ${currentName}.`
    return { ...base, reply: `${reply} Nothing has been changed.` }
  }
  if (action !== "preview") {
    const price = candidate.price == null ? "Provider price not returned." : `Provider-reported price ${moneyLine(candidate.price, candidate.currency)}.`
    const rating = candidate.rating == null ? "Rating was not returned." : `Rating ${candidate.rating}.`
    const distance = candidate.distanceKm == null ? "" : ` About ${candidate.distanceKm} km from the available coordinates.`
    return { ...base, reply: `${label}. ${price} ${rating}${distance} Nothing has been changed.` }
  }

  const hotel = set.targetType === "hotel"
  if (lock && lock.allowed === false) {
    return {
      ...base,
      tool: "findCheaperAlternative",
      reply: `This ${hotel ? "hotel" : "item"} has a ${lock.status} booking, so I haven't changed it.`,
    }
  }
  if (!live?.name) {
    return { ...base, reply: "I couldn't find that item on the trip, so I haven't changed it." }
  }
  const stayDays = hotel && set.dayNumbers?.length ? set.dayNumbers : [live.dayNumber]
  const operations = hotel ? hotelStayOperations(stayDays, storedCandidate(candidate)) : activityOperations(live, storedCandidate(candidate))
  const token = signPreview({ userId: String(userId), tripId: String(tripId), operations })
  const changed = set.current?.name && live.name !== set.current.name
    ? " The trip has changed since that search, so this preview uses the current item."
    : ""
  const pending = lock?.needsConfirmation ? " Applying a pending booking change still needs your confirmation." : ""
  const expense = warning ? ` ${warning}` : ""
  return {
    ...base,
    reply: `Review replacing ${live.name} with ${candidate.name}.${changed}${expense}${pending} Nothing has been saved yet. Press Apply to confirm.`,
    preview: {
      token,
      current: [{ title: live.name, time: live.time || "", cost: live.price ?? null }],
      proposed: [{ title: candidate.name, time: live.time || "", cost: candidate.price }],
      changes: [{ type: "replace", summary: `Replace with ${candidate.name}` }],
      cost: candidate.price == null
        ? null
        : {
            before: live.price ?? null,
            after: candidate.price,
            currency: candidate.currency || live.currency || "",
            difference: live.price == null ? null : Math.round((candidate.price - live.price) * 100) / 100,
          },
    },
  }
}

function storedCandidate(candidate) {
  return {
    name: candidate.name,
    price: candidate.price,
    currency: candidate.currency,
    source: candidate.discoverySource,
    sourceId: candidate.sourceId,
    address: candidate.address,
    category: candidate.category,
  }
}
