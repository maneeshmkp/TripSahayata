/**
 * Guide-question routing. Retrieval stays off unless KNOWLEDGE_RETRIEVAL_ENABLED is exactly "true".
 * Operational questions stay on weather, flight, hotel, price, and nearby-place handling.
 */

const GUIDE_PHRASE = [
  /\bknown for\b/,
  /\bfamous for\b/,
  /\bcultural customs?\b/,
  /\blocal customs?\b/,
  /\betiquette\b/,
  /\bbefore\s+\w*visit/,
  /\bwhat should i know\b/,
  /\bwhat (?:do|should) (?:i|we) know\b/,
  /\bwhat to know\b/,
  /\btravel guide\b/,
  /\b(?:our|my|the|this|that|a|an|your)\s+(?:[\w&'-]+\s+){0,8}guide(?:book)?s?\b/,
  /\b(?:approved|published|first-party|firsthand)\b.{0,80}\bguides?\b/,
  /\bguides?\b.{0,40}\b(?:approved|published)\b/,
  /\bvisitor (?:information|tips|guide)\b/,
  /\bdress code\b/,
  /\btraditions?\b/,
]

const OPERATIONAL = /\b(?:weather|forecast|rain|temperature|flight|flights|hotel|hotels|stay|cheaper|price|budget|cost|spent|how much|nearby|restaurant|atm|hospital|itinerary|schedule|remove|delete|move|rebuild|optim|book(?:ing)?)\b/

export function knowledgeRetrievalEnabled(raw = process.env.KNOWLEDGE_RETRIEVAL_ENABLED) {
  return raw === "true"
}

export function isGuideQuestion(message) {
  const text = String(message || "").trim().toLowerCase()
  if (!text || OPERATIONAL.test(text)) return false
  return GUIDE_PHRASE.some((pattern) => pattern.test(text))
}
