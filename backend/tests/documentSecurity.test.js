import { describe, it } from "node:test"
import assert from "node:assert/strict"
import mongoose from "mongoose"
import {
  createSignedDownloadToken,
  verifySignedDownloadToken,
  parseSignedDownloadToken,
} from "../utils/signedUrl.js"
import { validateDocumentFile } from "../utils/documentValidator.js"
import { enforceFileSecurity } from "../services/security/fileSecurity.js"
import {
  stagingPurgeDecision,
  purgeExpiredDocumentImports,
  cancelDocumentImport,
  confirmDocumentImport,
} from "../services/documents/documentImportService.js"
import {
  getDocumentById,
  streamDocumentFile,
  deleteDocument,
} from "../services/documents/documentService.js"
import TravelDocument from "../models/TravelDocument.js"
import DocumentImportIntent from "../models/DocumentImportIntent.js"
import { QUEUE_NAMES, REPEAT_SCHEDULES, WORKER_QUEUES } from "../queues/definitions.js"
import { PROCESSORS } from "../jobs/index.js"

process.env.DOCUMENT_SIGNING_SECRET =
  process.env.DOCUMENT_SIGNING_SECRET || "test-document-signing-secret-key!!"

const userA = new mongoose.Types.ObjectId().toString()
const userB = new mongoose.Types.ObjectId().toString()
const docA = new mongoose.Types.ObjectId().toString()
const docB = new mongoose.Types.ObjectId().toString()
const importA = new mongoose.Types.ObjectId().toString()
const importB = new mongoose.Types.ObjectId().toString()

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
)

describe("document ownership isolation", () => {
  it("rejects cross-user document read by ID", async () => {
    const original = TravelDocument.findOne.bind(TravelDocument)
    TravelDocument.findOne = async (filter) => {
      assert.equal(String(filter.userId), userA)
      assert.equal(String(filter._id), docB)
      return null
    }
    try {
      await assert.rejects(() => getDocumentById(userA, docB), (err) => err.statusCode === 404)
    } finally {
      TravelDocument.findOne = original
    }
  })

  it("rejects cross-user soft delete by ID", async () => {
    const original = TravelDocument.findOne.bind(TravelDocument)
    TravelDocument.findOne = async (filter) => {
      assert.equal(String(filter.userId), userA)
      return null
    }
    try {
      await assert.rejects(() => deleteDocument(userA, docB), (err) => err.statusCode === 404)
    } finally {
      TravelDocument.findOne = original
    }
  })

  it("rejects cross-user import cancel and confirm", async () => {
    const originalFindOne = DocumentImportIntent.findOne.bind(DocumentImportIntent)
    const originalFindOneAndUpdate = DocumentImportIntent.findOneAndUpdate.bind(DocumentImportIntent)
    DocumentImportIntent.findOne = async (filter) => {
      assert.equal(String(filter.userId), userA)
      assert.equal(String(filter._id), importB)
      return null
    }
    DocumentImportIntent.findOneAndUpdate = async (filter) => {
      assert.equal(String(filter.userId), userA)
      assert.equal(String(filter._id), importB)
      return null
    }
    try {
      await assert.rejects(() => cancelDocumentImport(userA, importB), (err) => err.statusCode === 404)
      await assert.rejects(
        () => confirmDocumentImport(userA, { importId: importB, body: {} }),
        (err) => err.statusCode === 404,
      )
    } finally {
      DocumentImportIntent.findOne = originalFindOne
      DocumentImportIntent.findOneAndUpdate = originalFindOneAndUpdate
    }
  })
})

