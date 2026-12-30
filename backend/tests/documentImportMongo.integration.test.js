/**
 * Real-MongoDB integration tests for Documents Library import lifecycle.
 *
 * Isolation:
 * - Connects only to mongodb://127.0.0.1:27017/tripsahayata_docs_it_*
 * - Never uses backend/.env Atlas MONGO_URI for the connection
 * - Drops only the isolated database on cleanup
 * - OCR mocked; files written under a temp local directory (no S3)
 *
 * Real path covered:
 * - protect → jwt.verify → User.findById + Session.findOne
 * - document routes/controllers + real DocumentImportIntent / TravelDocument
 */
import { describe, it, before, after, beforeEach } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { randomUUID } from "node:crypto"
import express from "express"
import mongoose from "mongoose"
import jwt from "jsonwebtoken"

import {
  buildIsolatedDocsMongoUri,
  probeLocalMongo,
  connectIsolatedMongo,
  dropIsolatedDatabaseAndDisconnect,
  assertSafeTestMongoUri,
} from "./helpers/isolatedMongo.js"
import documentRoutes from "../routes/documents.js"
import errorHandler from "../middlewares/errorHandler.js"
import { authDependencies } from "../middlewares/authMiddleware.js"
import { documentImportDependencies } from "../services/documents/documentImportService.js"
import User from "../models/User.js"
import Session from "../models/Session.js"
import Tenant from "../models/Tenant.js"
import TravelDocument from "../models/TravelDocument.js"
import DocumentImportIntent from "../models/DocumentImportIntent.js"
import { ROLES } from "../constants/rbac.js"
import { PLANS, TENANT_STATUSES, TENANT_ROLES } from "../constants/plans.js"
import { closeRedis } from "../config/redis.js"

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-docs-mongo-jwt-secret-key-32chars!!"
process.env.DOCUMENT_SIGNING_SECRET =
  process.env.DOCUMENT_SIGNING_SECRET || "test-docs-mongo-signing-secret-key!!!"
process.env.STORAGE_PROVIDER = "local"

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
)

const SYNTHETIC_OCR_TEXT =
  "SYNTHETIC TRAIN TICKET\nPassenger: Mongo Traveler\nTrain No: 12951\nPNR: MNGO1234"

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server))
  })
}

