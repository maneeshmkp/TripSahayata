import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import KnowledgeSource from "../models/KnowledgeSource.js"
import { compareGuidePoints, validateCorpusDocument } from "../services/knowledge/corpusValidation.js"
import { composeGuideAnswer } from "../services/knowledge/guideAnswer.js"
import { ingestGuide, validateGuideInput } from "../services/knowledge/guideKnowledge.js"
import { retrieveGuides } from "../services/knowledge/guideRetrieval.js"
import { chunkGuide, contentHash, publishIdentity, resolveGuideIdentity } from "../services/knowledge/guideText.js"
import { knowledgeJobId } from "../jobs/knowledgeIngestJob.js"

const KEY = "tripsahayata:guide:jammu-kashmir-vaishno-devi"
const DESTINATION = "Jammu & Kashmir, India"
const TEXT = "A group of eight friends reported this route from Katra to Pahalgam."
const URL = "https://example.com/guides/sample"
const VECTOR = [0.1, 0.2, 0.3]

const firstParty = {
  sourceKey: KEY,
  title: "Jammu and Kashmir narrative",
  destination: DESTINATION,
  language: "en",
  licenseNote: "Permission covers this narrative only and does not verify or publish it.",
  verificationStatus: "verified",
  text: TEXT,
}

function approvedSource(overrides = {}) {
  return {
    sourceUrl: URL,
    title: "Sample visitor notes",
    destination: "Sample City",
    language: "en",
    licenseNote: "Example license",
    verificationStatus: "verified",
    text: TEXT,
    ...overrides,
  }
}

function memoryStore() {
  const calls = []
  return {
    calls,
    async ensureCollection() {},
    async countPoints(filter) {
      calls.push(filter)
      return 0
    },
    async deletePoints() {},
    async upsertPoints(points) {
      this.points = points
    },
  }
}

async function withIngest(fn) {
  const previous = process.env.KNOWLEDGE_INGEST_ENABLED
  process.env.KNOWLEDGE_INGEST_ENABLED = "true"
  try {
    return await fn()
  } finally {
    if (previous === undefined) delete process.env.KNOWLEDGE_INGEST_ENABLED
    else process.env.KNOWLEDGE_INGEST_ENABLED = previous
  }
}

async function retrieve(input, { hits, sources }) {
  const previousDimensions = process.env.EMBEDDING_DIMENSIONS
  const previousFloor = process.env.KNOWLEDGE_SCORE_FLOOR
  process.env.EMBEDDING_DIMENSIONS = "3"
  process.env.KNOWLEDGE_SCORE_FLOOR = "0.35"
  const queries = []
  try {
    return await retrieveGuides(input, {
      embedTexts: async () => [VECTOR],
      searchPoints: async () => hits,
      findSources: async (identities) => {
        queries.push(identities)
        return sources
      },
    })
  } finally {
    if (previousDimensions === undefined) delete process.env.EMBEDDING_DIMENSIONS
    else process.env.EMBEDDING_DIMENSIONS = previousDimensions
    if (previousFloor === undefined) delete process.env.KNOWLEDGE_SCORE_FLOOR
    else process.env.KNOWLEDGE_SCORE_FLOOR = previousFloor
  }
}

