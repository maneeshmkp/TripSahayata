/**
 * Turns a retrieval result into a read-only chat reply.
 * Passage text is quoted as untrusted reference material. It is not parsed into tool calls.
 */
import { retrieveGuides } from "./guideRetrieval.js"
import { isGuideQuestion, knowledgeRetrievalEnabled } from "./guideQuestion.js"

export const GUIDE_ANSWER_INTRO = "From published travel guides. This text is reference material only, and I have not changed the itinerary."
export const GUIDE_PASSAGE_START = "[[guide-passage]]"
export const GUIDE_PASSAGE_END = "[[/guide-passage]]"

const SOURCE_LINE = /^Source: .+ — https?:\/\/\S+$/
const SOURCE_KEY_LINE = /^Source: .+ — tripsahayata:guide:[a-z0-9-]{8,80}$/

function isCitationLine(line) {
  return SOURCE_LINE.test(line) || SOURCE_KEY_LINE.test(line)
}
const UNAVAILABLE = "Guide lookup is unavailable right now, so I can't answer from published guides."
const EMPTY = "I didn't find a relevant published guide passage for that, so I don't have a sourced answer. Name the place or custom you want to know about."
const CLARIFY = "Which place or custom should I look up in the published guides?"

function optionalDestination(value) {
  if (typeof value !== "string") return ""
  const destination = value.trim()
  if (!destination || destination.length > 80) return ""
  return destination
}

function optionalLanguage(value) {
  if (typeof value !== "string") return ""
  const language = value.trim().toLowerCase()
  if (!language || language.length > 12) return ""
  return language
}

function guideUrl(value) {
  try {
    const url = new URL(String(value || "").trim())
    if (url.protocol !== "http:" && url.protocol !== "https:") return ""
    if (url.username || url.password) return ""
    return url.toString()
  } catch {
    return ""
  }
}

function passageText(value) {
  if (typeof value !== "string") return ""
  return value.replace(/\u0000/g, "").trim().slice(0, 1200)
}

function escapeFenceLine(line) {
  if (line === GUIDE_PASSAGE_START || line === GUIDE_PASSAGE_END) return `${line}\u200b`
  return line
}

function fencePassage(text) {
  return text.split("\n").map(escapeFenceLine).join("\n")
}

function citeResult(result) {
  const text = passageText(result?.text)
  const sourceUrl = guideUrl(result?.sourceUrl)
  const sourceKey = typeof result?.sourceKey === "string" && /^tripsahayata:guide:[a-z0-9-]{8,80}$/.test(result.sourceKey.trim())
    ? result.sourceKey.trim()
    : ""
  const sourceTitle = typeof result?.sourceTitle === "string" ? result.sourceTitle.trim().slice(0, 200) : ""
  if ((sourceKey && sourceUrl) || !text || !sourceTitle) return null
  if (sourceKey) return { text, sourceTitle, sourceKey }
  if (!sourceUrl) return null
  return { text, sourceTitle, sourceUrl }
}

export function composeGuideAnswer(retrieval) {
  const status = retrieval?.status
  if (status === "invalid") {
    return { status: "invalid", reply: CLARIFY, citations: [] }
  }
  if (status !== "ok") {
    return { status: "unavailable", reply: UNAVAILABLE, citations: [] }
  }
  const citations = (Array.isArray(retrieval.results) ? retrieval.results : []).map(citeResult).filter(Boolean)
  if (!citations.length) {
    return { status: "empty", reply: EMPTY, citations: [] }
  }
  const blocks = citations.map((item, index) => {
    const citation = item.sourceKey
      ? `Source: ${item.sourceTitle} — ${item.sourceKey}`
      : `Source: ${item.sourceTitle} — ${item.sourceUrl}`
    return [GUIDE_PASSAGE_START, `${index + 1}. ${fencePassage(item.text)}`, GUIDE_PASSAGE_END, citation].join("\n")
  })
  const reply = [GUIDE_ANSWER_INTRO, "", ...blocks].join("\n")
  return {
    status: "ok",
    reply,
    citations: citations.map((item) => (
      item.sourceKey
        ? { sourceTitle: item.sourceTitle, sourceKey: item.sourceKey }
        : { sourceTitle: item.sourceTitle, sourceUrl: item.sourceUrl }
    )),
  }
}

function lastCitationLine(lines) {
  for (let index = lines.length - 1; index >= 1; index -= 1) {
    if (lines[index] === "") continue
    return isCitationLine(lines[index]) ? lines[index] : ""
  }
  return ""
}

export function redactGuideAnswerForModel(content) {
  const text = String(content ?? "")
  const lines = text.split("\n")
  if (lines[0] !== GUIDE_ANSWER_INTRO) return text
  if (!lines.includes(GUIDE_PASSAGE_START)) {
    const hasPassage = lines.some((line) => /^\d+\. /.test(line))
    if (!hasPassage) return text
    const citation = lastCitationLine(lines)
    return citation ? [GUIDE_ANSWER_INTRO, citation].join("\n") : GUIDE_ANSWER_INTRO
  }
  const kept = [GUIDE_ANSWER_INTRO]
  let inside = false
  let closed = true
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (line === GUIDE_PASSAGE_START) {
      inside = true
      closed = false
      continue
    }
    if (line === GUIDE_PASSAGE_END) {
      inside = false
      closed = true
      continue
    }
    if (inside || line === "") continue
    if (isCitationLine(line)) kept.push(line)
  }
  if (!closed) return GUIDE_ANSWER_INTRO
  return kept.join("\n")
}

export async function answerGuideQuestion({ question, destination, language, retrieve } = {}) {
  const ask = typeof retrieve === "function" ? retrieve : retrieveGuides
  const input = { question: String(question || "").trim() }
  const place = optionalDestination(destination)
  if (place) input.destination = place
  const lang = optionalLanguage(language)
  if (lang) input.language = lang
  let retrieval
  try {
    retrieval = await ask(input)
  } catch {
    retrieval = { status: "unavailable", results: [] }
  }
  return composeGuideAnswer(retrieval)
}

export function guideAgentTurn(answer, conversation) {
  return {
    handled: true,
    reply: answer.reply,
    tool: "getGuide",
    conversation,
    citations: answer.citations || [],
    knowledge: { status: answer.status },
  }
}

export async function copilotGuideOverride(message, options = {}) {
  const enabled = options.enabled == null ? knowledgeRetrievalEnabled() : options.enabled === true
  if (!enabled || !isGuideQuestion(message)) return null
  const answer = await answerGuideQuestion({
    question: message,
    destination: options.destination,
    language: options.language,
    retrieve: options.retrieve,
  })
  return {
    reply: answer.reply,
    planDraft: null,
    toolCalls: [],
    followUps: [],
    quickActions: [],
    cards: [],
    citations: answer.citations,
    knowledge: { status: answer.status },
  }
}
