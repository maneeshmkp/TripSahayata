/**
 * HTTP integration tests for Documents Library import flow.
 * Uses in-memory fakes + mocked OCR/storage only — never Mongo Atlas or S3.
 */
import { describe, it, before, after, beforeEach, afterEach } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import { randomUUID } from "node:crypto"
import express from "express"
import multer from "multer"
import mongoose from "mongoose"
import jwt from "jsonwebtoken"
import documentRoutes from "../routes/documents.js"
import { authDependencies } from "../middlewares/authMiddleware.js"
import errorHandler from "../middlewares/errorHandler.js"
import TravelDocument from "../models/TravelDocument.js"
import DocumentImportIntent from "../models/DocumentImportIntent.js"
import {
  previewDocumentImport,
  confirmDocumentImport,
  cancelDocumentImport,
  serializeImportPreview,
  documentImportDependencies,
} from "../services/documents/documentImportService.js"
import { documentTypeLabel } from "../constants/documentTypes.js"
import { serializeDocument } from "../services/documents/documentService.js"
import { PERMISSIONS, ROLES, resolvePermissions } from "../constants/rbac.js"
import { closeRedis } from "../config/redis.js"

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-document-http-jwt-secret-key-32chars"
process.env.DOCUMENT_SIGNING_SECRET =
  process.env.DOCUMENT_SIGNING_SECRET || "test-document-http-signing-secret-key!!"

const userA = new mongoose.Types.ObjectId()
const userB = new mongoose.Types.ObjectId()

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
)

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server))
  })
}

function request(server, { method, path, headers = {}, body, multipart } = {}) {
  const { port } = server.address()
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: method || "GET",
        headers,
      },
      (res) => {
        const chunks = []
        res.on("data", (c) => chunks.push(c))
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8")
          let parsed = {}
          try {
            parsed = raw ? JSON.parse(raw) : {}
          } catch {
            parsed = { raw }
          }
          resolve({ status: res.statusCode, body: parsed })
        })
      },
    )
    req.on("error", reject)
    if (multipart) {
      req.write(multipart.buffer)
      req.end()
    } else if (body != null) {
      req.end(typeof body === "string" ? body : JSON.stringify(body))
    } else {
      req.end()
    }
  })
}

function buildMultipart(fields, file) {
  const boundary = `----tripdoc${randomUUID().replace(/-/g, "")}`
  const parts = []
  for (const [name, value] of Object.entries(fields || {})) {
    parts.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    )
  }
  if (file) {
    parts.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
    )
  }
  const head = Buffer.from(parts.join(""), "utf8")
  const mid = file?.buffer || Buffer.alloc(0)
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8")
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    buffer: Buffer.concat([head, mid, tail]),
  }
}

function createMemoryStore() {
  const intents = new Map()
  const documents = new Map()
  const deletedKeys = []

  function asDoc(raw) {
    return {
      ...raw,
      toObject() {
        return { ...raw }
      },
      setDocumentNumber(num) {
        this.documentNumber = String(num || "")
      },
      async save() {
        documents.set(String(this._id), { ...this })
        return this
      },
    }
  }

  function asIntent(raw) {
    return {
      ...raw,
      async save() {
        intents.set(String(this._id), { ...this })
        return this
      },
    }
  }

  const IntentModel = {
    async create(data) {
      const row = asIntent({
        ...data,
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
      })
      intents.set(String(row._id), row)
      return row
    },
    async findOne(filter) {
      for (const row of intents.values()) {
        if (filter._id && String(row._id) !== String(filter._id)) continue
        if (filter.userId && String(row.userId) !== String(filter.userId)) continue
        if (filter.status && row.status !== filter.status) continue
        return asIntent(row)
      }
      return null
    },
    async findOneAndUpdate(filter, update) {
      const current = await IntentModel.findOne(filter)
      if (!current) return null
      if (filter.expiresAt?.$gt && current.expiresAt.getTime() <= filter.expiresAt.$gt.getTime()) {
        return null
      }
      Object.assign(current, update.$set || {})
      await current.save()
      return asIntent(current)
    },
  }

  const DocModel = {
    async findOne(filter) {
      for (const row of documents.values()) {
        if (filter.userId && String(row.userId) !== String(filter.userId)) continue
        if (filter.fileHash && row.fileHash !== filter.fileHash) continue
        if (filter.isDeleted?.$ne === true && row.isDeleted) continue
        if (filter._id && String(row._id) !== String(filter._id)) continue
        return asDoc(row)
      }
      return null
    },
  }

  const deps = {
    skipAudit: true,
    repairNullTenantDocuments: async () => {},
    runDocumentOcr: async () => ({
      ocrText: "",
      ocrFields: {
        travelerName: "",
        passportNumber: "",
        visaNumber: "",
        flightNumber: "",
        airline: "",
        origin: "",
        destination: "",
        departureAt: "",
        trainNumber: "",
        trainName: "",
        busOperator: "",
        boardingPoint: "",
        dropPoint: "",
        bookingReference: "",
        hotelName: "",
        city: "",
        checkIn: "",
        checkOut: "",
        issueDate: null,
        expiryDate: null,
      },
      source: "none",
      extractionStatus: "failed",
      recoveryHint: "No readable text was found. Enter the details manually before saving.",
    }),
    storeDocumentFile: async ({ userId, docId }) => ({
      storageProvider: "local",
      storageKey: `mem/${userId}/${docId}/file.bin`,
      fileUrl: "",
    }),
    storeThumbnail: async () => ({ thumbnailKey: "", thumbnailUrl: "" }),
    deleteDocumentFiles: async (meta) => {
      deletedKeys.push(meta.storageKey)
    },
    findDuplicateCandidates: async () => [],
    DocumentImportIntent: IntentModel,
    TravelDocument: DocModel,
    saveTravelDocument: async (fields) => {
      const doc = asDoc({
        ...fields,
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        documentNumber: fields._documentNumber || "",
      })
      documents.set(String(doc._id), doc)
      return doc
    },
  }

  return { intents, documents, deletedKeys, deps, IntentModel, DocModel }
}

