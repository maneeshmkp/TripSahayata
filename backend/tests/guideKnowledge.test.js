import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { chunkGuide, contentHash, guidePointId } from "../services/knowledge/guideText.js"
import { ingestGuide, validateGuideInput } from "../services/knowledge/guideKnowledge.js"
import { embedTexts } from "../services/knowledge/embeddings.js"
import {
  enqueueKnowledgeIngest,
  knowledgeJobId,
  loadGuideText,
  processKnowledgeIngestJob,
} from "../jobs/knowledgeIngestJob.js"
import KnowledgeSource from "../models/KnowledgeSource.js"
import { moveToDeadLetter } from "../queues/factory.js"
import { requeueFromDeadLetter } from "../queues/dashboard.js"
import { getToolDefinitions } from "../services/copilot/copilotTools.js"
import { parseAgentIntent } from "../services/aiAgent/agentIntent.js"

const guide = {
  sourceUrl: "https://example.com/guides/sample",
  title: "Sample visitor notes",
  destination: "Sample City",
  language: "en",
  licenseNote: "Test fixture. Not a claim about a real tourism board.",
  verificationStatus: "verified",
  text: "The old quarter is best seen on foot. Markets open in the morning. Palaces sit above the main street.",
}

function memoryStore(seed = []) {
  const points = [...seed]
  const calls = []
  return {
    points,
    calls,
    async ensureCollection() {
      calls.push("ensure")
    },
    async countPoints(filter) {
      return points.filter((point) => matches(point, filter)).length
    },
    async deletePoints(filter) {
      calls.push("delete")
      for (let i = points.length - 1; i >= 0; i -= 1) {
        if (matches(points[i], filter)) points.splice(i, 1)
      }
    },
    async upsertPoints(next) {
      calls.push("upsert")
      for (const point of next) {
        const index = points.findIndex((row) => row.id === point.id)
        if (index >= 0) points[index] = point
        else points.push(point)
      }
    },
  }
}

function matches(point, filter) {
  const payload = point.payload
  const must = (filter?.must || []).every((rule) => payload[rule.key] === rule.match.value)
  const blocked = (filter?.must_not || []).some((rule) => payload[rule.key] === rule.match.value)
  return must && !blocked
}

function withIngest(fn) {
  const previous = process.env.KNOWLEDGE_INGEST_ENABLED
  process.env.KNOWLEDGE_INGEST_ENABLED = "true"
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (previous === undefined) delete process.env.KNOWLEDGE_INGEST_ENABLED
      else process.env.KNOWLEDGE_INGEST_ENABLED = previous
    })
}