function request(server, { method, path: urlPath, headers = {}, body, multipart } = {}) {
  const { port } = server.address()
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: urlPath,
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

describe("documents HTTP — real MongoDB lifecycle (isolated local DB)", () => {
  const originalImportDeps = { ...documentImportDependencies }
  const originalAuth = {
    loadUserFromToken: authDependencies.loadUserFromToken,
    attachAuthContext: authDependencies.attachAuthContext,
    resolveTenant: authDependencies.resolveTenant,
  }
  const savedMongoUri = process.env.MONGO_URI
  const savedMongoUriAlt = process.env.MONGODB_URI

  let server
  let dbName
  let testUri
  let uploadRoot
  let userA
  let userB
  let sessionA
  let sessionB
  let tokenA
  let tokenB

  function bearer(token) {
    return { Authorization: `Bearer ${token}` }
  }

  function signAccess(user, session) {
    return jwt.sign(
      {
        id: String(user._id),
        role: user.role,
        tenantId: user.tenantId ? String(user.tenantId) : null,
        sid: String(session._id),
        typ: "access",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" },
    )
  }

  async function createFixtureUser(label) {
    const slug = `docs-it-${label}-${randomUUID().slice(0, 8)}`
    const tenant = await Tenant.create({
      name: `Docs IT ${label}`,
      slug,
      plan: PLANS.FREE,
      status: TENANT_STATUSES.ACTIVE,
    })
    const user = await User.create({
      name: `Docs IT ${label}`,
      email: `${slug}@example.com`,
      password: "TestPass123!",
      role: ROLES.USER,
      status: "active",
      tenantId: tenant._id,
      tenantRole: TENANT_ROLES.OWNER,
      authProviders: ["local"],
      emailVerified: true,
    })
    tenant.owner = user._id
    await tenant.save()
    const session = await Session.create({
      userId: user._id,
      refreshTokenHash: `pending-${randomUUID()}`,
      deviceId: randomUUID(),
      deviceName: "docs-it",
      userAgent: "docs-mongo-integration",
      ip: "127.0.0.1",
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      revokedAt: null,
    })
    return { user, tenant, session, token: signAccess(user, session) }
  }

  function installExternalMocks() {
    documentImportDependencies.runDocumentOcr = async () => ({
      ocrText: SYNTHETIC_OCR_TEXT,
      ocrFields: {
        travelerName: "Mongo Traveler",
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
        bookingReference: "MNGO1234",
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

    documentImportDependencies.storeDocumentFile = async ({ userId, docId, buffer, originalName }) => {
      const safe = String(originalName || "file.bin").replace(/[^a-zA-Z0-9._-]/g, "_")
      const storageKey = path.posix.join(String(userId), String(docId), safe)
      const fullPath = path.join(uploadRoot, storageKey)
      await fs.mkdir(path.dirname(fullPath), { recursive: true })
      await fs.writeFile(fullPath, buffer)
      // Guard: never write outside the temp upload root.
      if (!fullPath.startsWith(uploadRoot)) {
        throw new Error("Refusing to write document outside isolated upload root")
      }
      return { storageProvider: "local", storageKey, fileUrl: "" }
    }
    documentImportDependencies.storeThumbnail = async () => ({ thumbnailKey: "", thumbnailUrl: "" })
    documentImportDependencies.deleteDocumentFiles = async (meta) => {
      if (!meta?.storageKey) return
      const fullPath = path.join(uploadRoot, meta.storageKey)
      if (!fullPath.startsWith(uploadRoot)) {
        throw new Error("Refusing to delete document outside isolated upload root")
      }
      await fs.unlink(fullPath).catch(() => {})
    }
    // Keep real mongoose models + duplicate finder + tenant repair.
    documentImportDependencies.DocumentImportIntent = DocumentImportIntent
    documentImportDependencies.TravelDocument = TravelDocument
    documentImportDependencies.saveTravelDocument = null
    documentImportDependencies.skipAudit = true
  }

  before(async () => {
    const localUp = await probeLocalMongo()
    if (!localUp) {
      throw new Error(
        "Aborting: local MongoDB is not reachable on 127.0.0.1:27017. " +
          "Start the travelplan-mongo Docker service (or local mongod) before running this suite. " +
          "Refusing to fall back to Atlas / application MONGO_URI.",
      )
    }

    // Explicitly ignore application Atlas URI for this suite.
    const isolated = buildIsolatedDocsMongoUri()
    testUri = isolated.uri
    dbName = assertSafeTestMongoUri(testUri)
    process.env.MONGO_URI = testUri
    process.env.MONGODB_URI = testUri

    uploadRoot = await fs.mkdtemp(path.join(os.tmpdir(), "tripsahayata-docs-it-"))
    process.env.DOCUMENT_UPLOAD_DIR = uploadRoot

    dbName = await connectIsolatedMongo(testUri)
    assert.match(dbName, /^tripsahayata_docs_it_/)

    // Production authDependencies — real User/Session lookups.
    authDependencies.loadUserFromToken = originalAuth.loadUserFromToken
    authDependencies.attachAuthContext = originalAuth.attachAuthContext
    authDependencies.resolveTenant = originalAuth.resolveTenant

    installExternalMocks()

    const a = await createFixtureUser("a")
    const b = await createFixtureUser("b")
    userA = a.user
    userB = b.user
    sessionA = a.session
    sessionB = b.session
    tokenA = a.token
    tokenB = b.token

    const app = express()
    app.use(express.json())
    app.use("/api/documents", documentRoutes)
    app.use(errorHandler)
    server = await listen(app)
  })

  beforeEach(async () => {
    installExternalMocks()
    // Isolate file-hash duplicate detection across cases (same tiny PNG fixture).
    if (userA?._id && userB?._id) {
      await TravelDocument.deleteMany({ userId: { $in: [userA._id, userB._id] } })
      await DocumentImportIntent.deleteMany({ userId: { $in: [userA._id, userB._id] } })
    }
  })

  after(async () => {
    Object.assign(documentImportDependencies, originalImportDeps)
    authDependencies.loadUserFromToken = originalAuth.loadUserFromToken
    authDependencies.attachAuthContext = originalAuth.attachAuthContext
    authDependencies.resolveTenant = originalAuth.resolveTenant

    if (server) {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    }

    if (uploadRoot) {
      await fs.rm(uploadRoot, { recursive: true, force: true }).catch(() => {})
    }

    try {
      await dropIsolatedDatabaseAndDisconnect()
    } finally {
      if (savedMongoUri === undefined) delete process.env.MONGO_URI
      else process.env.MONGO_URI = savedMongoUri
      if (savedMongoUriAlt === undefined) delete process.env.MONGODB_URI
      else process.env.MONGODB_URI = savedMongoUriAlt
      await closeRedis().catch(() => {})
    }
  })

  it("loads real User + Session through protect for a valid access token", async () => {
    const res = await request(server, {
      method: "GET",
      path: `/api/documents/${new mongoose.Types.ObjectId()}`,
      headers: bearer(tokenA),
    })
    // Authenticated; ownership miss → 404 (not 401).
    assert.equal(res.status, 404)
    assert.match(String(res.body.message || ""), /not found/i)

    const session = await Session.findOne({
      _id: sessionA._id,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }).lean()
    assert.ok(session, "session row must exist in isolated Mongo")
    const user = await User.findById(userA._id).select("-password")
    assert.ok(user)
    assert.equal(user.status, "active")
  })

  it("previews, confirms, and retrieves a persisted document through real routes", async () => {
    const mp = buildMultipart(
      { documentType: "train_ticket", title: "Mongo lifecycle ticket" },
      { filename: "train-mongo.png", mimeType: "image/png", buffer: tinyPng },
    )

    const preview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(tokenA),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    assert.equal(preview.status, 200, JSON.stringify(preview.body))
    assert.ok(preview.body.data.importId)
    assert.equal(preview.body.data.extractionStatus, "completed")
    assert.equal(preview.body.data.extractionSource, "regex")
    assert.equal(preview.body.data.bookingVerification, "not_verified")
    assert.equal(preview.body.data.ocrFields.travelerName, "Mongo Traveler")
    assert.equal(preview.body.data.ocrFields.bookingReference, "MNGO1234")

    const intent = await DocumentImportIntent.findById(preview.body.data.importId)
    assert.ok(intent)
    assert.equal(String(intent.userId), String(userA._id))
    assert.equal(intent.status, "pending")
    assert.equal(intent.ocrText.includes("SYNTHETIC TRAIN TICKET"), true)

    const confirm = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${preview.body.data.importId}`,
      headers: { ...bearer(tokenA), "Content-Type": "application/json" },
      body: {
        title: "Mongo lifecycle ticket",
        documentType: "train_ticket",
        travelerName: "Mongo Traveler",
      },
    })
    assert.equal(confirm.status, 201, JSON.stringify(confirm.body))
    assert.equal(confirm.body.data.title, "Mongo lifecycle ticket")
    assert.equal(confirm.body.data.extractionSource, "regex")
    assert.equal(confirm.body.data.bookingVerification, "not_verified")
    assert.equal(String(confirm.body.data.userId), String(userA._id))
    assert.match(String(confirm.body.data.ocrText || ""), /SYNTHETIC TRAIN TICKET/)

    const docId = confirm.body.data.id || confirm.body.data._id
    const persisted = await TravelDocument.findById(docId)
    assert.ok(persisted)
    assert.equal(String(persisted.userId), String(userA._id))
    assert.equal(persisted.documentType, "train_ticket")
    assert.equal(persisted.extractionSource, "regex")
    assert.equal(persisted.bookingVerification, "not_verified")
    assert.equal(persisted.ocrFields.trainNumber, "12951")
    assert.equal(persisted.ocrText.includes("SYNTHETIC TRAIN TICKET"), true)
    assert.equal(persisted.storageProvider, "local")

    const storedPath = path.join(uploadRoot, persisted.storageKey)
    assert.equal(storedPath.startsWith(uploadRoot), true)
    const storedBytes = await fs.readFile(storedPath)
    assert.equal(Buffer.compare(storedBytes, tinyPng), 0)

    const fetched = await request(server, {
      method: "GET",
      path: `/api/documents/${docId}`,
      headers: bearer(tokenA),
    })
    assert.equal(fetched.status, 200, JSON.stringify(fetched.body))
    assert.equal(fetched.body.data.title, "Mongo lifecycle ticket")
    assert.equal(fetched.body.data.bookingVerification, "not_verified")
    assert.equal(fetched.body.data.extractionSource, "regex")
    assert.match(String(fetched.body.data.ocrText || ""), /SYNTHETIC TRAIN TICKET/)
  })

  it("denies cross-user GET and cancel against Mongo-backed ownership", async () => {
    const mp = buildMultipart(
      { documentType: "other", title: "Owner only" },
      { filename: "owner.png", mimeType: "image/png", buffer: tinyPng },
    )
    const preview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(tokenA),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    assert.equal(preview.status, 200)

    const crossCancel = await request(server, {
      method: "POST",
      path: `/api/documents/cancel/${preview.body.data.importId}`,
      headers: bearer(tokenB),
    })
    assert.equal(crossCancel.status, 404)

    const confirm = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${preview.body.data.importId}`,
      headers: { ...bearer(tokenA), "Content-Type": "application/json" },
      body: { title: "Owner only", documentType: "other" },
    })
    assert.equal(confirm.status, 201)
    const docId = confirm.body.data.id || confirm.body.data._id

    const crossGet = await request(server, {
      method: "GET",
      path: `/api/documents/${docId}`,
      headers: bearer(tokenB),
    })
    assert.equal(crossGet.status, 404)
  })

  it("cancels a pending import for the owner and removes staging files", async () => {
    const mp = buildMultipart(
      { documentType: "other", title: "Cancel me" },
      { filename: "cancel.png", mimeType: "image/png", buffer: tinyPng },
    )
    const preview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(tokenA),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    const intent = await DocumentImportIntent.findById(preview.body.data.importId)
    assert.ok(intent)
    const stagingPath = path.join(uploadRoot, intent.storageKey)
    await fs.access(stagingPath)

    const cancelled = await request(server, {
      method: "POST",
      path: `/api/documents/cancel/${preview.body.data.importId}`,
      headers: bearer(tokenA),
    })
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.body.data.cancelled, true)

    const after = await DocumentImportIntent.findById(preview.body.data.importId)
    assert.equal(after.status, "cancelled")
    await assert.rejects(() => fs.access(stagingPath))
  })

  it("detects duplicate imports and allows explicit force-confirm", async () => {
    const mp = buildMultipart(
      { documentType: "train_ticket", title: "Dup mongo ticket" },
      { filename: "dup-mongo.png", mimeType: "image/png", buffer: tinyPng },
    )

    const firstPreview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(tokenA),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    assert.equal(firstPreview.status, 200)
    const firstConfirm = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${firstPreview.body.data.importId}`,
      headers: { ...bearer(tokenA), "Content-Type": "application/json" },
      body: { title: "Dup mongo ticket", documentType: "train_ticket" },
    })
    assert.equal(firstConfirm.status, 201)

    const secondPreview = await request(server, {
      method: "POST",
      path: "/api/documents/preview",
      headers: {
        ...bearer(tokenA),
        "Content-Type": mp.contentType,
        "Content-Length": mp.buffer.length,
      },
      multipart: mp,
    })
    assert.equal(secondPreview.status, 200, JSON.stringify(secondPreview.body))
    assert.ok(secondPreview.body.data.duplicates.length >= 1)
    assert.equal(secondPreview.body.data.duplicates[0].matchReason, "exact_file_hash")

    const blocked = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${secondPreview.body.data.importId}`,
      headers: { ...bearer(tokenA), "Content-Type": "application/json" },
      body: { title: "Dup mongo ticket", documentType: "train_ticket" },
    })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.body.code, "DOCUMENT_DUPLICATE")

    const forced = await request(server, {
      method: "POST",
      path: `/api/documents/confirm/${secondPreview.body.data.importId}`,
      headers: { ...bearer(tokenA), "Content-Type": "application/json" },
      body: { title: "Dup mongo ticket", documentType: "train_ticket", force: true },
    })
    assert.equal(forced.status, 201, JSON.stringify(forced.body))
    assert.ok(Array.isArray(forced.body.duplicatesIgnored))
    assert.equal(forced.body.data.bookingVerification, "not_verified")

    const count = await TravelDocument.countDocuments({ userId: userA._id, title: "Dup mongo ticket" })
    assert.equal(count, 2)
  })
})