describe("first-party guide identity", () => {
  it("accepts the Jammu and Kashmir source key and keeps URL checks strict", () => {
    assert.deepEqual(resolveGuideIdentity({ sourceKey: KEY }), { sourceUrl: "", sourceKey: KEY })
    assert.deepEqual(publishIdentity(KEY), { sourceKey: KEY })
    assert.deepEqual(publishIdentity("HTTPS://Example.COM:443/guides/sample/"), { sourceUrl: URL })
    assert.equal(resolveGuideIdentity({ sourceUrl: "https://example.com/guides/sample/" }).sourceUrl, URL)
    assert.throws(() => resolveGuideIdentity({ sourceKey: "tripsahayata:guide:short" }), (err) => err.code === "KNOWLEDGE_SOURCE_KEY_INVALID")
    assert.throws(() => resolveGuideIdentity({ sourceUrl: KEY }), (err) => err.code === "KNOWLEDGE_URL_INVALID")
    assert.throws(() => resolveGuideIdentity({ sourceUrl: URL, sourceKey: KEY }), (err) => err.code === "KNOWLEDGE_IDENTITY_MIXED")
    assert.throws(() => resolveGuideIdentity({}), (err) => err.code === "KNOWLEDGE_IDENTITY_MISSING")
    assert.notEqual(knowledgeJobId(KEY, "hash"), knowledgeJobId(URL, "hash"))
  })

  it("rejects mixed identities, missing identities, and private fields before ingestion", async () => {
    const corpus = {
      sources: [
        approvedSource(),
        approvedSource({ sourceUrl: "https://example.com/guides/other" }),
        approvedSource({ sourceKey: KEY }),
      ],
    }
    const mixed = validateCorpusDocument(corpus)
    assert.equal(mixed.ok, false)
    assert.equal(mixed.errors.some((error) => error.code === "CORPUS_IDENTITY_MIXED"), true)

    const missing = validateCorpusDocument({
      sources: [approvedSource({ sourceUrl: undefined }), approvedSource(), approvedSource({ sourceUrl: "https://example.com/guides/third" })],
    })
    assert.equal(missing.ok, false)
    assert.equal(missing.errors.some((error) => error.code === "KNOWLEDGE_IDENTITY_MISSING"), true)

    await assert.rejects(() => ingestGuide({ ...firstParty, userId: "user-1" }), (err) => err.code === "KNOWLEDGE_PRIVATE_REJECTED")
    await assert.rejects(() => ingestGuide({ ...firstParty, memories: ["private"] }), (err) => err.code === "KNOWLEDGE_PRIVATE_REJECTED")
    await assert.rejects(() => ingestGuide({ ...firstParty, verificationStatus: "pending" }), (err) => err.code === "KNOWLEDGE_NOT_VERIFIED")
    const external = validateGuideInput(approvedSource())
    assert.equal(external.sourceUrl, URL)
    assert.equal(external.sourceKey, "")
  })

  it("keeps permission, verification, and publication separate for a verified first-party source", async () => {
    const saved = []
    const store = memoryStore()
    const result = await withIngest(() => ingestGuide(firstParty, {
      qdrant: store,
      embedTexts: async (chunks) => chunks.map(() => [0.2, 0.3]),
      saveSource: async (record) => {
        saved.push(record)
        return { _id: "source-1" }
      },
    }))
    assert.equal(result.publicationStatus, "unpublished")
    assert.equal(saved[0].verificationStatus, "verified")
    assert.equal(saved[0].publicationStatus, "unpublished")
    assert.equal(saved[0].licenseNote, firstParty.licenseNote)
    assert.equal(saved[0].sourceKey, KEY)
    assert.equal(Object.hasOwn(saved[0], "sourceUrl"), false)
    assert.equal(store.points[0].payload.sourceKey, KEY)
    assert.equal(Object.hasOwn(store.points[0].payload, "sourceUrl"), false)
    assert.equal(store.calls[0].must[0].key, "sourceKey")
  })

  it("cites a published first-party chunk by source key and still cites external URLs", async () => {
    const chunk = chunkGuide(TEXT)[0]
    const hash = contentHash(TEXT)
    const basePayload = {
      text: chunk,
      title: "Indexed title",
      destination: DESTINATION,
      language: "en",
      chunkIndex: 0,
      contentHash: hash,
    }
    const record = {
      sourceKey: KEY,
      title: "Jammu and Kashmir narrative",
      destination: DESTINATION,
      language: "en",
      verificationStatus: "verified",
      publicationStatus: "published",
      sourceText: TEXT,
      contentHash: hash,
    }
    const cited = await retrieve(
      { question: "What route did this group report?", destination: DESTINATION },
      { hits: [{ id: "chunk-1", score: 0.91, payload: { ...basePayload, sourceKey: KEY } }], sources: [record] },
    )
    assert.equal(cited.results[0].sourceKey, KEY)
    assert.equal(Object.hasOwn(cited.results[0], "sourceUrl"), false)
    const answer = composeGuideAnswer(cited)
    assert.equal(answer.citations[0].sourceKey, KEY)
    assert.equal(Object.hasOwn(answer.citations[0], "sourceUrl"), false)
    assert.match(answer.reply, new RegExp(`Source: Jammu and Kashmir narrative — ${KEY}`))
    assert.equal(answer.reply.includes("http"), false)

    const external = await retrieve(
      { question: "What route did this group report?" },
      {
        hits: [{ id: "chunk-2", score: 0.91, payload: { ...basePayload, destination: "Sample City", sourceUrl: URL } }],
        sources: [{
          sourceUrl: URL,
          title: "Sample visitor notes",
          destination: "Sample City",
          language: "en",
          verificationStatus: "verified",
          publicationStatus: "published",
          sourceText: TEXT,
          contentHash: hash,
        }],
      },
    )
    assert.equal(external.results[0].sourceUrl, URL)
    const externalAnswer = composeGuideAnswer(external)
    assert.deepEqual(externalAnswer.citations[0], { sourceTitle: "Sample visitor notes", sourceUrl: URL })
    assert.match(externalAnswer.reply, /Source: Sample visitor notes — https:\/\/example\.com\/guides\/sample/)
  })

  it("drops pending, unpublished, hash-mismatched, and chunk-mismatched passages", async () => {
    const chunk = chunkGuide(TEXT)[0]
    const hash = contentHash(TEXT)
    const hit = {
      id: "chunk-1",
      score: 0.91,
      payload: { text: chunk, sourceKey: KEY, destination: DESTINATION, language: "en", chunkIndex: 0, contentHash: hash },
    }
    const record = {
      sourceKey: KEY,
      title: "Jammu and Kashmir narrative",
      destination: DESTINATION,
      language: "en",
      sourceText: TEXT,
      contentHash: hash,
    }
    const pending = await retrieve({ question: "What route did this group report?" }, {
      hits: [hit],
      sources: [{ ...record, verificationStatus: "pending", publicationStatus: "published" }],
    })
    const unpublished = await retrieve({ question: "What route did this group report?" }, {
      hits: [hit],
      sources: [{ ...record, verificationStatus: "verified", publicationStatus: "unpublished" }],
    })
    const driftedHash = await retrieve({ question: "What route did this group report?" }, {
      hits: [hit],
      sources: [{ ...record, verificationStatus: "verified", publicationStatus: "published", contentHash: "different-hash" }],
    })
    const driftedChunk = await retrieve({ question: "What route did this group report?" }, {
      hits: [{ ...hit, payload: { ...hit.payload, text: "A sentence that was never in the guide." } }],
      sources: [{ ...record, verificationStatus: "verified", publicationStatus: "published" }],
    })
    assert.equal(pending.results.length, 0)
    assert.equal(unpublished.results.length, 0)
    assert.equal(driftedHash.results.length, 0)
    assert.equal(driftedChunk.results.length, 0)

    const compared = compareGuidePoints(
      { ...record, verificationStatus: "verified", publicationStatus: "unpublished", chunkCount: 1 },
      [{ payload: { text: "A sentence that was never in the guide.", sourceKey: KEY, contentHash: "different-hash" } }],
    )
    assert.equal(compared.ok, false)
    assert.equal(compared.retrievalReady, false)
    assert.equal(compared.mismatches.some((item) => item.code === "CORPUS_HASH_MISMATCH"), true)
    assert.equal(compared.mismatches.some((item) => item.code === "CORPUS_TEXT_MISMATCH"), true)
  })

  it("cites the same above-threshold chunks only after the MongoDB record is published", async () => {
    const retrievalFlag = process.env.KNOWLEDGE_RETRIEVAL_ENABLED
    const publishFlag = process.env.KNOWLEDGE_PUBLISH_ENABLED
    const narrative = ["First", "Second", "Third"].map((label) => `${label} ${"route ".repeat(160)}`.trim()).join("\n\n")
    const chunks = chunkGuide(narrative)
    assert.equal(chunks.length, 3)
    const hash = contentHash(narrative)
    const scores = [0.65, 0.67, 0.69]
    const hits = chunks.map((text, index) => ({
      id: `chunk-${index}`,
      score: scores[index],
      payload: {
        text,
        sourceKey: KEY,
        destination: DESTINATION,
        language: "en",
        chunkIndex: index,
        contentHash: hash,
        verificationStatus: "verified",
        publicationStatus: "published",
      },
    }))
    const record = {
      sourceKey: KEY,
      title: "Jammu and Kashmir narrative",
      destination: DESTINATION,
      language: "en",
      verificationStatus: "verified",
      sourceText: narrative,
      contentHash: hash,
    }
    const question = { question: "Describe the firsthand Jammu and Kashmir trip.", destination: DESTINATION, language: "en", limit: 3 }
    const unpublished = await retrieve(question, {
      hits,
      sources: [{ ...record, publicationStatus: "unpublished" }],
    })
    assert.equal(unpublished.status, "ok")
    assert.equal(unpublished.code, null)
    assert.deepEqual(unpublished.results, [])
    assert.equal(composeGuideAnswer(unpublished).status, "empty")

    const published = await retrieve(question, {
      hits,
      sources: [{ ...record, publicationStatus: "published" }],
    })
    assert.equal(published.status, "ok")
    assert.deepEqual(published.results.map((item) => item.score), [0.69, 0.67, 0.65])
    assert.deepEqual(published.results.map((item) => item.sourceKey), [KEY, KEY, KEY])
    assert.equal(published.results.some((item) => Object.hasOwn(item, "sourceUrl")), false)
    const answer = composeGuideAnswer(published)
    assert.equal(answer.citations.length, 3)
    assert.equal(answer.citations.every((item) => item.sourceKey === KEY && !Object.hasOwn(item, "sourceUrl")), true)
    assert.equal(process.env.KNOWLEDGE_RETRIEVAL_ENABLED, retrievalFlag)
    assert.equal(process.env.KNOWLEDGE_PUBLISH_ENABLED, publishFlag)
  })

  it("accepts one verified first-party corpus source and still requires three external sources", () => {
    const first = validateCorpusDocument({ sources: [approvedSource({ sourceUrl: undefined, sourceKey: KEY })] })
    assert.equal(first.ok, true)
    assert.equal(first.reports[0].sourceKey, KEY)
    assert.equal(Object.hasOwn(first.reports[0], "sourceUrl"), false)

    const external = validateCorpusDocument({ sources: [approvedSource()] })
    assert.equal(external.ok, false)
    assert.equal(external.errors.some((error) => error.code === "CORPUS_SIZE"), true)

    const pending = validateCorpusDocument({
      sources: [approvedSource({ sourceUrl: undefined, sourceKey: KEY, verificationStatus: "pending" })],
    })
    assert.equal(pending.ok, false)
    assert.equal(pending.errors.some((error) => error.code === "KNOWLEDGE_NOT_VERIFIED"), true)
  })

  it("keeps the review draft out of the approved corpus while verification stays pending", () => {
    const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../knowledge/review/jammu-kashmir-vaishno-devi.draft.json")
    const draft = JSON.parse(readFileSync(file, "utf8"))
    assert.equal(draft.verificationStatus, "pending")
    assert.equal(draft.proposedRecord.verificationStatus, "pending")
    assert.equal(draft.proposedRecord.sourceKey, KEY)
    assert.equal(draft.proposedRecord.destination, DESTINATION)
    assert.equal(draft.proposedRecord.sourceUrl, null)
    const result = validateCorpusDocument(draft)
    assert.equal(result.ok, false)
    assert.equal(result.errors[0].code, "CORPUS_SOURCES_REQUIRED")
  })

  it("declares sparse identities without building indexes at startup", () => {
    assert.equal(KnowledgeSource.schema.options.autoIndex, false)
    assert.equal(KnowledgeSource.schema.path("sourceUrl").options.required, undefined)
    assert.equal(KnowledgeSource.schema.path("sourceUrl").options.sparse, true)
    assert.equal(KnowledgeSource.schema.path("sourceKey").options.sparse, true)
    assert.equal(KnowledgeSource.schema.path("sourceKey").options.unique, true)
  })
})