describe("signed download tokens", () => {
  it("issues expiring tokens bound to document and owner", () => {
    const token = createSignedDownloadToken(docA, userA, 60)
    assert.equal(verifySignedDownloadToken(token, docA, userA), true)
    assert.equal(verifySignedDownloadToken(token, docB, userA), false)
    assert.equal(verifySignedDownloadToken(token, docA, userB), false)
    const parsed = parseSignedDownloadToken(token, docA)
    assert.equal(parsed.userId, userA)
    assert.equal(parsed.documentId, docA)
  })

  it("rejects expired tokens server-side", () => {
    const token = createSignedDownloadToken(docA, userA, -5)
    assert.equal(verifySignedDownloadToken(token, docA, userA), false)
    assert.equal(parseSignedDownloadToken(token, docA), null)
  })

  it("does not allow a foreign user's session to stream another user's file without a valid token", async () => {
    const original = TravelDocument.findOne.bind(TravelDocument)
    TravelDocument.findOne = async (filter) => {
      assert.equal(String(filter.userId), userA)
      assert.equal(String(filter._id), docB)
      return null
    }
    try {
      await assert.rejects(
        () => streamDocumentFile(userA, docB, null),
        (err) => err.statusCode === 404 || err.statusCode === 403,
      )
    } finally {
      TravelDocument.findOne = original
    }
  })

  it("rejects a token issued for a different document id", async () => {
    const tokenForA = createSignedDownloadToken(docA, userA, 120)
    await assert.rejects(
      () => streamDocumentFile(null, docB, tokenForA),
      (err) => err.statusCode === 403,
    )
  })
})

describe("upload MIME and content validation", () => {
  it("blocks disallowed MIME types and content/MIME mismatches", () => {
    const exe = validateDocumentFile({
      buffer: Buffer.from("MZ executable"),
      mimeType: "application/x-msdownload",
      originalName: "payload.exe",
      size: 12,
    })
    assert.equal(exe.valid, false)

    const mismatch = validateDocumentFile({
      buffer: tinyPng,
      mimeType: "application/pdf",
      originalName: "fake.pdf",
      size: tinyPng.length,
    })
    assert.equal(mismatch.valid, false)

    const ok = enforceFileSecurity({
      buffer: tinyPng,
      mimeType: "image/png",
      originalName: "ok.png",
      size: tinyPng.length,
    })
    assert.equal(ok.ok, true)
  })
})

