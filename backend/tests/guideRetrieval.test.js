import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { chunkGuide, contentHash, GUIDE_CHUNK_LIMIT, guidePointId } from "../services/knowledge/guideText.js"
import {
  chooseGuideDestination,
  DEFAULT_RETRIEVAL_LIMIT,
  MAX_QUESTION_LENGTH,
  MAX_RETRIEVAL_LIMIT,
  MAX_SEARCH_PAGES,
  retrieveGuides,
  SEARCH_PAGE_SIZE,
} from "../services/knowledge/guideRetrieval.js"

const VECTOR = [0.1, 0.2, 0.3]
const SOURCE_URL = "https://example.com/guides/sample"
const OTHER_URL = "https://example.com/guides/other"
const GUIDE_TEXT = "The old quarter is best seen on foot."
const CHUNK = chunkGuide(GUIDE_TEXT)[0]
const HASH = contentHash(GUIDE_TEXT)

function source(overrides = {}) {
  const sourceText = Object.hasOwn(overrides, "sourceText") ? overrides.sourceText : GUIDE_TEXT
  const hash = Object.hasOwn(overrides, "contentHash") ? overrides.contentHash : contentHash(sourceText)
  return {
    sourceUrl: SOURCE_URL,
    title: "Sample visitor notes",
    destination: "Sample City",
    language: "en",
    verificationStatus: "verified",
    publicationStatus: "published",
    ...overrides,
    sourceText,
    contentHash: hash,
  }
}

function hit({ id = "chunk-1", payload = {}, ...options } = {}) {
  return {
    id,
    score: Object.hasOwn(options, "score") ? options.score : 0.91,
    payload: {
      text: CHUNK,
      sourceUrl: SOURCE_URL,
      title: "Stale title from the index",
      destination: "Sample City",
      language: "en",
      chunkIndex: 0,
      contentHash: HASH,
      verificationStatus: "verified",
      publicationStatus: "published",
      ...payload,
    },
  }
}

function withRetrievalEnv(floor, fn) {
  const previousDimensions = process.env.EMBEDDING_DIMENSIONS
  const previousFloor = process.env.KNOWLEDGE_SCORE_FLOOR
  process.env.EMBEDDING_DIMENSIONS = "3"
  if (floor === undefined) delete process.env.KNOWLEDGE_SCORE_FLOOR
  else process.env.KNOWLEDGE_SCORE_FLOOR = floor
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (previousDimensions === undefined) delete process.env.EMBEDDING_DIMENSIONS
      else process.env.EMBEDDING_DIMENSIONS = previousDimensions
      if (previousFloor === undefined) delete process.env.KNOWLEDGE_SCORE_FLOOR
      else process.env.KNOWLEDGE_SCORE_FLOOR = previousFloor
    })
}

async function retrieve(input, { hits = [], sources = [source()], embedError, searchError, findError, floor = "0.35", listPublishedDestinations } = {}) {
  const calls = { embed: 0, search: 0, find: 0, queries: [] }
  const result = await withRetrievalEnv(floor, () =>
    retrieveGuides(input, {
      embedTexts: async (texts) => {
        calls.embed += 1
        calls.texts = texts
        if (embedError) throw embedError
        return [VECTOR]
      },
      searchPoints: async (query) => {
        calls.search += 1
        calls.query = query
        calls.queries.push(query)
        const error = typeof searchError === "function" ? searchError(calls.search) : searchError
        if (error) throw error
        const start = Number.isInteger(query.offset) ? query.offset : 0
        const size = Number.isInteger(query.limit) ? query.limit : hits.length
        return hits.slice(start, start + size)
      },
      findSources: async (urls) => {
        calls.find += 1
        calls.urls = urls
        if (findError) throw findError
        return sources.filter((doc) => urls.includes(doc.sourceUrl) || urls.includes(doc.sourceKey))
      },
      ...(listPublishedDestinations ? { listPublishedDestinations } : {}),
    }),
  )
  return { result, calls }
}