function stubAuth(user) {
  return (req, res, next) => {
    if (!user) return res.status(401).json({ success: false, message: "Not authorized" })
    req.user = {
      _id: user._id,
      role: user.role || ROLES.USER,
      status: "active",
      toObject() {
        return { _id: this._id, role: this.role, status: this.status }
      },
    }
    req.auth = {
      role: req.user.role,
      permissions: resolvePermissions({ role: req.user.role }),
    }
    next()
  }
}

function createImportHarness({ authUser, getDeps }) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } })
  const app = express()
  app.use(express.json())

  const auth = stubAuth(authUser)

  const handleError = (res, err) => {
    const status = err.statusCode || 500
    const body = { success: false, message: err.message || "Request failed" }
    if (err.code) body.code = err.code
    if (err.duplicates) body.duplicates = err.duplicates
    if (err.preview) body.preview = err.preview
    return res.status(status).json(body)
  }

  app.post("/documents/preview", auth, upload.single("file"), async (req, res) => {
    try {
      if (!req.auth.permissions.includes(PERMISSIONS.DOCUMENTS_UPLOAD)) {
        return res.status(403).json({ success: false, message: "Forbidden" })
      }
      if (!req.file) {
        return res.status(400).json({ success: false, message: "No file received" })
      }
      const data = await previewDocumentImport(req.user._id, {
        file: req.file,
        body: req.body,
        req,
        deps: getDeps(),
      })
      res.status(200).json({ success: true, data })
    } catch (err) {
      handleError(res, err)
    }
  })

  app.post("/documents/confirm/:importId", auth, async (req, res) => {
    try {
      const result = await confirmDocumentImport(req.user._id, {
        importId: req.params.importId,
        body: req.body,
        req,
        deps: getDeps(),
      })
      res.status(201).json({ success: true, data: result.document, duplicatesIgnored: result.duplicatesIgnored })
    } catch (err) {
      handleError(res, err)
    }
  })

  app.post("/documents/cancel/:importId", auth, async (req, res) => {
    try {
      const data = await cancelDocumentImport(req.user._id, req.params.importId, getDeps())
      res.json({ success: true, data })
    } catch (err) {
      handleError(res, err)
    }
  })

  app.get("/documents/:id", auth, async (req, res) => {
    try {
      const deps = getDeps()
      const doc = await deps.TravelDocument.findOne({ _id: req.params.id, userId: req.user._id })
      if (!doc) return res.status(404).json({ success: false, message: "Document not found" })
      res.json({ success: true, data: serializeDocument(doc, { includeNumber: true }) })
    } catch (err) {
      handleError(res, err)
    }
  })

  return app
}

