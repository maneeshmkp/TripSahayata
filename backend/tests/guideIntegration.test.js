import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parseAgentIntent } from "../services/aiAgent/agentIntent.js"
import { runTravelAgent } from "../services/aiAgent/agentService.js"
import { compactTripContext } from "../services/aiAgent/tripContext.js"
import { runCopilotChat } from "../services/copilot/copilotService.js"
import { answerGuideQuestion, composeGuideAnswer, GUIDE_PASSAGE_END, GUIDE_PASSAGE_START, guideAgentTurn } from "../services/knowledge/guideAnswer.js"
import { knowledgeRetrievalEnabled } from "../services/knowledge/guideQuestion.js"
import { retrieveGuides } from "../services/knowledge/guideRetrieval.js"
import { chunkGuide, contentHash } from "../services/knowledge/guideText.js"

const KEY = "tripsahayata:guide:jammu-kashmir-vaishno-devi"
const DESTINATION = "Jammu & Kashmir, India"
const TITLE = "Jammu Kashmir & Vaishno Devi Spiritual + Scenic Trip"
const HISTORICAL = "The group estimated the historical cost at approximately ₹9,000–₹10,000 per person. That figure is their estimate. It is not a verified price and it is not a current fare."
const QUESTION = "What is this destination known for?"
const TRIP_ID = "64b0000000000000000000aa"
const USER_ID = "64b000000000000000000001"
const VECTOR = [0.1, 0.2, 0.3]
const EXISTING_REPLY = "I can help with the saved trip. Ask me to check the weather or open the map."

function savedFlags() {
  return {
    retrieval: process.env.KNOWLEDGE_RETRIEVAL_ENABLED,
    ingest: process.env.KNOWLEDGE_INGEST_ENABLED,
    publish: process.env.KNOWLEDGE_PUBLISH_ENABLED,
    createCollection: process.env.QDRANT_CREATE_COLLECTION,
    dimensions: process.env.EMBEDDING_DIMENSIONS,
    floor: process.env.KNOWLEDGE_SCORE_FLOOR,
  }
}