describe("guide retrieval", () => {
  it("returns a chunk and citation from a verified published source", async () => {
    const { result, calls } = await retrieve({ question: "Where is the old quarter?" }, { hits: [hit()] })
    assert.equal(result.status, "ok")
    assert.equal(result.code, null)
    assert.equal(calls.texts[0], "Where is the old quarter?")
    assert.equal(calls.query.scoreFloor, 0.35)
    assert.deepEqual(result.results, [
      {
        text: CHUNK,
        sourceTitle: "Sample visitor notes",
        sourceUrl: SOURCE_URL,
        destination: "Sample City",
        language: "en",
        score: 0.91,
        chunkId: "chunk-1",
      },
    ])
    assert.equal(Object.hasOwn(result.results[0], "sourceText"), false)
    assert.equal(result.results[0].text, CHUNK)
  })

  it("excludes a score below the floor even when the index returns it", async () => {
    const { result, calls } = await retrieve(
      { question: "Where is the old quarter?" },
      { hits: [hit({ score: 0.79 }), hit({ id: "chunk-2", score: 0.8 })], floor: "0.8" },
    )
    assert.equal(calls.query.scoreFloor, 0.8)
    assert.deepEqual(result.results.map((item) => item.chunkId), ["chunk-2"])
  })

  it("excludes an unpublished source", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      { hits: [hit()], sources: [source({ publicationStatus: "unpublished" })] },
    )
    assert.equal(result.status, "ok")
    assert.deepEqual(result.results, [])
  })

  it("excludes a rejected source", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      { hits: [hit()], sources: [source({ verificationStatus: "rejected" })] },
    )
    assert.equal(result.status, "ok")
    assert.deepEqual(result.results, [])
  })

  it("excludes a missing source record", async () => {
    const { result } = await retrieve({ question: "Where is the old quarter?" }, { hits: [hit()], sources: [] })
    assert.equal(result.status, "ok")
    assert.deepEqual(result.results, [])
  })

  it("excludes a changed content hash", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      { hits: [hit()], sources: [source({ contentHash: "hash-replaced" })] },
    )
    assert.equal(result.status, "ok")
    assert.deepEqual(result.results, [])
  })

  it("does not let stale Qdrant verification or publication flags override MongoDB", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      {
        hits: [hit({ payload: { verificationStatus: "verified", publicationStatus: "published", title: "Indexed title" } })],
        sources: [source({ verificationStatus: "pending", publicationStatus: "unpublished", title: "Catalog title" })],
      },
    )
    assert.equal(result.status, "ok")
    assert.deepEqual(result.results, [])
  })

  it("returns a successful empty result when nothing matches", async () => {
    const { result, calls } = await retrieve({ question: "Where is the old quarter?" }, { hits: [] })
    assert.equal(result.status, "ok")
    assert.equal(result.code, null)
    assert.deepEqual(result.results, [])
    assert.equal(calls.find, 0)
  })

  it("returns unavailable when embedding fails and does not search", async () => {
    const { result, calls } = await retrieve(
      { question: "Where is the old quarter?" },
      { embedError: Object.assign(new Error("down"), { code: "EMBEDDINGS_FAILED" }) },
    )
    assert.equal(result.status, "unavailable")
    assert.equal(result.code, "EMBEDDINGS_FAILED")
    assert.deepEqual(result.results, [])
    assert.equal(calls.search, 0)
  })

  it("returns unavailable when Qdrant times out", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      { searchError: Object.assign(new Error("slow"), { name: "TimeoutError" }) },
    )
    assert.equal(result.status, "unavailable")
    assert.equal(result.code, "QDRANT_TIMEOUT")
    assert.deepEqual(result.results, [])
  })

  it("rejects invalid input before calling a provider", async () => {
    const cases = [null, {}, { question: "   " }, { question: "x".repeat(MAX_QUESTION_LENGTH + 1) }, { question: "Where?", limit: 0 }, { question: "Where?", destination: 12 }]
    for (const input of cases) {
      const { result, calls } = await retrieve(input)
      assert.equal(result.status, "invalid")
      assert.equal(result.code, "KNOWLEDGE_QUERY_INVALID")
      assert.deepEqual(result.results, [])
      assert.equal(calls.embed, 0)
      assert.equal(calls.search, 0)
    }
  })

  it("applies destination and language as exact filters and still checks MongoDB", async () => {
    const matching = await retrieve(
      { question: "Where is the old quarter?", destination: " Sample City ", language: "EN" },
      { hits: [hit()] },
    )
    assert.deepEqual(matching.calls.query.filter, {
      must: [
        { key: "destination", match: { value: "Sample City" } },
        { key: "language", match: { value: "en" } },
      ],
    })
    assert.equal(matching.result.results.length, 1)

    const omitted = await retrieve({ question: "Where is the old quarter?" }, { hits: [hit()] })
    assert.equal(omitted.calls.query.filter, undefined)

    const stalePayload = await retrieve(
      { question: "Where is the old quarter?", destination: "Sample City" },
      {
        hits: [hit({ payload: { destination: "Sample City" } })],
        sources: [source({ destination: "Other City" })],
      },
    )
    assert.deepEqual(stalePayload.result.results, [])
    assert.equal(stalePayload.calls.search, 1)
  })

  it("uses the published Jammu and Kashmir guide when the trip destination is more specific", async () => {
    const guideDestination = "Jammu & Kashmir, India"
    const tripDestination = "Jammu, Katra, Srinagar, Kashmir, India"
    const sourceKey = "tripsahayata:guide:jammu-kashmir-vaishno-devi"
    const text = "The group completed one Vaishno Devi pilgrimage."
    const hash = contentHash(text)
    const chunk = chunkGuide(text)[0]
    assert.equal(chooseGuideDestination(tripDestination, [guideDestination, "Goa, India"]), guideDestination)
    assert.equal(chooseGuideDestination("Goa, India", [guideDestination]), "")
    assert.equal(chooseGuideDestination(tripDestination, [guideDestination, "Jammu and Kashmir, India"]), "")

    const searches = []
    const guide = {
      sourceKey,
      title: "Jammu Kashmir & Vaishno Devi Spiritual + Scenic Trip",
      destination: guideDestination,
      language: "en",
      verificationStatus: "verified",
      publicationStatus: "published",
      sourceText: text,
      contentHash: hash,
    }
    const result = await withRetrievalEnv("0.35", () => retrieveGuides(
      { question: "What does my approved Jammu-Kashmir guide say?", destination: tripDestination },
      {
        embedTexts: async () => [VECTOR],
        searchPoints: async (query) => {
          searches.push(query.filter.must[0].match.value)
          if (searches.at(-1) !== guideDestination) return []
          return [{
            id: "chunk-1",
            score: 0.82,
            payload: { text: chunk, sourceKey, destination: guideDestination, language: "en", chunkIndex: 0, contentHash: hash },
          }]
        },
        findSources: async (identities) => (identities.includes(sourceKey) ? [guide] : []),
        listPublishedDestinations: async () => [guideDestination, "Goa, India"],
      },
    ))
    assert.deepEqual(searches, [tripDestination, guideDestination])
    assert.equal(result.status, "ok")
    assert.equal(result.results.length, 1)
    assert.equal(result.results[0].sourceKey, sourceKey)
    assert.equal(result.results[0].text, chunk)
    assert.equal(Object.hasOwn(result.results[0], "sourceUrl"), false)

    const unpublished = await withRetrievalEnv("0.35", () => retrieveGuides(
      { question: "What does my approved Jammu-Kashmir guide say?", destination: tripDestination },
      {
        embedTexts: async () => [VECTOR],
        searchPoints: async () => [{
          id: "chunk-1",
          score: 0.82,
          payload: { text: chunk, sourceKey, destination: guideDestination, language: "en", chunkIndex: 0, contentHash: hash },
        }],
        findSources: async () => [{ ...guide, publicationStatus: "unpublished" }],
        listPublishedDestinations: async () => [guideDestination],
      },
    ))
    assert.equal(unpublished.status, "ok")
    assert.deepEqual(unpublished.results, [])
  })

  it("bounds the result limit", async () => {
    const many = Array.from({ length: 10 }, (_, index) => hit({ id: `chunk-${index}`, score: 0.95 - index / 100 }))
    const defaults = await retrieve({ question: "Where is the old quarter?" }, { hits: many })
    assert.equal(defaults.calls.queries[0].limit, SEARCH_PAGE_SIZE)
    assert.equal(defaults.calls.queries[0].offset, 0)
    assert.equal(defaults.result.results.length, DEFAULT_RETRIEVAL_LIMIT)
    assert.equal(defaults.calls.search, 1)

    const asked = await retrieve({ question: "Where is the old quarter?", limit: 2 }, { hits: many })
    assert.equal(asked.result.results.length, 2)
    assert.equal(asked.calls.queries[0].limit, SEARCH_PAGE_SIZE)

    const capped = await retrieve({ question: "Where is the old quarter?", limit: 100 }, { hits: many })
    assert.equal(capped.result.results.length, MAX_RETRIEVAL_LIMIT)
    assert.equal(capped.calls.queries[0].limit, SEARCH_PAGE_SIZE)

    const invalid = await retrieve({ question: "Where is the old quarter?", limit: 1.5 })
    assert.equal(invalid.result.status, "invalid")
    assert.equal(invalid.calls.search, 0)
  })

  it("cites only the source that matched the chunk", async () => {
    const otherText = "Markets open in the morning."
    const otherChunk = chunkGuide(otherText)[0]
    const { result } = await retrieve(
      { question: "What opens in the morning?" },
      {
        hits: [
          hit({ id: "chunk-a", payload: { sourceUrl: SOURCE_URL, text: CHUNK } }),
          hit({
            id: "chunk-b",
            score: 0.88,
            payload: { sourceUrl: OTHER_URL, text: otherChunk, contentHash: contentHash(otherText) },
          }),
        ],
        sources: [
          source(),
          source({
            sourceUrl: OTHER_URL,
            title: "Other visitor notes",
            sourceText: otherText,
          }),
        ],
      },
    )
    assert.deepEqual(
      result.results.map((item) => ({ text: item.text, sourceTitle: item.sourceTitle, sourceUrl: item.sourceUrl, chunkId: item.chunkId })),
      [
        { text: CHUNK, sourceTitle: "Sample visitor notes", sourceUrl: SOURCE_URL, chunkId: "chunk-a" },
        { text: otherChunk, sourceTitle: "Other visitor notes", sourceUrl: OTHER_URL, chunkId: "chunk-b" },
      ],
    )
    assert.equal(result.results.some((item) => item.sourceUrl === "https://example.com/invented"), false)
  })

  it("keeps the higher score when the same chunk is returned twice", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      { hits: [hit({ score: 0.9 }), hit({ score: 0.96 })] },
    )
    assert.equal(result.results.length, 1)
    assert.equal(result.results[0].score, 0.96)
  })

  it("uses the ingestion point id when the search hit has no id", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      { hits: [hit({ id: "  ", payload: { chunkIndex: 2 } })] },
    )
    assert.equal(result.results[0].chunkId, guidePointId(SOURCE_URL, HASH, 2))
  })

  it("treats an invalid score floor as retrieval unavailability", async () => {
    const { result, calls } = await retrieve({ question: "Where is the old quarter?" }, { floor: "high" })
    assert.equal(result.status, "unavailable")
    assert.equal(result.code, "KNOWLEDGE_CONFIG_INVALID")
    assert.deepEqual(result.results, [])
    assert.equal(calls.embed, 0)
  })

  it("returns unavailable when the catalog lookup fails", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?" },
      { hits: [hit()], findError: new Error("mongo down") },
    )
    assert.equal(result.status, "unavailable")
    assert.equal(result.code, "KNOWLEDGE_SOURCE_UNAVAILABLE")
    assert.deepEqual(result.results, [])
  })

  it("replaces an ineligible top-ranked point with the next eligible point", async () => {
    const { result, calls } = await retrieve(
      { question: "Where is the old quarter?", limit: 1 },
      {
        hits: [
          hit({ id: "stale-top", score: 0.99, payload: { contentHash: "stale-hash" } }),
          hit({ id: "eligible", score: 0.9 }),
        ],
      },
    )
    assert.equal(calls.search, 1)
    assert.deepEqual(result.results.map((item) => item.chunkId), ["eligible"])
    assert.equal(result.results[0].sourceUrl, SOURCE_URL)
  })

  it("does not cite another source's text or a stale hash", async () => {
    const alpha = "Alpha quarter notes stay with the alpha source."
    const beta = "Beta market notes stay with the beta source."
    const alphaDoc = source({ sourceText: alpha, title: "Alpha notes" })
    const betaDoc = source({ sourceUrl: OTHER_URL, sourceText: beta, title: "Beta notes" })
    const drifted = source({
      sourceUrl: "https://example.com/guides/drift",
      title: "Drifted notes",
      sourceText: "Different stored prose.",
      contentHash: alphaDoc.contentHash,
    })
    const { result } = await retrieve(
      { question: "Which notes stay with which source?" },
      {
        hits: [
          hit({
            id: "foreign-text",
            score: 0.99,
            payload: {
              text: chunkGuide(beta)[0],
              sourceUrl: SOURCE_URL,
              title: "Beta notes",
              contentHash: alphaDoc.contentHash,
            },
          }),
          hit({
            id: "stale-text",
            score: 0.98,
            payload: {
              text: chunkGuide(alpha)[0],
              sourceUrl: SOURCE_URL,
              contentHash: "not-the-alpha-hash",
            },
          }),
          hit({
            id: "drifted-text",
            score: 0.97,
            payload: {
              text: chunkGuide(alpha)[0],
              sourceUrl: drifted.sourceUrl,
              title: "Alpha notes",
              contentHash: alphaDoc.contentHash,
            },
          }),
          hit({
            id: "real-alpha",
            score: 0.9,
            payload: {
              text: chunkGuide(alpha)[0],
              sourceUrl: SOURCE_URL,
              title: "Beta notes",
              contentHash: alphaDoc.contentHash,
            },
          }),
        ],
        sources: [alphaDoc, betaDoc, drifted],
      },
    )
    assert.equal(result.status, "ok")
    assert.deepEqual(
      result.results.map((item) => ({ text: item.text, sourceTitle: item.sourceTitle, sourceUrl: item.sourceUrl })),
      [{ text: chunkGuide(alpha)[0], sourceTitle: "Alpha notes", sourceUrl: SOURCE_URL }],
    )
  })

  it("keeps one copy of a duplicate point id and still returns the next chunk", async () => {
    const { result } = await retrieve(
      { question: "Where is the old quarter?", limit: 2 },
      {
        hits: [hit({ id: "same", score: 0.91 }), hit({ id: "same", score: 0.99 }), hit({ id: "next", score: 0.8 })],
      },
    )
    assert.deepEqual(
      result.results.map((item) => ({ chunkId: item.chunkId, score: item.score })),
      [
        { chunkId: "same", score: 0.99 },
        { chunkId: "next", score: 0.8 },
      ],
    )
  })

  it("reads another search page until the result limit is filled", async () => {
    const junk = Array.from({ length: SEARCH_PAGE_SIZE }, (_, index) =>
      hit({ id: `junk-${index}`, score: 0.99, payload: { contentHash: "stale-hash" } }),
    )
    const good = Array.from({ length: DEFAULT_RETRIEVAL_LIMIT }, (_, index) => hit({ id: `good-${index}`, score: 0.8 - index / 100 }))
    const { result, calls } = await retrieve({ question: "Where is the old quarter?", limit: DEFAULT_RETRIEVAL_LIMIT }, { hits: [...junk, ...good] })
    assert.equal(calls.search, 2)
    assert.deepEqual(
      calls.queries.map((query) => query.offset),
      [0, SEARCH_PAGE_SIZE],
    )
    assert.ok(calls.queries.every((query) => query.limit === SEARCH_PAGE_SIZE && query.scoreFloor === 0.35))
    assert.deepEqual(
      result.results.map((item) => item.chunkId),
      good.map((item) => item.id),
    )
  })

  it("drops malformed scores and returns an empty success when nothing remains", async () => {
    const malformed = [Number.NaN, null, "0.99", Number.POSITIVE_INFINITY, undefined, {}, [], -1].map((score, index) =>
      hit({ id: `bad-${index}`, score }),
    )
    const none = await retrieve({ question: "Where is the old quarter?" }, { hits: malformed.slice(0, 2) })
    assert.equal(none.result.status, "ok")
    assert.equal(none.result.code, null)
    assert.deepEqual(none.result.results, [])
    assert.equal(none.calls.find, 0)
    assert.equal(none.calls.search, 1)

    const later = await retrieve({ question: "Where is the old quarter?" }, { hits: [...malformed, hit({ id: "kept", score: 0.9 })] })
    assert.equal(later.calls.search, 2)
    assert.deepEqual(later.result.results.map((item) => item.chunkId), ["kept"])
  })

  it("keeps a real ingestion chunk at the chunk boundary and drops longer or unsplit text", async () => {
    const raw = "A".repeat(GUIDE_CHUNK_LIMIT)
    const pieces = chunkGuide(raw)
    assert.ok(pieces.length > 1)
    assert.ok(pieces.every((piece) => piece.length <= GUIDE_CHUNK_LIMIT))
    assert.equal(Math.max(...pieces.map((piece) => piece.length)), 1000)
    const doc = source({ sourceText: raw, title: "Boundary notes" })
    const { result } = await retrieve(
      { question: "Where is the boundary chunk?" },
      {
        hits: [
          hit({
            id: "over",
            score: 0.99,
            payload: { text: "B".repeat(GUIDE_CHUNK_LIMIT + 1), contentHash: doc.contentHash },
          }),
          hit({
            id: "unsplit",
            score: 0.98,
            payload: { text: raw, contentHash: doc.contentHash },
          }),
          hit({
            id: "boundary",
            score: 0.97,
            payload: { text: pieces[0], contentHash: doc.contentHash },
          }),
        ],
        sources: [doc],
      },
    )
    assert.deepEqual(result.results.map((item) => item.chunkId), ["boundary"])
    assert.equal(result.results[0].text, pieces[0])
    assert.equal(result.results[0].sourceTitle, "Boundary notes")
    assert.equal(Object.hasOwn(result.results[0], "sourceText"), false)
  })

  it("stops after the search page cap and reports a later page error as unavailable", async () => {
    const junk = Array.from({ length: SEARCH_PAGE_SIZE * MAX_SEARCH_PAGES + 1 }, (_, index) =>
      index < SEARCH_PAGE_SIZE * MAX_SEARCH_PAGES
        ? hit({ id: `junk-${index}`, score: 0.99, payload: { contentHash: "stale-hash" } })
        : hit({ id: "beyond-cap", score: 0.99 }),
    )
    const capped = await retrieve({ question: "Where is the old quarter?" }, { hits: junk })
    assert.equal(capped.calls.search, MAX_SEARCH_PAGES)
    assert.deepEqual(
      capped.calls.queries.map((query) => query.offset),
      [0, SEARCH_PAGE_SIZE, SEARCH_PAGE_SIZE * 2],
    )
    assert.ok(capped.calls.queries.every((query) => query.limit === SEARCH_PAGE_SIZE))
    assert.equal(capped.result.status, "ok")
    assert.deepEqual(capped.result.results, [])

    const failed = await retrieve(
      { question: "Where is the old quarter?" },
      {
        hits: junk.slice(0, SEARCH_PAGE_SIZE),
        searchError: (attempt) => (attempt === 2 ? Object.assign(new Error("slow"), { name: "TimeoutError" }) : null),
      },
    )
    assert.equal(failed.result.status, "unavailable")
    assert.equal(failed.result.code, "QDRANT_TIMEOUT")
    assert.deepEqual(failed.result.results, [])
    assert.equal(failed.calls.search, 2)
  })
})