describe("documents import HTTP — unauthenticated (real routes)", () => {
  let server

  before(async () => {
    const app = express()
    app.use(express.json())
    app.use("/api/documents", documentRoutes)
    server = await listen(app)
  })

  after(async () => {
    if (server) await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    await closeRedis().catch(() => {})
  })

  it("rejects unauthenticated preview, confirm, cancel, and get", async () => {
    const id = new mongoose.Types.ObjectId().toString()
    const preview = await request(server, { method: "POST", path: "/api/documents/preview" })
    const confirm = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${id}`,
      headers: { "Content-Type": "application/json" },
      body: {},
    })
    const cancel = await request(server, { method: "POST", path: `/api/documents/cancel/${id}` })
    const get = await request(server, { method: "GET", path: `/api/documents/${id}` })
    assert.equal(preview.status, 401)
    assert.equal(confirm.status, 401)
    assert.equal(cancel.status, 401)
    assert.equal(get.status, 401)
  })
})

describe("documents import HTTP — authenticated harness (mocked OCR/storage)", () => {
  let server
  let store
  let authUser

  beforeEach(async () => {
    if (server) {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
      server = null
    }
    store = createMemoryStore()
    authUser = { _id: userA, role: ROLES.USER }
    const app = createImportHarness({
      authUser,
      getDeps: () => store.deps,
    })
    server = await listen(app)
  })

  after(async () => {
    if (server) await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    await closeRedis().catch(() => {})
  })

  it("previews and confirms a document, then retrieves it with not_verified booking status", async () => {
    const mp = buildMultipart(
      { documentType: "other", title: "Manual entry ticket" },
      { filename: "scan.png", mimeType: "image/png", buffer: tinyPng },
    )
    const preview = await request(server, {
      method: "POST",
      path: "/documents/preview",
      headers: { "Content-Type": mp.contentType, "Content-Length": mp.buffer.length },
      multipart: mp,
    })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.success, true)
    assert.ok(preview.body.data.importId)
    assert.equal(preview.body.data.bookingVerification, "not_verified")
    assert.equal(preview.body.data.extractionStatus, "failed")
    assert.ok(preview.body.data.recoveryHint)
    assert.equal(preview.body.data.ocrFields.bookingReference, "")

    const confirm = await request(server, {
      method: "POST",
      path: `/documents/confirm/${preview.body.data.importId}`,
      headers: { "Content-Type": "application/json" },
      body: {
        title: "Manual entry ticket",
        documentType: "other",
        travelerName: "Sample Traveler",
      },
    })
    assert.equal(confirm.status, 201)
    assert.equal(confirm.body.success, true)
    assert.equal(confirm.body.data.bookingVerification, "not_verified")
    assert.equal(confirm.body.data.title, "Manual entry ticket")
    assert.ok(confirm.body.data.id || confirm.body.data._id)

    const docId = confirm.body.data.id || confirm.body.data._id
    const fetched = await request(server, { method: "GET", path: `/documents/${docId}` })
    assert.equal(fetched.status, 200)
    assert.equal(fetched.body.data.bookingVerification, "not_verified")
    assert.equal(fetched.body.data.title, "Manual entry ticket")
  })

  it("returns 409 on duplicates and allows explicit save-anyway", async () => {
    store.deps.findDuplicateCandidates = async () => [
      {
        id: new mongoose.Types.ObjectId().toString(),
        title: "Earlier copy",
        documentType: "flight_ticket",
        documentTypeLabel: "Flight ticket",
        tripId: null,
        createdAt: new Date(),
        bookingReference: "ABC123",
        matchReason: "exact_file_hash",
      },
    ]

    const mp = buildMultipart(
      { documentType: "flight_ticket", title: "Flight PDF" },
      { filename: "t.png", mimeType: "image/png", buffer: tinyPng },
    )
    const preview = await request(server, {
      method: "POST",
      path: "/documents/preview",
      headers: { "Content-Type": mp.contentType, "Content-Length": mp.buffer.length },
      multipart: mp,
    })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.data.duplicates.length, 1)

    const blocked = await request(server, {
      method: "POST",
      path: `/documents/confirm/${preview.body.data.importId}`,
      headers: { "Content-Type": "application/json" },
      body: { title: "Flight PDF", documentType: "flight_ticket" },
    })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.body.code, "DOCUMENT_DUPLICATE")

    const forced = await request(server, {
      method: "POST",
      path: `/documents/confirm/${preview.body.data.importId}`,
      headers: { "Content-Type": "application/json" },
      body: { title: "Flight PDF", documentType: "flight_ticket", force: true },
    })
    assert.equal(forced.status, 201)
    assert.ok(Array.isArray(forced.body.duplicatesIgnored))
    assert.equal(forced.body.data.bookingVerification, "not_verified")
  })

  it("cancels an import for the owner and rejects cross-user cancel", async () => {
    const mp = buildMultipart(
      { documentType: "other", title: "Temp" },
      { filename: "t.png", mimeType: "image/png", buffer: tinyPng },
    )
    const preview = await request(server, {
      method: "POST",
      path: "/documents/preview",
      headers: { "Content-Type": mp.contentType, "Content-Length": mp.buffer.length },
      multipart: mp,
    })
    const importId = preview.body.data.importId

    // Cross-user cancel via service ownership (same store)
    await assert.rejects(
      () => cancelDocumentImport(userB, importId, store.deps),
      (err) => err.statusCode === 404,
    )

    const cancelled = await request(server, {
      method: "POST",
      path: `/documents/cancel/${importId}`,
    })
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.body.data.cancelled, true)
    assert.ok(store.deletedKeys.length >= 1)

    const again = await request(server, {
      method: "POST",
      path: `/documents/cancel/${importId}`,
    })
    assert.equal(again.status, 404)
  })

  it("keeps OCR failure fields empty for manual entry and never fabricates booking refs", async () => {
    const mp = buildMultipart(
      { documentType: "train_ticket", title: "Blurry scan" },
      { filename: "blur.png", mimeType: "image/png", buffer: tinyPng },
    )
    const preview = await request(server, {
      method: "POST",
      path: "/documents/preview",
      headers: { "Content-Type": mp.contentType, "Content-Length": mp.buffer.length },
      multipart: mp,
    })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.data.extractionStatus, "failed")
    assert.equal(preview.body.data.ocrFields.trainNumber, "")
    assert.equal(preview.body.data.ocrFields.bookingReference, "")
    assert.ok(preview.body.data.missingFields.includes("trainNumber"))
    assert.equal(preview.body.data.bookingVerification, "not_verified")

    const confirm = await request(server, {
      method: "POST",
      path: `/documents/confirm/${preview.body.data.importId}`,
      headers: { "Content-Type": "application/json" },
      body: {
        title: "Blurry scan",
        documentType: "train_ticket",
        ocrFields: { trainNumber: "12951", bookingReference: "AB12CD34" },
      },
    })
    assert.equal(confirm.status, 201)
    assert.equal(confirm.body.data.bookingVerification, "not_verified")
  })
})

describe("documents import serialize helpers", () => {
  it("keeps bookingVerification not_verified on preview serialization", () => {
    const preview = serializeImportPreview({
      _id: new mongoose.Types.ObjectId(),
      status: "pending",
      documentType: "other",
      title: "x",
      bookingVerification: "not_verified",
      ocrFields: {},
      missingFields: [],
      expiresAt: new Date(),
      createdAt: new Date(),
      mimeType: "image/png",
      fileSize: 10,
    })
    assert.equal(preview.bookingVerification, "not_verified")
  })
})

/**
 * Real `protect` + real document routes, with isolated JWT credentials and
 * in-memory TravelDocument / DocumentImportIntent stubs — no Atlas or S3.
 * loadUserFromToken still calls jwt.verify (and optional sid checks); only the
 * User/Session DB lookups are replaced.
 */
describe("documents HTTP — real protect auth + ownership (isolated)", () => {
  const originalLoad = authDependencies.loadUserFromToken
  const originalAttach = authDependencies.attachAuthContext
  const originalResolve = authDependencies.resolveTenant
  const originalDocFindOne = TravelDocument.findOne.bind(TravelDocument)
  const originalIntentFindOne = DocumentImportIntent.findOne.bind(DocumentImportIntent)
  const originalIntentFindOneAndUpdate = DocumentImportIntent.findOneAndUpdate.bind(DocumentImportIntent)

  let server
  let usersById
  let activeSessions
  let documentsById
  let intentsById

  function makeUser(id, role = ROLES.USER) {
    return {
      _id: id,
      status: "active",
      role,
      toObject() {
        return { _id: this._id, role: this.role, status: this.status }
      },
    }
  }

  function signAccess(userId, claims = {}, signOpts = {}) {
    return jwt.sign(
      { id: String(userId), ...claims },
      process.env.JWT_SECRET,
      { expiresIn: "1h", ...signOpts },
    )
  }

  function bearer(token) {
    return { Authorization: `Bearer ${token}` }
  }

  function matchesOwnership(row, filter) {
    if (filter._id && String(row._id) !== String(filter._id)) return false
    if (filter.userId && String(row.userId) !== String(filter.userId)) return false
    if (filter.status && row.status !== filter.status) return false
    if (filter.isDeleted?.$ne === true && row.isDeleted) return false
    if (filter.isDeleted === true && !row.isDeleted) return false
    if (filter.expiresAt?.$gt) {
      const exp = row.expiresAt instanceof Date ? row.expiresAt.getTime() : Number(row.expiresAt)
      if (!Number.isFinite(exp) || exp <= filter.expiresAt.$gt.getTime()) return false
    }
    if (filter.expiresAt?.$lte) {
      const exp = row.expiresAt instanceof Date ? row.expiresAt.getTime() : Number(row.expiresAt)
      if (!Number.isFinite(exp) || exp > filter.expiresAt.$lte.getTime()) return false
    }
    return true
  }

  function asIntent(raw) {
    return {
      ...raw,
      async save() {
        intentsById.set(String(this._id), { ...this })
        return this
      },
    }
  }

  function asDoc(raw) {
    return {
      ...raw,
      toObject() {
        return { ...raw }
      },
    }
  }

  function installIsolatedAuth() {
    usersById = new Map([
      [String(userA), makeUser(userA)],
      [String(userB), makeUser(userB)],
    ])
    activeSessions = new Set(["sess-active"])

    authDependencies.loadUserFromToken = async (token) => {
      // Real JWT crypto path (same verify call shape as production loadUserFromToken).
      const decoded = jwt.verify(token, process.env.JWT_SECRET)
      if (decoded.typ === "refresh") {
        const err = new Error("Refresh token cannot be used as access token")
        err.code = "INVALID_TOKEN_TYPE"
        throw err
      }
      const userId = decoded.id ?? decoded.userId
      if (!userId) return null
      if (decoded.sid) {
        if (!activeSessions.has(String(decoded.sid))) {
          const err = new Error("Session revoked or expired")
          err.code = "SESSION_REVOKED"
          throw err
        }
      }
      const user = usersById.get(String(userId))
      if (!user) return null
      user._jwtClaims = {
        role: decoded.role || user.role,
        permissions: Array.isArray(decoded.permissions)
          ? decoded.permissions
          : resolvePermissions({ ...user.toObject(), role: user.role }),
        tenantId: decoded.tenantId || null,
        sid: decoded.sid || null,
      }
      return user
    }
    // Keep production attachAuthContext; skip Tenant DB lookup.
    authDependencies.resolveTenant = (_req, _res, next) => next()
  }

  function installModelStubs() {
    documentsById = new Map()
    intentsById = new Map()

    TravelDocument.findOne = async (filter = {}) => {
      for (const row of documentsById.values()) {
        if (matchesOwnership(row, filter)) return asDoc(row)
      }
      return null
    }

    DocumentImportIntent.findOne = async (filter = {}) => {
      for (const row of intentsById.values()) {
        if (matchesOwnership(row, filter)) return asIntent({ ...row })
      }
      return null
    }

    DocumentImportIntent.findOneAndUpdate = async (filter = {}, update = {}) => {
      const current = await DocumentImportIntent.findOne(filter)
      if (!current) return null
      Object.assign(current, update.$set || {})
      await current.save()
      return asIntent(current)
    }
  }

  function restoreIsolation() {
    authDependencies.loadUserFromToken = originalLoad
    authDependencies.attachAuthContext = originalAttach
    authDependencies.resolveTenant = originalResolve
    TravelDocument.findOne = originalDocFindOne
    DocumentImportIntent.findOne = originalIntentFindOne
    DocumentImportIntent.findOneAndUpdate = originalIntentFindOneAndUpdate
  }

  function seedOwnedDocument(ownerId, overrides = {}) {
    const id = overrides._id || new mongoose.Types.ObjectId()
    const row = {
      _id: id,
      userId: ownerId,
      title: "Auth fixture ticket",
      documentType: "other",
      mimeType: "image/png",
      fileSize: 32,
      storageProvider: "local",
      storageKey: `test/${ownerId}/${id}/file.bin`,
      thumbnailKey: "",
      thumbnailUrl: "",
      originalFileName: "ticket.png",
      isDeleted: false,
      isFavorite: false,
      isPersonal: true,
      tags: [],
      ocrFields: {},
      bookingVerification: "not_verified",
      extractionStatus: "failed",
      createdAt: new Date(),
      ...overrides,
    }
    documentsById.set(String(id), row)
    return row
  }

  function seedPendingImport(ownerId, overrides = {}) {
    const id = overrides._id || new mongoose.Types.ObjectId()
    const row = {
      _id: id,
      userId: ownerId,
      status: "pending",
      documentType: "other",
      title: "Staging import",
      storageProvider: "local",
      storageKey: `test/${ownerId}/${id}/staging.bin`,
      thumbnailKey: "",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
      mimeType: "image/png",
      fileSize: 32,
      ocrFields: {},
      missingFields: [],
      bookingVerification: "not_verified",
      ...overrides,
    }
    intentsById.set(String(id), row)
    return row
  }

  before(async () => {
    const app = express()
    app.use(express.json())
    app.use("/api/documents", documentRoutes)
    app.use(errorHandler)
    server = await listen(app)
  })

  beforeEach(() => {
    installIsolatedAuth()
    installModelStubs()
  })

  afterEach(() => {
    restoreIsolation()
  })

  after(async () => {
    restoreIsolation()
    if (server) await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    await closeRedis().catch(() => {})
  })

  it("rejects missing credentials with 401 NO_TOKEN through real protect", async () => {
    const id = new mongoose.Types.ObjectId().toString()
    const res = await request(server, { method: "GET", path: `/api/documents/${id}` })
    assert.equal(res.status, 401)
    assert.equal(res.body.code, "NO_TOKEN")
    assert.equal(res.body.success, false)
  })

  it("rejects invalid JWT with 401 INVALID_JWT through real protect", async () => {
    const id = new mongoose.Types.ObjectId().toString()
    const res = await request(server, {
      method: "GET",
      path: `/api/documents/${id}`,
      headers: bearer("not-a-valid-jwt"),
    })
    assert.equal(res.status, 401)
    assert.equal(res.body.code, "INVALID_JWT")
  })

  it("rejects expired JWT with 401 TOKEN_EXPIRED through real protect", async () => {
    const token = signAccess(userA, {}, { expiresIn: -1 })
    const id = new mongoose.Types.ObjectId().toString()
    const res = await request(server, {
      method: "GET",
      path: `/api/documents/${id}`,
      headers: bearer(token),
    })
    assert.equal(res.status, 401)
    assert.equal(res.body.code, "TOKEN_EXPIRED")
  })

  it("rejects revoked session JWT with 401 SESSION_REVOKED through real protect", async () => {
    const token = signAccess(userA, { sid: "sess-revoked" })
    const id = new mongoose.Types.ObjectId().toString()
    const res = await request(server, {
      method: "GET",
      path: `/api/documents/${id}`,
      headers: bearer(token),
    })
    assert.equal(res.status, 401)
    assert.equal(res.body.code, "SESSION_REVOKED")
  })

  it("allows a valid JWT to read an owned document", async () => {
    const doc = seedOwnedDocument(userA)
    const token = signAccess(userA, { sid: "sess-active" })
    const res = await request(server, {
      method: "GET",
      path: `/api/documents/${doc._id}`,
      headers: bearer(token),
    })
    assert.equal(res.status, 200)
    assert.equal(res.body.success, true)
    assert.equal(res.body.data.title, "Auth fixture ticket")
    assert.equal(res.body.data.bookingVerification, "not_verified")
    assert.equal(String(res.body.data.userId), String(userA))
  })

  it("hides another user's document behind 404 ownership check", async () => {
    const doc = seedOwnedDocument(userA)
    const token = signAccess(userB, { sid: "sess-active" })
    const res = await request(server, {
      method: "GET",
      path: `/api/documents/${doc._id}`,
      headers: bearer(token),
    })
    assert.equal(res.status, 404)
    assert.match(String(res.body.message || ""), /not found/i)
  })

  it("cancels an owned import and rejects cross-user cancel through real routes", async () => {
    const intent = seedPendingImport(userA)
    const ownerToken = signAccess(userA, { sid: "sess-active" })
    const otherToken = signAccess(userB, { sid: "sess-active" })

    const cross = await request(server, {
      method: "POST",
      path: `/api/documents/cancel/${intent._id}`,
      headers: bearer(otherToken),
    })
    assert.equal(cross.status, 404)

    const cancelled = await request(server, {
      method: "POST",
      path: `/api/documents/cancel/${intent._id}`,
      headers: bearer(ownerToken),
    })
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.body.data.cancelled, true)
    assert.equal(intentsById.get(String(intent._id)).status, "cancelled")
  })

  it("rejects cross-user confirm of a pending import through real routes", async () => {
    const intent = seedPendingImport(userA)
    const otherToken = signAccess(userB, { sid: "sess-active" })
    const res = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${intent._id}`,
      headers: { ...bearer(otherToken), "Content-Type": "application/json" },
      body: { title: "Stolen confirm", documentType: "other" },
    })
    assert.equal(res.status, 404)
    assert.match(String(res.body.message || ""), /not found|already used/i)
  })
})