async function withGuideEnv(retrieval, fn) {
  const previous = savedFlags()
  if (retrieval == null) delete process.env.KNOWLEDGE_RETRIEVAL_ENABLED
  else process.env.KNOWLEDGE_RETRIEVAL_ENABLED = retrieval
  process.env.EMBEDDING_DIMENSIONS = "3"
  process.env.KNOWLEDGE_SCORE_FLOOR = "0.35"
  try {
    return await fn()
  } finally {
    for (const [name, value] of Object.entries({
      KNOWLEDGE_RETRIEVAL_ENABLED: previous.retrieval,
      KNOWLEDGE_INGEST_ENABLED: previous.ingest,
      KNOWLEDGE_PUBLISH_ENABLED: previous.publish,
      QDRANT_CREATE_COLLECTION: previous.createCollection,
      EMBEDDING_DIMENSIONS: previous.dimensions,
      KNOWLEDGE_SCORE_FLOOR: previous.floor,
    })) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

function publishedRecord(overrides = {}) {
  return {
    sourceKey: KEY,
    title: TITLE,
    destination: DESTINATION,
    language: "en",
    verificationStatus: "verified",
    publicationStatus: "published",
    sourceText: HISTORICAL,
    contentHash: contentHash(HISTORICAL),
    ...overrides,
  }
}

function indexedHit(text = chunkGuide(HISTORICAL)[0]) {
  return {
    id: "chunk-1",
    score: 0.69,
    payload: {
      text,
      sourceKey: KEY,
      destination: DESTINATION,
      language: "en",
      chunkIndex: 0,
      contentHash: contentHash(HISTORICAL),
      verificationStatus: "verified",
      publicationStatus: "published",
    },
  }
}

function mockedRetrieve({ hits = [indexedHit()], sources = [publishedRecord()], searchError, explode } = {}) {
  const calls = []
  const retrieve = async (input) => {
    calls.push(input)
    if (explode) throw explode
    return retrieveGuides(input, {
      embedTexts: async () => [VECTOR],
      searchPoints: async () => {
        if (searchError) throw searchError
        return hits
      },
      findSources: async (identities) => sources.filter((doc) => identities.includes(doc.sourceKey || doc.sourceUrl)),
    })
  }
  return { retrieve, calls }
}

function existingTrip() {
  return {
    _id: TRIP_ID,
    destination: DESTINATION,
    title: "Existing trip",
    days: [{ dayNumber: 1, activities: [{ _id: "a1", name: "Existing activity", time: "10:00", category: "sightseeing", cost: 20 }] }],
  }
}

async function askAgent(retrieve) {
  const itinerary = existingTrip()
  const snapshot = JSON.parse(JSON.stringify(itinerary))
  const calls = { loads: 0, selector: 0 }
  const data = await runTravelAgent({
    userId: USER_ID,
    tripId: TRIP_ID,
    message: QUESTION,
    retrieve,
    loadTrip: async (userId, tripId) => {
      calls.loads += 1
      assert.equal(userId, USER_ID)
      assert.equal(String(tripId), TRIP_ID)
      return { itinerary, bookings: [], expenses: null, context: compactTripContext({ itinerary, bookings: [] }) }
    },
    selectTool: async () => {
      calls.selector += 1
      return null
    },
  })
  assert.deepEqual(itinerary, snapshot)
  return { data, calls }
}

function chatMessages() {
  return [{ role: "user", content: QUESTION }]
}

async function askCopilot(retrieve, llm) {
  return runCopilotChat({
    messages: chatMessages(),
    itinerarySnapshot: { destination: DESTINATION, title: "Existing trip" },
    retrieve,
    llm,
  })
}

function assertNotPresentedAsCurrentFact(result) {
  assert.equal(result.planDraft, null)
  assert.equal(result.itineraryUpdated, false)
  assert.equal(result.itinerary, undefined)
  assert.equal(result.cards.length, 0)
  assert.equal(result.quickActions.some((action) => action.id === "generate_itinerary"), false)
  const attached = JSON.stringify({
    planDraft: result.planDraft,
    cards: result.cards,
    quickActions: result.quickActions,
    itinerary: result.itinerary,
  })
  assert.equal(attached.includes("9000"), false)
  assert.equal(attached.includes("10,000"), false)
}

describe("guide retrieval in the application flow", () => {
  it("leaves the existing copilot reply unchanged while retrieval is disabled", async () => {
    const previous = savedFlags()
    await withGuideEnv(null, async () => {
    assert.equal(knowledgeRetrievalEnabled(undefined), false)
    assert.equal(knowledgeRetrievalEnabled("false"), false)
    assert.equal(knowledgeRetrievalEnabled("TRUE"), false)
    })
    for (const flag of [null, "false"]) {
      await withGuideEnv(flag, async () => {
        assert.equal(knowledgeRetrievalEnabled(), false)
        assert.equal(parseAgentIntent(QUESTION).name, "unknown")
        const { retrieve, calls } = mockedRetrieve()
        let llmCalls = 0
        const result = await askCopilot(retrieve, async () => {
          llmCalls += 1
          return {
            demo: true,
            parsed: {
              reply: EXISTING_REPLY,
              planDraft: null,
              toolCalls: [],
              followUps: ["Show weather?"],
              quickActions: [],
              cards: [],
            },
          }
        })
        assert.equal(calls.length, 0)
        assert.equal(llmCalls, 1)
        assert.equal(result.demo, true)
        assert.equal(result.reply, EXISTING_REPLY)
        assert.equal(result.citations, undefined)
        assert.equal(result.knowledge, undefined)
        assert.equal(result.reply.includes(KEY), false)
        assert.equal(result.reply.includes("published travel guides"), false)
        assertNotPresentedAsCurrentFact(result)
      })
    }
    assert.equal(process.env.KNOWLEDGE_INGEST_ENABLED, previous.ingest)
    assert.equal(process.env.KNOWLEDGE_PUBLISH_ENABLED, previous.publish)
    assert.equal(process.env.QDRANT_CREATE_COLLECTION, previous.createCollection)
  })

  it("passes a published first-party citation through copilot and the agent guide turn", async () => {
    const chunk = chunkGuide(HISTORICAL)
    assert.equal(chunk.length, 1)
    await withGuideEnv("true", async () => {
      assert.equal(parseAgentIntent(QUESTION).name, "get_guide")
      assert.equal(parseAgentIntent(QUESTION).mode, "read")
      const { retrieve, calls } = mockedRetrieve()
      let llmCalls = 0
      const result = await askCopilot(retrieve, async () => {
        llmCalls += 1
        return { demo: false, parsed: { reply: "This should not replace the guide." } }
      })
      const turn = guideAgentTurn(
        await answerGuideQuestion({ question: QUESTION, destination: DESTINATION, retrieve }),
        { lastIntent: "get_guide" },
      )
      assert.equal(llmCalls, 0)
      assert.equal(calls.length, 2)
      assert.deepEqual(calls[0], { question: QUESTION, destination: DESTINATION })
      assert.equal(result.demo, false)
      assert.match(result.reply, /reference material only/)
      assert.match(result.reply, /have not changed the itinerary/)
      assert.match(result.reply, /₹9,000–₹10,000/)
      assert.match(result.reply, /not a verified price/)
      assert.match(result.reply, /not a current fare/)
      assert.match(result.reply, new RegExp(`Source: ${TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} — ${KEY}`))
      assert.equal(result.reply.includes(chunk[0]), true)
      assert.equal(result.reply.includes("http"), false)
      assert.deepEqual(result.citations, [{ sourceTitle: TITLE, sourceKey: KEY }])
      assert.deepEqual(result.knowledge, { status: "ok" })
      assertNotPresentedAsCurrentFact(result)
      assert.equal(turn.tool, "getGuide")
      assert.equal(turn.preview, undefined)
      assert.equal(turn.operations, undefined)
      assert.equal(turn.knowledge.status, "ok")
      assert.deepEqual(turn.citations, [{ sourceTitle: TITLE, sourceKey: KEY }])
      assert.equal(turn.reply.includes("http"), false)
      assert.match(turn.reply, /not a current fare/)
    })
  })

  it("keeps unpublished, unverified, hash-mismatched, and chunk-mismatched sources out of the reply", async () => {
    const cases = [
      publishedRecord({ verificationStatus: "pending" }),
      publishedRecord({ verificationStatus: "verified", publicationStatus: "unpublished" }),
      publishedRecord({ contentHash: "different-hash" }),
      publishedRecord(),
    ]
    const chunkMismatch = indexedHit("A sentence that was never stored in the guide.")
    await withGuideEnv("true", async () => {
      for (const [index, source] of cases.entries()) {
        const mismatch = index === 3
        const { retrieve } = mockedRetrieve({
          hits: [mismatch ? chunkMismatch : indexedHit()],
          sources: [source],
        })
        let llmCalls = 0
        const result = await askCopilot(retrieve, async () => {
          llmCalls += 1
          throw new Error("llm should not run")
        })
        const turn = guideAgentTurn(
          await answerGuideQuestion({ question: QUESTION, destination: DESTINATION, retrieve }),
          { lastIntent: "get_guide" },
        )
        assert.equal(llmCalls, 0)
        assert.equal(result.demo, false)
        assert.match(result.reply, /didn't find a relevant published guide/)
        assert.equal(result.reply.includes(KEY), false)
        assert.equal(result.reply.includes("9000"), false)
        assert.equal(result.reply.includes("http"), false)
        assert.deepEqual(result.citations, [])
        assert.deepEqual(result.knowledge, { status: "empty" })
        assert.deepEqual(turn.citations, [])
        assert.equal(turn.knowledge.status, "empty")
        assertNotPresentedAsCurrentFact(result)
      }
    })
  })

  it("returns no fabricated citation when retrieval is empty or fails", async () => {
    await withGuideEnv("true", async () => {
      const empty = mockedRetrieve({ hits: [], sources: [] })
      const failed = mockedRetrieve({ searchError: Object.assign(new Error("qdrant down"), { code: "QDRANT_TIMEOUT" }) })
      const thrown = mockedRetrieve({ explode: new Error("sk-live-secret") })
      let llmCalls = 0
      const llm = async () => {
        llmCalls += 1
        throw new Error("llm should not run")
      }
      const emptyResult = await askCopilot(empty.retrieve, llm)
      const failedResult = await askCopilot(failed.retrieve, llm)
      const thrownResult = await askCopilot(thrown.retrieve, llm)
      assert.equal(llmCalls, 0)
      assert.match(emptyResult.reply, /didn't find a relevant published guide/)
      assert.match(failedResult.reply, /Guide lookup is unavailable/)
      assert.match(thrownResult.reply, /Guide lookup is unavailable/)
      assert.deepEqual(emptyResult.citations, [])
      assert.deepEqual(emptyResult.knowledge, { status: "empty" })
      assert.deepEqual(failedResult.citations, [])
      assert.deepEqual(failedResult.knowledge, { status: "unavailable" })
      for (const result of [emptyResult, failedResult, thrownResult]) {
        assert.equal(result.reply.includes(KEY), false)
        assert.equal(result.reply.includes("9000"), false)
        assert.equal(result.reply.includes("sk-live-secret"), false)
        assert.equal(result.reply.includes("QDRANT_TIMEOUT"), false)
        assert.equal(result.reply.includes("http"), false)
        assertNotPresentedAsCurrentFact(result)
      }
    })
  })

  it("does not select the agent guide tool while retrieval is disabled", async () => {
    await withGuideEnv(null, async () => {
      assert.notEqual(parseAgentIntent(QUESTION).name, "get_guide")
      const { retrieve, calls } = mockedRetrieve()
      const agent = await askAgent(retrieve)
      assert.equal(calls.length, 0)
      assert.equal(agent.calls.loads, 0)
      assert.equal(agent.calls.selector, 1)
      assert.equal(agent.data.handled, false)
      assert.equal(agent.data.tool, undefined)
      assert.equal(agent.data.citations, undefined)
      assert.equal(JSON.stringify(agent.data).includes(KEY), false)
    })
  })

  it("returns the published guide citation from the agent response contract", async () => {
    const chunk = chunkGuide(HISTORICAL)
    assert.equal(chunk.length, 1)
    assert.equal(chunk[0], HISTORICAL)
    await withGuideEnv("true", async () => {
      assert.equal(parseAgentIntent(QUESTION).name, "get_guide")
      const { retrieve, calls } = mockedRetrieve()
      const agent = await askAgent(retrieve)
      const response = { success: true, data: agent.data }
      assert.equal(agent.calls.loads, 1)
      assert.equal(agent.calls.selector, 0)
      assert.equal(calls.length, 1)
      assert.deepEqual(calls[0], { question: QUESTION, destination: DESTINATION })
      assert.equal(response.success, true)
      assert.equal(response.data.handled, true)
      assert.equal(response.data.tool, "getGuide")
      assert.equal(response.data.conversation.lastIntent, "get_guide")
      assert.equal(response.data.preview, undefined)
      assert.equal(response.data.operations, undefined)
      assert.equal(response.data.itinerary, undefined)
      assert.deepEqual(response.data.knowledge, { status: "ok" })
      assert.deepEqual(response.data.citations, [{ sourceTitle: TITLE, sourceKey: KEY }])
      assert.equal(response.data.citations.some((item) => Object.hasOwn(item, "sourceUrl")), false)
      assert.equal(response.data.reply.includes(HISTORICAL), true)
      assert.match(response.data.reply, /reference material only/)
      assert.match(response.data.reply, /not a verified price/)
      assert.match(response.data.reply, /not a current fare/)
      assert.match(response.data.reply, new RegExp(`Source: ${TITLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} — ${KEY}`))
      assert.equal(response.data.reply.includes("http"), false)
    })
  })

  it("keeps an ineligible or failed guide lookup out of the agent citation list", async () => {
    await withGuideEnv("true", async () => {
      const unpublished = await askAgent(mockedRetrieve({
        sources: [publishedRecord({ publicationStatus: "unpublished" })],
      }).retrieve)
      const failed = await askAgent(mockedRetrieve({
        searchError: Object.assign(new Error("qdrant down"), { code: "QDRANT_TIMEOUT" }),
      }).retrieve)
      assert.equal(unpublished.data.tool, "getGuide")
      assert.deepEqual(unpublished.data.knowledge, { status: "empty" })
      assert.deepEqual(unpublished.data.citations, [])
      assert.equal(unpublished.data.reply.includes(KEY), false)
      assert.equal(unpublished.data.reply.includes("9000"), false)
      assert.deepEqual(failed.data.knowledge, { status: "unavailable" })
      assert.deepEqual(failed.data.citations, [])
      assert.equal(failed.data.reply.includes("QDRANT_TIMEOUT"), false)
      assert.equal(failed.data.reply.includes("http"), false)
      assert.equal(failed.data.preview, undefined)
    })
  })
})

const STORED_HASH = "2de6d954f2769d87aa549d57a5f860d6b6ba06ce227675af889ecab277688b22"
const OTHER_KEY = "tripsahayata:guide:not-this-guide"
const FABRICATED_URL = "https://example.invalid/not-a-tripsahayata-guide"

function storedGuide() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../knowledge/jammu-kashmir-vaishno-devi.corpus.json")
  const source = JSON.parse(readFileSync(file, "utf8")).sources[0]
  const text = source.text
  const chunks = chunkGuide(text)
  const hash = contentHash(text)
  return {
    source,
    text,
    chunks,
    hash,
    record: publishedRecord({
      sourceText: text,
      contentHash: hash,
      title: source.title,
      destination: source.destination,
      language: source.language,
      sourceKey: source.sourceKey,
    }),
  }
}

function storedHits(chunks, hash, overridesFor) {
  return chunks.map((text, index) => {
    const payload = {
      text,
      sourceKey: KEY,
      destination: DESTINATION,
      language: "en",
      chunkIndex: index,
      contentHash: hash,
      ...(overridesFor ? overridesFor(text, index) : {}),
    }
    return { id: `stored-chunk-${index}`, score: 0.9 - index / 100, payload }
  })
}

function quotedPassages(reply) {
  const marker = `${GUIDE_PASSAGE_END}\n`
  return reply.split(GUIDE_PASSAGE_START).slice(1).map((part) => {
    const end = part.indexOf(marker)
    assert.notEqual(end, -1)
    const body = part.slice(0, end)
    const sourceLine = part.slice(end + marker.length).split("\n")[0]
    const text = body.replace(/^\n\d+\. /, "").replace(/\n$/, "")
    return { text, sourceLine }
  })
}

function assertExactCitations(results, chunks) {
  assert.equal(results.length, chunks.length)
  results.forEach((result, index) => {
    assert.equal(result.text, chunks[index])
    assert.equal(result.sourceKey, KEY)
    assert.equal(result.destination, DESTINATION)
    assert.equal(result.language, "en")
    assert.equal(Object.hasOwn(result, "sourceUrl"), false)
  })
}

describe("stored guide citation text", () => {
  it("returns every stored chunk with its source key, hash, destination, and language", async () => {
    const stored = storedGuide()
    assert.equal(stored.chunks.length, 3)
    assert.equal(stored.hash, STORED_HASH)
    assert.equal(stored.record.contentHash, STORED_HASH)
    assert.equal(stored.source.sourceKey, KEY)
    assert.equal(stored.source.destination, DESTINATION)
    assert.equal(stored.source.language, "en")
    await withGuideEnv("true", async () => {
      const { retrieve } = mockedRetrieve({
        hits: storedHits(stored.chunks, stored.hash),
        sources: [stored.record],
      })
      const retrieval = await retrieve({ question: QUESTION, destination: DESTINATION, language: "en" })
      const answer = composeGuideAnswer(retrieval)
      const turn = guideAgentTurn(answer, { lastIntent: "get_guide" })
      assert.equal(retrieval.status, "ok")
      assertExactCitations(retrieval.results, stored.chunks)
      assert.equal(retrieval.results.every((result) => stored.chunks.includes(result.text)), true)
      const passages = quotedPassages(answer.reply)
      assert.deepEqual(passages.map((item) => item.text), stored.chunks)
      assert.deepEqual(passages.map((item) => item.sourceLine), stored.chunks.map(() => `Source: ${TITLE} — ${KEY}`))
      assert.deepEqual(turn.citations, stored.chunks.map(() => ({ sourceTitle: TITLE, sourceKey: KEY })))
      assert.equal(turn.citations.some((item) => Object.hasOwn(item, "sourceUrl")), false)
      assert.equal(turn.knowledge.status, "ok")
      assert.equal(answer.reply.includes(FABRICATED_URL), false)
    })
  })

  it("drops altered chunk text, a mismatched hash, the wrong source key, and a fabricated URL", async () => {
    const stored = storedGuide()
    const altered = `${stored.chunks[0]} This sentence was not stored.`
    const wrongHash = "f".repeat(64)
    assert.notEqual(wrongHash, STORED_HASH)
    const cases = [
      {
        hits: storedHits(stored.chunks, stored.hash, (text, index) => (index === 0 ? { text: altered } : {})),
        sources: [stored.record],
        texts: stored.chunks.slice(1),
      },
      {
        hits: storedHits(stored.chunks, wrongHash),
        sources: [stored.record],
        texts: [],
      },
      {
        hits: storedHits(stored.chunks, wrongHash),
        sources: [publishedRecord({ ...stored.record, contentHash: wrongHash })],
        texts: [],
      },
      {
        hits: storedHits(stored.chunks, stored.hash, () => ({ sourceKey: OTHER_KEY })),
        sources: [stored.record],
        texts: [],
      },
      {
        hits: storedHits(stored.chunks, stored.hash, (text, index) => (index === 1 ? { sourceKey: OTHER_KEY } : {})),
        sources: [stored.record],
        texts: [stored.chunks[0], stored.chunks[2]],
      },
      {
        hits: storedHits(stored.chunks, stored.hash, () => ({ sourceKey: undefined, sourceUrl: FABRICATED_URL })),
        sources: [stored.record],
        texts: [],
      },
      {
        hits: storedHits(stored.chunks, stored.hash, () => ({ sourceUrl: FABRICATED_URL })),
        sources: [stored.record],
        texts: [],
      },
    ]
    await withGuideEnv("true", async () => {
      for (const item of cases) {
        const { retrieve } = mockedRetrieve({ hits: item.hits, sources: item.sources })
        const retrieval = await retrieve({ question: QUESTION, destination: DESTINATION, language: "en" })
        const answer = composeGuideAnswer(retrieval)
        const turn = guideAgentTurn(answer, { lastIntent: "get_guide" })
        assert.equal(retrieval.status, "ok")
        assertExactCitations(retrieval.results, item.texts)
        assert.equal(answer.reply.includes(altered), false)
        assert.equal(answer.reply.includes(FABRICATED_URL), false)
        assert.equal(answer.reply.includes(OTHER_KEY), false)
        assert.equal(answer.reply.includes("http"), false)
        assert.equal(turn.citations.length, item.texts.length)
        assert.equal(turn.citations.every((citation) => citation.sourceKey === KEY && !Object.hasOwn(citation, "sourceUrl")), true)
        if (!item.texts.length) assert.equal(turn.knowledge.status, "empty")
      }
      const mixed = composeGuideAnswer({
        status: "ok",
        results: [{
          text: stored.chunks[0],
          sourceTitle: TITLE,
          sourceKey: KEY,
          sourceUrl: FABRICATED_URL,
          destination: DESTINATION,
          language: "en",
        }],
      })
      assert.deepEqual(mixed.citations, [])
      assert.equal(mixed.reply.includes(FABRICATED_URL), false)
      assert.equal(mixed.reply.includes(stored.chunks[0]), false)
    })
  })
})