describe("expired import staging cleanup", () => {
  it("decides delete only for expired pending staging not referenced by a document", () => {
    const now = Date.now()
    assert.equal(
      stagingPurgeDecision({ status: "pending", expiresAt: now - 1000, now, documentReferencesKey: false }),
      "delete",
    )
    assert.equal(
      stagingPurgeDecision({ status: "pending", expiresAt: now - 1000, now, documentReferencesKey: true }),
      "skip_in_use",
    )
    assert.equal(
      stagingPurgeDecision({ status: "confirmed", expiresAt: now - 1000, now, documentReferencesKey: false }),
      "keep",
    )
    assert.equal(
      stagingPurgeDecision({ status: "pending", expiresAt: now + 60_000, now, documentReferencesKey: false }),
      "keep",
    )
  })

  it("purges expired staging files without deleting confirmed document storage", async () => {
    const expiredPendingId = new mongoose.Types.ObjectId()
    const confirmedKeyId = new mongoose.Types.ObjectId()
    const deletedKeys = []
    const claimed = []

    const fakeIntent = {
      find(query) {
        assert.equal(query.status, "pending")
        return {
          sort() {
            return this
          },
          async limit() {
            return [
              {
                _id: expiredPendingId,
                status: "pending",
                expiresAt: new Date(Date.now() - 60_000),
                storageProvider: "local",
                storageKey: `userA/import-orphan/file.pdf`,
                thumbnailKey: "",
              },
              {
                _id: confirmedKeyId,
                status: "pending",
                expiresAt: new Date(Date.now() - 60_000),
                storageProvider: "local",
                storageKey: `userA/confirmed-doc/file.pdf`,
                thumbnailKey: "",
              },
            ]
          },
        }
      },
      async findOneAndUpdate(filter, update) {
        if (filter.status === "pending" && update.$set.status === "expired") {
          claimed.push(String(filter._id))
          return {
            _id: filter._id,
            status: "expired",
            expiresAt: new Date(Date.now() - 60_000),
            storageProvider: "local",
            storageKey:
              String(filter._id) === String(confirmedKeyId)
                ? "userA/confirmed-doc/file.pdf"
                : "userA/import-orphan/file.pdf",
            thumbnailKey: "",
          }
        }
        return null
      },
    }

    const fakeDoc = {
      async exists({ storageKey }) {
        return storageKey === "userA/confirmed-doc/file.pdf" ? { _id: docA } : null
      },
    }

    const result = await purgeExpiredDocumentImports({
      limit: 10,
      deps: {
        DocumentImportIntent: fakeIntent,
        TravelDocument: fakeDoc,
        deleteDocumentFiles: async (doc) => {
          deletedKeys.push(doc.storageKey)
        },
      },
    })

    assert.equal(result.purged, 1)
    assert.equal(result.skippedInUse, 1)
    assert.equal(result.failed, 0)
    assert.deepEqual(deletedKeys, ["userA/import-orphan/file.pdf"])
    assert.ok(!deletedKeys.includes("userA/confirmed-doc/file.pdf"))
    assert.equal(claimed.length, 2)
  })

  it("skips file deletion when confirm races and a TravelDocument already holds the key", async () => {
    const intentId = new mongoose.Types.ObjectId()
    const sharedKey = "userA/import-race/file.pdf"
    let deleteCalls = 0

    const result = await purgeExpiredDocumentImports({
      deps: {
        DocumentImportIntent: {
          find() {
            return {
              sort() {
                return this
              },
              async limit() {
                return [
                  {
                    _id: intentId,
                    status: "pending",
                    expiresAt: new Date(Date.now() - 1000),
                    storageProvider: "local",
                    storageKey: sharedKey,
                    thumbnailKey: "",
                  },
                ]
              },
            }
          },
          async findOneAndUpdate(filter, update) {
            if (filter.status === "pending" && update.$set?.status === "expired") {
              return {
                _id: intentId,
                status: "expired",
                expiresAt: new Date(Date.now() - 1000),
                storageProvider: "local",
                storageKey: sharedKey,
                thumbnailKey: "",
              }
            }
            return null
          },
        },
        TravelDocument: {
          // Simulates confirm completing TravelDocument.save before purge delete.
          async exists({ storageKey }) {
            assert.equal(storageKey, sharedKey)
            return { _id: docA }
          },
        },
        deleteDocumentFiles: async () => {
          deleteCalls += 1
        },
      },
    })

    assert.equal(result.skippedInUse, 1)
    assert.equal(result.purged, 0)
    assert.equal(deleteCalls, 0)
  })

  it("protects shared storage keys referenced by any confirmed document", async () => {
    const intentId = new mongoose.Types.ObjectId()
    const sharedKey = "shared/user-key/file.pdf"
    let deleteCalls = 0

    const result = await purgeExpiredDocumentImports({
      deps: {
        DocumentImportIntent: {
          find() {
            return {
              sort() {
                return this
              },
              async limit() {
                return [
                  {
                    _id: intentId,
                    status: "pending",
                    expiresAt: new Date(Date.now() - 5000),
                    storageProvider: "local",
                    storageKey: sharedKey,
                    thumbnailKey: "shared/user-key/thumb.jpg",
                  },
                ]
              },
            }
          },
          async findOneAndUpdate(filter, update) {
            if (update.$set?.status === "expired") {
              return {
                _id: intentId,
                status: "expired",
                expiresAt: new Date(Date.now() - 5000),
                storageProvider: "local",
                storageKey: sharedKey,
                thumbnailKey: "shared/user-key/thumb.jpg",
              }
            }
            return null
          },
        },
        TravelDocument: {
          async exists({ storageKey }) {
            return storageKey === sharedKey ? { _id: docB } : null
          },
        },
        deleteDocumentFiles: async () => {
          deleteCalls += 1
          throw new Error("should not delete shared key")
        },
      },
    })

    assert.equal(result.skippedInUse, 1)
    assert.equal(deleteCalls, 0)
  })

  it("reverts claim so cleanup failures remain retryable", async () => {
    const intentId = new mongoose.Types.ObjectId()
    const updates = []

    const result = await purgeExpiredDocumentImports({
      deps: {
        DocumentImportIntent: {
          find() {
            return {
              sort() {
                return this
              },
              async limit() {
                return [
                  {
                    _id: intentId,
                    status: "pending",
                    expiresAt: new Date(Date.now() - 1000),
                    storageProvider: "local",
                    storageKey: "userA/orphan/file.pdf",
                    thumbnailKey: "",
                  },
                ]
              },
            }
          },
          async findOneAndUpdate(filter, update) {
            updates.push({ filterStatus: filter.status, next: update.$set.status })
            if (filter.status === "pending" && update.$set.status === "expired") {
              return {
                _id: intentId,
                status: "expired",
                expiresAt: new Date(Date.now() - 1000),
                storageProvider: "local",
                storageKey: "userA/orphan/file.pdf",
                thumbnailKey: "",
              }
            }
            if (filter.status === "expired" && update.$set.status === "pending") {
              return { _id: intentId, status: "pending" }
            }
            return null
          },
        },
        TravelDocument: {
          async exists() {
            return null
          },
        },
        deleteDocumentFiles: async () => {
          throw new Error("storage temporarily unavailable")
        },
      },
    })

    assert.equal(result.purged, 0)
    assert.equal(result.failed, 1)
    assert.equal(result.errors[0]?.id, String(intentId))
    assert.match(result.errors[0]?.message || "", /storage temporarily unavailable/)
    assert.ok(updates.some((u) => u.filterStatus === "pending" && u.next === "expired"))
    assert.ok(updates.some((u) => u.filterStatus === "expired" && u.next === "pending"))
  })

  it("ignores a second concurrent claim after the first worker wins", async () => {
    const intentId = new mongoose.Types.ObjectId()
    let claimAttempts = 0
    let deleteCalls = 0

    const fakeIntent = {
      find() {
        return {
          sort() {
            return this
          },
          async limit() {
            return [
              {
                _id: intentId,
                status: "pending",
                expiresAt: new Date(Date.now() - 1000),
                storageProvider: "local",
                storageKey: "userA/concurrent/file.pdf",
                thumbnailKey: "",
              },
            ]
          },
        }
      },
      async findOneAndUpdate(filter, update) {
        if (filter.status !== "pending" || update.$set?.status !== "expired") return null
        claimAttempts += 1
        if (claimAttempts > 1) return null
        return {
          _id: intentId,
          status: "expired",
          expiresAt: new Date(Date.now() - 1000),
          storageProvider: "local",
          storageKey: "userA/concurrent/file.pdf",
          thumbnailKey: "",
        }
      },
    }
    const fakeDoc = { async exists() { return null } }
    const deleteFiles = async () => {
      deleteCalls += 1
    }

    const first = await purgeExpiredDocumentImports({
      deps: { DocumentImportIntent: fakeIntent, TravelDocument: fakeDoc, deleteDocumentFiles: deleteFiles },
    })
    const second = await purgeExpiredDocumentImports({
      deps: { DocumentImportIntent: fakeIntent, TravelDocument: fakeDoc, deleteDocumentFiles: deleteFiles },
    })

    assert.equal(first.purged, 1)
    assert.equal(second.purged, 0)
    assert.equal(deleteCalls, 1)
    assert.equal(claimAttempts, 2)
  })

  it("registers an import purge processor and repeatable schedule", () => {
    assert.equal(typeof PROCESSORS[QUEUE_NAMES.DOCUMENT_IMPORT_PURGE], "function")
    assert.ok(QUEUE_NAMES.DOCUMENT_IMPORT_PURGE)
    const schedule = REPEAT_SCHEDULES.find((s) => s.queue === QUEUE_NAMES.DOCUMENT_IMPORT_PURGE)
    assert.ok(schedule)
    assert.equal(schedule.jobId, "sched:document-import-purge")
    assert.ok(schedule.every > 0)
    assert.ok(WORKER_QUEUES.includes(QUEUE_NAMES.DOCUMENT_IMPORT_PURGE))
  })
})

describe("pdf-text extraction source validation", () => {
  it("accepts pdf-text on TravelDocument and DocumentImportIntent schemas", () => {
    const docEnum = TravelDocument.schema.path("extractionSource").enumValues
    const intentEnum = DocumentImportIntent.schema.path("extractionSource").enumValues
    assert.ok(docEnum.includes("pdf-text"))
    assert.ok(intentEnum.includes("pdf-text"))
    assert.ok(docEnum.includes("gemini"))
    assert.ok(intentEnum.includes("gemini"))
  })
})