/**
 * Full preview → confirm → GET through real documentRoutes + real protect.
 *
 * Coverage class: mocked-persistence integration (NOT a disposable MongoDB).
 * Repo has no mongodb-memory-server / dedicated test DB. Controllers omit the
 * service deps bag, so documentImportDependencies swaps OCR/storage/models
 * while protect, RBAC, multer, and controllers stay production code.
 * TravelDocument.findOne is stubbed only so getDocumentById can read the same
 * in-memory store (documentService has no import-deps hook).
 */
describe("documents HTTP — real routes lifecycle (mocked persistence)", () => {
  const originalLoad = authDependencies.loadUserFromToken
  const originalAttach = authDependencies.attachAuthContext
  const originalResolve = authDependencies.resolveTenant
  const originalDocFindOne = TravelDocument.findOne.bind(TravelDocument)
  const originalImportDeps = { ...documentImportDependencies }

  const SYNTHETIC_OCR_TEXT =
    "SYNTHETIC TRAIN TICKET\nPassenger: Test Traveler\nTrain No: 12951\nPNR: AB12CD34"

  let server
  let usersById
  let activeSessions
  let documentsById
  let intentsById
  let storedFiles

  function makeUser(id, role = ROLES.USER) {
    return {
      _id: id,
      status: "active",
      role,
      toObject() {
        return { _id: this._id, role: this.role, status: this.status }
      },
    }
  }

  function signAccess(userId, claims = {}, signOpts = {}) {
    return jwt.sign(
      { id: String(userId), ...claims },
      process.env.JWT_SECRET,
      { expiresIn: "1h", ...signOpts },
    )
  }

  function bearer(token) {
    return { Authorization: `Bearer ${token}` }
  }

  function matchesOwnership(row, filter) {
    if (filter._id && String(row._id) !== String(filter._id)) return false
    if (filter.userId && String(row.userId) !== String(filter.userId)) return false
    if (filter.status && row.status !== filter.status) return false
    if (filter.fileHash && row.fileHash !== filter.fileHash) return false
    if (filter.isDeleted?.$ne === true && row.isDeleted) return false
    if (filter.expiresAt?.$gt) {
      const exp = row.expiresAt instanceof Date ? row.expiresAt.getTime() : Number(row.expiresAt)
      if (!Number.isFinite(exp) || exp <= filter.expiresAt.$gt.getTime()) return false
    }
    return true
  }

  function asIntent(raw) {
    return {
      ...raw,
      async save() {
        intentsById.set(String(this._id), { ...this })
        return this
      },
    }
  }

  function asDoc(raw) {
    return {
      ...raw,
      toObject() {
        return { ...raw }
      },
      setDocumentNumber(num) {
        this.documentNumberEnc = String(num || "")
      },
      getDocumentNumber() {
        return this.documentNumberEnc || ""
      },
      async save() {
        documentsById.set(String(this._id), { ...this })
        return this
      },
    }
  }

  function findOneResult(row) {
    const value = row ? asDoc(row) : null
    const result = {
      select: async () => value,
      then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
    }
    return result
  }

  function buildMemoryIntentModel() {
    return {
      async create(data) {
        const row = asIntent({
          ...data,
          _id: new mongoose.Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        intentsById.set(String(row._id), row)
        return row
      },
      async findOne(filter = {}) {
        for (const row of intentsById.values()) {
          if (matchesOwnership(row, filter)) return asIntent({ ...row })
        }
        return null
      },
      async findOneAndUpdate(filter = {}, update = {}) {
        for (const row of intentsById.values()) {
          if (!matchesOwnership(row, filter)) continue
          Object.assign(row, update.$set || {})
          intentsById.set(String(row._id), row)
          return asIntent({ ...row })
        }
        return null
      },
    }
  }

  function buildMemoryDocModel() {
    function MemoryTravelDocument(fields = {}) {
      Object.assign(this, fields)
      if (!this._id) this._id = new mongoose.Types.ObjectId()
      if (!this.createdAt) this.createdAt = new Date()
      this.setDocumentNumber = (num) => {
        this.documentNumberEnc = String(num || "")
      }
      this.getDocumentNumber = () => this.documentNumberEnc || ""
      this.toObject = () => ({ ...this })
      this.save = async () => {
        documentsById.set(String(this._id), { ...this })
        return this
      }
    }
    MemoryTravelDocument.findOne = async (filter = {}) => {
      for (const row of documentsById.values()) {
        if (matchesOwnership(row, filter)) return findOneResult(row)
      }
      return findOneResult(null)
    }
    return MemoryTravelDocument
  }

  function installIsolatedAuth() {
    usersById = new Map([
      [String(userA), makeUser(userA)],
      [String(userB), makeUser(userB)],
    ])
    activeSessions = new Set(["sess-active"])

    authDependencies.loadUserFromToken = async (token) => {
      const decoded = jwt.verify(token, process.env.JWT_SECRET)
      if (decoded.typ === "refresh") {
        const err = new Error("Refresh token cannot be used as access token")
        err.code = "INVALID_TOKEN_TYPE"
        throw err
      }
      const userId = decoded.id ?? decoded.userId
      if (!userId) return null
      if (decoded.sid && !activeSessions.has(String(decoded.sid))) {
        const err = new Error("Session revoked or expired")
        err.code = "SESSION_REVOKED"
        throw err
      }
      const user = usersById.get(String(userId))
      if (!user) return null
      user._jwtClaims = {
        role: decoded.role || user.role,
        permissions: resolvePermissions({ ...user.toObject(), role: user.role }),
        tenantId: decoded.tenantId || null,
        sid: decoded.sid || null,
      }
      return user
    }
    authDependencies.resolveTenant = (_req, _res, next) => next()
  }

  function installLifecycleDeps() {
    documentsById = new Map()
    intentsById = new Map()
    storedFiles = new Map()

    const IntentModel = buildMemoryIntentModel()
    const DocModel = buildMemoryDocModel()

    documentImportDependencies.runDocumentOcr = async () => ({
      ocrText: SYNTHETIC_OCR_TEXT,
      ocrFields: {
        travelerName: "Test Traveler",
        passportNumber: "",
        visaNumber: "",
        flightNumber: "",
        airline: "",
        origin: "",
        destination: "",
        departureAt: "",
        trainNumber: "12951",
        trainName: "",
        busOperator: "",
        boardingPoint: "",
        dropPoint: "",
        bookingReference: "AB12CD34",
        hotelName: "",
        city: "",
        checkIn: "",
        checkOut: "",
        issueDate: null,
        expiryDate: null,
      },
      source: "regex",
      extractionStatus: "completed",
    })
    documentImportDependencies.storeDocumentFile = async ({ userId, docId, buffer }) => {
      const storageKey = `mem/${userId}/${docId}/file.bin`
      storedFiles.set(storageKey, buffer)
      return { storageProvider: "local", storageKey, fileUrl: "" }
    }
    documentImportDependencies.storeThumbnail = async () => ({ thumbnailKey: "", thumbnailUrl: "" })
    documentImportDependencies.deleteDocumentFiles = async (meta) => {
      if (meta?.storageKey) storedFiles.delete(meta.storageKey)
    }
    documentImportDependencies.DocumentImportIntent = IntentModel
    documentImportDependencies.TravelDocument = DocModel
    documentImportDependencies.repairNullTenantDocuments = async () => {}
    documentImportDependencies.skipAudit = true
    documentImportDependencies.saveTravelDocument = async (fields) => {
      const doc = new DocModel(fields)
      const docNum =
        fields._documentNumber ||
        fields.ocrFields?.passportNumber ||
        fields.ocrFields?.visaNumber ||
        fields.ocrFields?.bookingReference ||
        ""
      if (docNum) doc.setDocumentNumber(docNum)
      await doc.save()
      return doc
    }
    documentImportDependencies.findDuplicateCandidates = async (userId, { fileHash } = {}) => {
      if (!fileHash) return []
      const out = []
      for (const row of documentsById.values()) {
        if (String(row.userId) !== String(userId)) continue
        if (row.isDeleted) continue
        if (row.fileHash !== fileHash) continue
        out.push({
          id: String(row._id),
          title: row.title,
          documentType: row.documentType,
          documentTypeLabel: documentTypeLabel(row.documentType),
          tripId: row.tripId ? String(row.tripId) : null,
          createdAt: row.createdAt,
          bookingReference: row.ocrFields?.bookingReference || "",
          matchReason: "exact_file_hash",
        })
      }
      return out.slice(0, 8)
    }

    // getDocumentById reads TravelDocument directly (no import-deps hook).
    TravelDocument.findOne = async (filter = {}) => {
      for (const row of documentsById.values()) {
        if (matchesOwnership(row, filter)) return asDoc(row)
      }
      return null
    }
  }

  function restoreLifecycle() {
    authDependencies.loadUserFromToken = originalLoad
    authDependencies.attachAuthContext = originalAttach
    authDependencies.resolveTenant = originalResolve
    TravelDocument.findOne = originalDocFindOne
    Object.assign(documentImportDependencies, originalImportDeps)
  }

  before(async () => {
    const app = express()
    app.use(express.json())
    app.use("/api/documents", documentRoutes)
    app.use(errorHandler)
    server = await listen(app)
  })

  beforeEach(() => {
    installIsolatedAuth()
    installLifecycleDeps()
  })

  afterEach(() => {
    restoreLifecycle()
  })

  after(async () => {
    restoreLifecycle()
    if (server) await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    await closeRedis().catch(() => {})
  })

  it("previews, confirms, and retrieves a document through real routes and protect", async () => {
    const token = signAccess(userA, { sid: "sess-active" })
    const mp = buildMultipart(
      { documentType: "train_ticket", title: "Lifecycle train ticket" },
      { filename: "train-scan.png", mimeType: "image/png", buffer: tinyPng },
    )

    const preview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(token),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    assert.equal(preview.status, 200, JSON.stringify(preview.body))
    assert.equal(preview.body.success, true)
    assert.ok(preview.body.data.importId)
    assert.equal(preview.body.data.extractionStatus, "completed")
    assert.equal(preview.body.data.extractionSource, "regex")
    assert.equal(preview.body.data.bookingVerification, "not_verified")
    assert.equal(preview.body.data.ocrFields.travelerName, "Test Traveler")
    assert.equal(preview.body.data.ocrFields.trainNumber, "12951")
    assert.equal(preview.body.data.ocrFields.bookingReference, "AB12CD34")
    assert.equal(storedFiles.size, 1)

    const confirm = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${preview.body.data.importId}`,
      headers: { ...bearer(token), "Content-Type": "application/json" },
      body: {
        title: "Lifecycle train ticket",
        documentType: "train_ticket",
        travelerName: "Test Traveler",
      },
    })
    assert.equal(confirm.status, 201, JSON.stringify(confirm.body))
    assert.equal(confirm.body.success, true)
    assert.equal(confirm.body.data.title, "Lifecycle train ticket")
    assert.equal(confirm.body.data.documentType, "train_ticket")
    assert.equal(confirm.body.data.extractionStatus, "completed")
    assert.equal(confirm.body.data.extractionSource, "regex")
    assert.equal(confirm.body.data.bookingVerification, "not_verified")
    assert.equal(String(confirm.body.data.userId), String(userA))
    assert.match(String(confirm.body.data.ocrText || ""), /SYNTHETIC TRAIN TICKET/)
    assert.equal(confirm.body.data.ocrFields.trainNumber, "12951")
    assert.equal(confirm.body.data.ocrFields.bookingReference, "AB12CD34")
    assert.equal(documentsById.size, 1)

    const docId = confirm.body.data.id || confirm.body.data._id
    const fetched = await request(server, {
      method: "GET",
      path: `/api/documents/${docId}`,
      headers: bearer(token),
    })
    assert.equal(fetched.status, 200, JSON.stringify(fetched.body))
    assert.equal(fetched.body.data.title, "Lifecycle train ticket")
    assert.equal(fetched.body.data.extractionSource, "regex")
    assert.equal(fetched.body.data.bookingVerification, "not_verified")
    assert.equal(String(fetched.body.data.userId), String(userA))
    assert.match(String(fetched.body.data.ocrText || ""), /SYNTHETIC TRAIN TICKET/)
  })

  it("blocks duplicate confirm then allows explicit save-anyway through real routes", async () => {
    const token = signAccess(userA, { sid: "sess-active" })
    const mp = buildMultipart(
      { documentType: "train_ticket", title: "Duplicate lifecycle ticket" },
      { filename: "dup-scan.png", mimeType: "image/png", buffer: tinyPng },
    )

    const firstPreview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(token),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    assert.equal(firstPreview.status, 200)
    const firstConfirm = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${firstPreview.body.data.importId}`,
      headers: { ...bearer(token), "Content-Type": "application/json" },
      body: { title: "Duplicate lifecycle ticket", documentType: "train_ticket" },
    })
    assert.equal(firstConfirm.status, 201)

    const secondPreview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(token),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    assert.equal(secondPreview.status, 200, JSON.stringify(secondPreview.body))
    assert.ok(Array.isArray(secondPreview.body.data.duplicates))
    assert.equal(secondPreview.body.data.duplicates.length, 1)
    assert.equal(secondPreview.body.data.duplicates[0].matchReason, "exact_file_hash")

    const blocked = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${secondPreview.body.data.importId}`,
      headers: { ...bearer(token), "Content-Type": "application/json" },
      body: { title: "Duplicate lifecycle ticket", documentType: "train_ticket" },
    })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.body.code, "DOCUMENT_DUPLICATE")

    const forced = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${secondPreview.body.data.importId}`,
      headers: { ...bearer(token), "Content-Type": "application/json" },
      body: { title: "Duplicate lifecycle ticket", documentType: "train_ticket", force: true },
    })
    assert.equal(forced.status, 201, JSON.stringify(forced.body))
    assert.ok(Array.isArray(forced.body.duplicatesIgnored))
    assert.equal(forced.body.duplicatesIgnored.length, 1)
    assert.equal(forced.body.data.bookingVerification, "not_verified")
    assert.equal(documentsById.size, 2)
  })
})