describe("travel guide ingestion", () => {
  it("does not add a chat tool or a trip-agent intent while retrieval is disabled", () => {
    const previous = process.env.KNOWLEDGE_RETRIEVAL_ENABLED
    delete process.env.KNOWLEDGE_RETRIEVAL_ENABLED
    try {
      assert.equal(getToolDefinitions().some((tool) => tool.name === "search_travel_knowledge"), false)
      assert.equal(parseAgentIntent("What is this place known for?").name, "unknown")
      assert.equal(parseAgentIntent("What is the weather").name, "get_weather")
    } finally {
      if (previous === undefined) delete process.env.KNOWLEDGE_RETRIEVAL_ENABLED
      else process.env.KNOWLEDGE_RETRIEVAL_ENABLED = previous
    }
  })

  it("rejects private data, bad urls, unverified records, and empty text", async () => {
    await assert.rejects(() => ingestGuide({ ...guide, userId: "user-1" }), /Private trip data/)
    await assert.rejects(() => ingestGuide({ ...guide, sourceUrl: "ftp://example.com/guide" }), /http or https/)
    await assert.rejects(() => ingestGuide({ ...guide, sourceUrl: "not a url" }), /invalid/)
    await assert.rejects(() => ingestGuide({ ...guide, verificationStatus: "pending" }), /verified/)
    await assert.rejects(() => ingestGuide({ ...guide, text: "   " }), /empty/)
  })

  it("skips a second ingest and keeps the same point ids", async () => {
    await withIngest(async () => {
      const store = memoryStore()
      let embeddings = 0
      const embedTexts = async (texts) => {
        embeddings += 1
        return texts.map(() => [0.1, 0.2])
      }
      const first = await ingestGuide(guide, { qdrant: store, embedTexts })
      const second = await ingestGuide(guide, { qdrant: store, embedTexts })
      assert.equal(first.status, "ingested")
      assert.equal(second.status, "unchanged")
      assert.equal(embeddings, 1)
      assert.equal(second.deleted, false)
      assert.deepEqual(
        store.points.map((point) => point.id),
        first.pointIds,
      )
      assert.equal(store.points.length, chunkGuide(guide.text).length)
      assert.equal(new Set(store.points.map((point) => point.id)).size, store.points.length)
    })
  })

  it("replaces old points only after the new vectors are stored", async () => {
    await withIngest(async () => {
      const store = memoryStore()
      const embedTexts = async (texts) => texts.map((_, index) => [index + 0.1, 0.2])
      const first = await ingestGuide(guide, { qdrant: store, embedTexts })
      const updated = await ingestGuide(
        { ...guide, text: "Courtyards and textile lanes fill the old market quarter. Walk them before noon." },
        { qdrant: store, embedTexts },
      )
      assert.equal(updated.status, "ingested")
      assert.equal(store.points.every((point) => point.payload.contentHash === updated.contentHash), true)
      assert.equal(store.points.some((point) => point.payload.contentHash === first.contentHash), false)
      assert.equal(store.calls.indexOf("upsert") < store.calls.lastIndexOf("delete"), true)
    })
  })

  it("leaves the previous index in place when embedding or Qdrant fails", async () => {
    await withIngest(async () => {
      const store = memoryStore()
      const embedTexts = async (texts) => texts.map(() => [0.2, 0.3])
      const first = await ingestGuide(guide, { qdrant: store, embedTexts })
      const snapshot = store.points.map((point) => ({ id: point.id, hash: point.payload.contentHash }))
      const timeout = new Error("timeout")
      timeout.name = "TimeoutError"
      await assert.rejects(
        () =>
          ingestGuide(
            { ...guide, text: "A replacement paragraph that is long enough to be a new guide body for the city." },
            {
              qdrant: store,
              embedTexts: async () => {
                throw timeout
              },
            },
          ),
        (err) => err.code === "EMBEDDINGS_TIMEOUT",
      )
      const down = new Error("down")
      down.name = "TimeoutError"
      await assert.rejects(
        () =>
          ingestGuide(
            { ...guide, text: "Another replacement paragraph that should not replace the stored guide yet." },
            {
              qdrant: {
                ...store,
                async upsertPoints() {
                  throw down
                },
              },
              embedTexts,
            },
          ),
        (err) => err.code === "QDRANT_TIMEOUT",
      )
      assert.deepEqual(
        store.points.map((point) => ({ id: point.id, hash: point.payload.contentHash })),
        snapshot,
      )
      assert.equal(store.calls.includes("delete"), true)
      assert.equal(store.calls.filter((call) => call === "delete").length, 1)
    })
  })

  it("stores stable ids and source metadata without calling a live server", () => {
    const id = guidePointId(guide.sourceUrl, "abc", 0)
    const hash = contentHash(guide.text)
    const jobId = knowledgeJobId(guide.sourceUrl, hash)
    assert.equal(guidePointId(guide.sourceUrl, "abc", 0), id)
    assert.equal(id.includes(":"), false)
    assert.equal(jobId.includes(":"), false)
    assert.match(jobId, /^knowledge-[a-f0-9]{40}$/)
    assert.equal(knowledgeJobId(guide.sourceUrl, hash), jobId)
    assert.notEqual(knowledgeJobId("https://example.com/guides/other", hash), jobId)
    const otherHash = `${hash[0] === "0" ? "1" : "0"}${hash.slice(1)}`
    assert.notEqual(knowledgeJobId(guide.sourceUrl, otherHash), jobId)
    assert.equal(knowledgeJobId("HTTPS://Example.COM:443/guides/sample/", hash), jobId)
    assert.equal(knowledgeJobId("https://example.com/guides/sample#section", hash), jobId)
    assert.equal(knowledgeJobId("http://example.com:80/guides/sample/", hash), knowledgeJobId("http://example.com/guides/sample", hash))
    assert.notEqual(
      knowledgeJobId("https://example.com/guides/sample?b=1&a=2", hash),
      knowledgeJobId("https://example.com/guides/sample?a=2&b=1", hash),
    )
    const validated = validateGuideInput({ ...guide, sourceUrl: "HTTPS://Example.COM:443/guides/sample/#west" })
    assert.equal(validated.sourceUrl, "https://example.com/guides/sample")
    assert.equal(knowledgeJobId(validated.sourceUrl, hash), jobId)
  })

  it("reconciles stale points on retry after delete fails", async () => {
    await withIngest(async () => {
      const store = memoryStore()
      let embeddings = 0
      const embedTexts = async (texts) => {
        embeddings += 1
        return texts.map(() => [0.1, 0.2])
      }
      const first = await ingestGuide(guide, { qdrant: store, embedTexts })
      const updatedText = "Courtyards and textile lanes fill the old market quarter. Walk them before noon."
      let failDelete = true
      const flaky = {
        ...store,
        async deletePoints(filter) {
          if (failDelete) {
            failDelete = false
            const err = new Error("delete failed")
            err.name = "TimeoutError"
            throw err
          }
          return store.deletePoints(filter)
        },
      }
      await assert.rejects(
        () => ingestGuide({ ...guide, text: updatedText }, { qdrant: flaky, embedTexts }),
        (err) => err.code === "QDRANT_TIMEOUT",
      )
      const replacementHash = contentHash(updatedText)
      assert.equal(store.points.some((point) => point.payload.contentHash === first.contentHash), true)
      assert.equal(store.points.some((point) => point.payload.contentHash === replacementHash), true)
      const retry = await ingestGuide({ ...guide, text: updatedText }, { qdrant: flaky, embedTexts })
      assert.equal(retry.status, "reconciled")
      assert.notEqual(retry.status, "unchanged")
      assert.equal(embeddings, 2)
      assert.equal(store.points.every((point) => point.payload.contentHash === replacementHash), true)
      assert.equal(store.points.some((point) => point.payload.contentHash === first.contentHash), false)
    })
  })

  it("keeps every chunk when a guide is longer than 40 chunks", async () => {
    await withIngest(async () => {
      const paragraph = `${"The old market opens at dawn and closes before the heat. ".repeat(30)}Marker.`
      const text = Array.from({ length: 45 }, (_, index) => `${paragraph} Section ${index}.`).join("\n\n")
      const chunks = chunkGuide(text)
      assert.ok(chunks.length > 40)
      assert.equal(chunks.some((chunk) => chunk.includes("Section 44.")), true)
      const store = memoryStore()
      const result = await ingestGuide(
        { ...guide, text },
        {
          qdrant: store,
          embedTexts: async (parts) => parts.map(() => [0.4, 0.5]),
        },
      )
      assert.equal(result.chunkCount, chunks.length)
      assert.equal(store.points.length, chunks.length)
      assert.equal(store.points.some((point) => point.payload.text.includes("Section 44.")), true)
    })
  })

  it("rejects nested identity fields and still accepts destination prose", async () => {
    await assert.rejects(() => ingestGuide({ ...guide, meta: { passportNumber: "P1234567" } }), /Private trip data/)
    await assert.rejects(
      () => ingestGuide({ ...guide, documents: [{ identityDocument: "national-id" }] }),
      /Private trip data/,
    )
    const prose = validateGuideInput({
      ...guide,
      text: "Carry your passport and visit the old quarter near the palace.",
    })
    assert.match(prose.text, /passport/)
  })

  it("keeps guide text and secrets out of queued and failed job records", async () => {
    let queued = null
    const saved = []
    await enqueueKnowledgeIngest(guide, {
      saveSource: async (record) => {
        saved.push(record)
        return { _id: "src" }
      },
      enqueue: async (_name, data) => {
        queued = data
        return { id: "job-1" }
      },
    })
    assert.equal(Object.hasOwn(queued, "text"), false)
    assert.equal(JSON.stringify(queued).includes("old quarter"), false)
    assert.equal(saved[0].sourceText.includes("old quarter"), true)
    assert.equal(queued.contentHash, contentHash(guide.text))

    await withIngest(async () => {
      const job = {
        data: {
          sourceUrl: guide.sourceUrl,
          contentHash: contentHash(guide.text),
          title: guide.title,
          destination: guide.destination,
          language: guide.language,
          licenseNote: guide.licenseNote,
          verificationStatus: guide.verificationStatus,
          text: guide.text,
          passportNumber: "P1234567",
          nested: { accessToken: "secret-token" },
        },
        async updateData(next) {
          this.data = next
        },
      }
      await assert.rejects(
        () =>
          processKnowledgeIngestJob(job, {
            saveSource: async () => ({ _id: "src" }),
            loadSourceText: async () => guide.text,
            qdrant: {
              async ensureCollection() {},
              async countPoints() {
                const err = new Error("timeout")
                err.name = "TimeoutError"
                throw err
              },
              async upsertPoints() {},
              async deletePoints() {},
            },
          }),
        (err) => err.code === "QDRANT_TIMEOUT",
      )
      const stored = JSON.stringify({ data: job.data, failedReason: "Qdrant request failed" })
      assert.equal(Object.hasOwn(job.data, "text"), false)
      assert.equal(stored.includes("old quarter"), false)
      assert.equal(stored.includes("P1234567"), false)
      assert.equal(stored.includes("secret-token"), false)
      assert.equal(job.data.sourceUrl, guide.sourceUrl)
      assert.equal(job.data.contentHash, contentHash(guide.text))
    })
  })

  it("rejects urls that include a username or a password", async () => {
    const password = "super-secret-password"
    const username = "guide-user"
    await assert.rejects(
      () => ingestGuide({ ...guide, sourceUrl: `https://${username}@example.com/guides/sample` }),
      (err) => err.code === "KNOWLEDGE_URL_INVALID" && !err.message.includes(username) && !err.message.includes(password),
    )
    let saved = false
    let queued = false
    await assert.rejects(
      () =>
        enqueueKnowledgeIngest(
          { ...guide, sourceUrl: `https://${username}:${password}@example.com/guides/sample` },
          {
            saveSource: async () => {
              saved = true
            },
            enqueue: async () => {
              queued = true
            },
          },
        ),
      (err) => err.code === "KNOWLEDGE_URL_INVALID" && !err.message.includes(username) && !err.message.includes(password),
    )
    assert.equal(saved, false)
    assert.equal(queued, false)
  })

  it("uses one canonical source url for the job, the record, and the index", async () => {
    await withIngest(async () => {
      const store = memoryStore()
      const saved = []
      const sourceUrl = "HTTPS://Example.COM:443/guides/sample/#courtyard"
      const result = await ingestGuide(
        { ...guide, sourceUrl },
        {
          qdrant: store,
          embedTexts: async (texts) => texts.map(() => [0.2, 0.3]),
          saveSource: async (record) => {
            saved.push(record)
            return { _id: "src-1" }
          },
        },
      )
      const canonical = "https://example.com/guides/sample"
      assert.equal(result.pointIds[0], guidePointId(canonical, result.contentHash, 0))
      assert.equal(store.points[0].payload.sourceUrl, canonical)
      assert.equal(store.points[0].payload.sourceId, "src-1")
      assert.equal(saved[0].sourceUrl, canonical)
      assert.equal(knowledgeJobId(sourceUrl, result.contentHash), knowledgeJobId(canonical, result.contentHash))
    })
  })

  it("keeps the previous index until a partial upsert is completed on retry", async () => {
    await withIngest(async () => {
      const paragraph = `${"The old market opens at dawn and closes before the heat. ".repeat(30)}Marker.`
      const text = `${paragraph}\n\n${paragraph} Second section of the same guide.`
      assert.ok(chunkGuide(text).length >= 2)
      const store = memoryStore()
      const embedTexts = async (parts) => parts.map((_, index) => [index + 0.1, 0.2])
      const first = await ingestGuide(guide, { qdrant: store, embedTexts })
      let partial = true
      const flaky = {
        ...store,
        async upsertPoints(next) {
          if (partial) {
            partial = false
            await store.upsertPoints([next[0]])
            const err = new Error("partial upsert")
            err.name = "TimeoutError"
            throw err
          }
          return store.upsertPoints(next)
        },
      }
      await assert.rejects(
        () => ingestGuide({ ...guide, text }, { qdrant: flaky, embedTexts }),
        (err) => err.code === "QDRANT_TIMEOUT",
      )
      assert.equal(store.points.some((point) => point.payload.contentHash === first.contentHash), true)
      const retry = await ingestGuide({ ...guide, text }, { qdrant: flaky, embedTexts })
      assert.equal(retry.status, "ingested")
      assert.equal(store.points.every((point) => point.payload.contentHash === retry.contentHash), true)
      assert.equal(store.points.some((point) => point.payload.contentHash === first.contentHash), false)
      assert.equal(store.calls.indexOf("upsert") < store.calls.lastIndexOf("delete"), true)
    })
  })

  it("does not index when the stored source is missing, rejected, changed, or only present on the job", async () => {
    const hash = contentHash(guide.text)
    const record = {
      sourceUrl: guide.sourceUrl,
      contentHash: hash,
      verificationStatus: "verified",
      sourceText: guide.text,
    }
    await assert.rejects(() => loadGuideText(guide.sourceUrl, hash, { findSource: async () => null }), (err) => err.code === "KNOWLEDGE_RETRY_UNAVAILABLE")
    await assert.rejects(
      () => loadGuideText(guide.sourceUrl, hash, { findSource: async () => ({ ...record, verificationStatus: "rejected" }) }),
      (err) => err.code === "KNOWLEDGE_NOT_VERIFIED",
    )
    await assert.rejects(
      () =>
        loadGuideText(guide.sourceUrl, hash, {
          findSource: async () => ({ ...record, contentHash: "f".repeat(64), sourceText: "A replacement guide body for the same page." }),
        }),
      (err) => err.code === "KNOWLEDGE_SOURCE_CHANGED",
    )

    const quiet = { embeds: 0, writes: 0, saves: 0 }
    const qdrant = {
      async ensureCollection() {
        quiet.writes += 1
      },
      async countPoints() {
        quiet.writes += 1
        return 0
      },
      async upsertPoints() {
        quiet.writes += 1
      },
      async deletePoints() {
        quiet.writes += 1
      },
    }
    const job = {
      data: {
        sourceUrl: guide.sourceUrl,
        contentHash: hash,
        title: guide.title,
        destination: guide.destination,
        language: guide.language,
        licenseNote: guide.licenseNote,
        verificationStatus: "verified",
        text: "Stale inline guide text that must not be indexed.",
        passportNumber: "P1234567",
        nested: { accessToken: "secret-token" },
      },
      async updateData(next) {
        this.data = next
      },
    }
    await assert.rejects(
      () =>
        processKnowledgeIngestJob(job, {
          loadSourceText: () => loadGuideText(guide.sourceUrl, hash, { findSource: async () => ({ ...record, verificationStatus: "rejected" }) }),
          embedTexts: async () => {
            quiet.embeds += 1
            return [[0.1, 0.2]]
          },
          qdrant,
          saveSource: async () => {
            quiet.saves += 1
            return { _id: "src" }
          },
        }),
      (err) => err.code === "KNOWLEDGE_NOT_VERIFIED",
    )
    assert.equal(quiet.embeds, 0)
    assert.equal(quiet.writes, 0)
    assert.equal(quiet.saves, 0)
    const stored = JSON.stringify(job.data)
    assert.equal(stored.includes("Stale inline"), false)
    assert.equal(stored.includes("P1234567"), false)
    assert.equal(stored.includes("secret-token"), false)
  })

  it("loads explicitly selected source text and omits it from default queries", async () => {
    assert.equal(KnowledgeSource.schema.path("sourceText").options.select, false)
    const hash = contentHash(guide.text)
    let selected = ""
    const original = KnowledgeSource.findOne
    KnowledgeSource.findOne = () => ({
      select(fields) {
        selected = fields
        return {
          lean: async () => ({
            sourceUrl: guide.sourceUrl,
            contentHash: hash,
            verificationStatus: "verified",
            sourceText: guide.text,
          }),
        }
      },
    })
    try {
      const text = await loadGuideText(guide.sourceUrl, hash)
      assert.equal(text, guide.text)
      assert.match(selected, /\+sourceText/)
    } finally {
      KnowledgeSource.findOne = original
    }
  })

  it("copies and requeues a failed knowledge job without guide text or secrets", async () => {
    const hash = contentHash(guide.text)
    const secret = "secret-token"
    const inline = "Stale inline guide text that must not be indexed."
    const job = {
      id: "job-1",
      name: "knowledge-ingest",
      queueName: "knowledge-ingest",
      attemptsMade: 5,
      data: {
        sourceUrl: guide.sourceUrl,
        contentHash: hash,
        title: guide.title,
        destination: guide.destination,
        language: guide.language,
        licenseNote: guide.licenseNote,
        verificationStatus: "verified",
        text: inline,
        passportNumber: "P1234567",
        nested: { accessToken: secret },
      },
      async updateData(next) {
        this.data = next
      },
    }
    await assert.rejects(
      () =>
        processKnowledgeIngestJob(job, {
          loadSourceText: () => loadGuideText(guide.sourceUrl, hash, { findSource: async () => null }),
          embedTexts: async () => {
            throw new Error("embed should not run")
          },
          qdrant: {
            async ensureCollection() {
              throw new Error("qdrant should not run")
            },
            async countPoints() {
              throw new Error("qdrant should not run")
            },
            async upsertPoints() {
              throw new Error("qdrant should not run")
            },
            async deletePoints() {
              throw new Error("qdrant should not run")
            },
          },
        }),
      (err) => err.code === "KNOWLEDGE_RETRY_UNAVAILABLE",
    )
    const dead = new Map()
    const queues = {
      "dead-letter": {
        async add(_name, data) {
          const copied = { id: "dlq-1", data, async remove() { dead.delete("dlq-1") } }
          dead.set("dlq-1", copied)
          return copied
        },
        async getJob(id) {
          return dead.get(id) || null
        },
      },
    }
    const getQueue = (name) => queues[name]
    const dlqJob = await moveToDeadLetter(job, new Error("Guide source is not available for retry"), { getQueue })
    const requeued = []
    await requeueFromDeadLetter(dlqJob.id, {
      getQueue,
      enqueue: async (_name, data) => {
        requeued.push(data)
        return { id: "requeued-1" }
      },
    })
    const copied = JSON.stringify({ dead: dlqJob.data, requeued })
    assert.equal(copied.includes(inline), false)
    assert.equal(copied.includes("P1234567"), false)
    assert.equal(copied.includes(secret), false)
    assert.equal(requeued[0].sourceUrl, guide.sourceUrl)
    assert.equal(requeued[0].contentHash, hash)
    assert.equal(dead.has("dlq-1"), false)
  })

  it("leaves the previous index in place when a later embedding batch times out", async () => {
    const previousProvider = process.env.EMBEDDING_PROVIDER
    const previousKey = process.env.GEMINI_API_KEY
    process.env.EMBEDDING_PROVIDER = "gemini"
    process.env.GEMINI_API_KEY = "test-only"
    try {
      await withIngest(async () => {
        const store = memoryStore()
        let calls = 0
        const fetchImpl = async () => {
          calls += 1
          if (calls > 2) {
            const err = new Error("timeout")
            err.name = "TimeoutError"
            throw err
          }
          return {
            ok: true,
            async text() {
              return JSON.stringify({ embeddings: [{ values: [0.1, 0.2] }] })
            },
          }
        }
        const first = await ingestGuide(guide, {
          qdrant: store,
          embedTexts: (texts) => embedTexts(texts, { fetchImpl, batchSize: 1 }),
        })
        const longText = `${"The old market opens at dawn and closes before the heat. ".repeat(30)}\n\n${"Courtyards stay open through the afternoon market hours. ".repeat(30)}`
        assert.ok(chunkGuide(longText).length >= 2)
        await assert.rejects(
          () =>
            ingestGuide(
              { ...guide, text: longText },
              { qdrant: store, embedTexts: (texts) => embedTexts(texts, { fetchImpl, batchSize: 1 }) },
            ),
          (err) => err.code === "EMBEDDINGS_TIMEOUT",
        )
        assert.equal(store.points.length, 1)
        assert.equal(store.points[0].payload.contentHash, first.contentHash)
        assert.equal(store.calls.filter((call) => call === "delete").length, 1)
      })
    } finally {
      if (previousProvider === undefined) delete process.env.EMBEDDING_PROVIDER
      else process.env.EMBEDDING_PROVIDER = previousProvider
      if (previousKey === undefined) delete process.env.GEMINI_API_KEY
      else process.env.GEMINI_API_KEY = previousKey
    }
  })
})
