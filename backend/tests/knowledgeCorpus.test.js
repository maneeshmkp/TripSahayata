import { describe, it } from "node:test"
import assert from "node:assert/strict"
import fs from "fs"
import { ingestGuide } from "../services/knowledge/guideKnowledge.js"
import { chunkGuide, contentHash } from "../services/knowledge/guideText.js"
import { compareGuidePoints, validateCorpusDocument } from "../services/knowledge/corpusValidation.js"

const template = JSON.parse(fs.readFileSync(new URL("../knowledge/corpus.template.json", import.meta.url), "utf8"))

function approvedSource(text = "The old quarter is best seen on foot. Markets open in the morning.") {
  return {
    sourceUrl: "https://example.com/guides/sample",
    title: "Sample visitor notes",
    destination: "Sample City",
    language: "EN",
    licenseNote: "Test fixture. Not a claim about a real tourism board.",
    verificationStatus: "verified",
    text,
  }
}

describe("guide corpus file", () => {
  it("rejects the placeholder template", () => {
    const result = validateCorpusDocument(template)
    assert.equal(result.ok, false)
    assert.equal(result.reports.length, 0)
    assert.ok(result.errors.some((error) => error.code === "CORPUS_PLACEHOLDER"))
    assert.ok(result.errors.some((error) => error.code === "KNOWLEDGE_NOT_VERIFIED"))
    assert.equal(result.errors.some((error) => error.code === "CORPUS_PUBLICATION_FIELD"), false)
  })

  it("reports canonical urls and content hashes for a complete file", () => {
    const text = "Courtyards and textile lanes fill the old market quarter."
    const result = validateCorpusDocument({
      sources: [approvedSource(text), approvedSource(text), approvedSource(text)],
    })
    assert.equal(result.ok, true)
    assert.equal(result.reports[0].sourceUrl, "https://example.com/guides/sample")
    assert.equal(result.reports[0].language, "en")
    assert.equal(result.reports[0].destination, "Sample City")
    assert.equal(result.reports[0].contentHash, contentHash(text))
    assert.equal(result.reports[0].chunkCount, chunkGuide(text).length)
    assert.equal(result.reports[0].verificationStatus, "verified")
  })

  it("rejects a corpus file that tries to publish itself", () => {
    const result = validateCorpusDocument({
      sources: [
        { ...approvedSource(), publicationStatus: "published" },
        approvedSource(),
        approvedSource(),
      ],
    })
    assert.equal(result.ok, false)
    assert.ok(result.errors.some((error) => error.code === "CORPUS_PUBLICATION_FIELD"))
  })

  it("keeps an ingested guide unpublished", async () => {
    const previous = process.env.KNOWLEDGE_INGEST_ENABLED
    process.env.KNOWLEDGE_INGEST_ENABLED = "true"
    const saved = []
    try {
      const result = await ingestGuide(approvedSource(), {
        embedTexts: async (texts) => texts.map(() => [0.1, 0.2]),
        qdrant: {
          async ensureCollection() {},
          async countPoints() {
            return 0
          },
          async deletePoints() {},
          async upsertPoints() {},
        },
        saveSource: async (record) => {
          saved.push(record)
          return { _id: "src-1" }
        },
      })
      assert.equal(result.publicationStatus, "unpublished")
      assert.equal(saved.length, 1)
      assert.equal(saved[0].publicationStatus, "unpublished")
      assert.equal(saved[0].verificationStatus, "verified")
      assert.equal(saved[0].contentHash, contentHash(approvedSource().text))
    } finally {
      if (previous === undefined) delete process.env.KNOWLEDGE_INGEST_ENABLED
      else process.env.KNOWLEDGE_INGEST_ENABLED = previous
    }
  })

  it("matches stored points to the MongoDB source text", () => {
    const text = "The old quarter is best seen on foot. Markets open in the morning."
    const record = {
      sourceUrl: "https://example.com/guides/sample",
      sourceText: text,
      contentHash: contentHash(text),
      chunkCount: 1,
      verificationStatus: "verified",
      publicationStatus: "unpublished",
    }
    const chunk = chunkGuide(text)[0]
    const matched = compareGuidePoints(record, [{ payload: { text: chunk, sourceUrl: record.sourceUrl, contentHash: record.contentHash } }])
    assert.equal(matched.ok, true)
    assert.equal(matched.retrievalReady, false)
    const drifted = compareGuidePoints(record, [{ payload: { text: "A sentence that was never in the guide.", sourceUrl: record.sourceUrl, contentHash: record.contentHash } }])
    assert.equal(drifted.ok, false)
    assert.ok(drifted.mismatches.some((error) => error.code === "CORPUS_TEXT_MISMATCH"))
  })
})
