import { Server } from "socket.io"
import jwt from "jsonwebtoken"
import User from "../models/User.js"
import { logSocket } from "../logger/index.js"
import { recordSocketConnect, recordSocketDisconnect } from "../services/monitoring/metricsStore.js"
import {
  isRedisConfigured,
  logRedis,
  resolveRedisUrl,
  waitForRedisReady,
} from "../config/redis.js"
import { getAllowedOrigins } from "../config/corsOrigins.js"

/** @type {import("socket.io").Server | null} */
let io = null

/** @type {import("ioredis").default[]} */
let socketRedisClients = []

/** @type {Promise<boolean> | null} */
let adapterPromise = null

function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret) throw new Error("JWT_SECRET is not configured")
  return secret
}

function extractToken(socket) {
  const authToken = socket.handshake?.auth?.token
  if (typeof authToken === "string" && authToken.trim()) return authToken.trim()

  const header = socket.handshake?.headers?.authorization
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice(7).trim()
  }

  const queryToken = socket.handshake?.query?.token
  if (typeof queryToken === "string" && queryToken.trim()) return queryToken.trim()

  return null
}

export function userRoom(userId) {
  return `user:${String(userId)}`
}

export function tripRoom(tripId) {
  return `trip:${String(tripId)}`
}

const MAX_TRIP_ROOMS_PER_SOCKET = 10
const OBJECT_ID = /^[a-f0-9]{24}$/i

/**
 * Trip rooms carry shared itinerary updates only. Catalog trips without an owner are never shared,
 * because their per-user data (bookings, expenses) is private to each traveller.
 */
export function canJoinTripRoom(itinerary, userId) {
  if (!itinerary || !userId) return false
  const owner = itinerary.ownerId?._id || itinerary.ownerId
  if (!owner) return false
  if (String(owner) === String(userId)) return true
  return (itinerary.collaborators || []).some((c) => String(c.userId?._id || c.userId) === String(userId))
}

async function loadTripForRoom(tripId) {
  const { findItineraryDocument } = await import("../utils/itineraryVisibility.js")
  const found = await findItineraryDocument(tripId, (q) => q.select("ownerId collaborators").lean())
  return found.status === "found" ? found.itinerary : null
}

/**
 * Join a trip room after verifying owner/collaborator access.
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
export async function handleTripSubscribe(socket, tripId, { loadTrip = loadTripForRoom } = {}) {
  const id = String(tripId || "")
  if (!OBJECT_ID.test(id)) return { ok: false, error: "invalid_trip" }
  const joined = [...(socket.rooms || [])].filter((r) => String(r).startsWith("trip:"))
  if (joined.includes(tripRoom(id))) return { ok: true }
  if (joined.length >= MAX_TRIP_ROOMS_PER_SOCKET) return { ok: false, error: "too_many_rooms" }
  let itinerary = null
  try {
    itinerary = await loadTrip(id)
  } catch {
    return { ok: false, error: "unavailable" }
  }
  if (!canJoinTripRoom(itinerary, socket.userId)) return { ok: false, error: "forbidden" }
  await socket.join(tripRoom(id))
  return { ok: true }
}

/**
 * Attach Socket.IO Redis adapter exactly once, after Redis is ready.
 * @returns {Promise<boolean>}
 */
export async function enableSocketRedisAdapter() {
  if (!io) return false
  if (socketRedisClients.length > 0) {
    logRedis.info("Socket.IO Redis adapter ready")
    return true
  }
  if (adapterPromise) return adapterPromise

  adapterPromise = (async () => {
    if (!isRedisConfigured()) {
      logSocket.info("Socket.IO: single-node mode (Redis adapter skipped)")
      return false
    }

    const readyClient = await waitForRedisReady({ timeoutMs: 15_000 })
    if (!readyClient) {
      logSocket.warn("Socket.IO Redis adapter skipped — Redis not ready")
      return false
    }

    try {
      const { createAdapter } = await import("@socket.io/redis-adapter")
      const Redis = (await import("ioredis")).default
      const { buildRedisOptions, resolveRedisUrl: resolveUrl } = await import("../config/redis.js")
      const url = resolveUrl()
      if (!url) return false

      const opts = buildRedisOptions(url, { lazyConnect: true })
      const pubClient = new Redis(url, opts)
      const subClient = pubClient.duplicate()
      pubClient.on("error", (err) =>
        logRedis.error("Socket Redis pub error", { message: err?.message }),
      )
      subClient.on("error", (err) =>
        logRedis.error("Socket Redis sub error", { message: err?.message }),
      )
      await Promise.all([pubClient.connect(), subClient.connect()])
      io.adapter(createAdapter(pubClient, subClient))
      socketRedisClients = [pubClient, subClient]
      logRedis.info("Socket.IO Redis adapter ready")
      return true
    } catch (err) {
      logSocket.warn("Socket.IO Redis adapter failed — single-node fallback", {
        message: err?.message,
      })
      return false
    }
  })()

  try {
    return await adapterPromise
  } finally {
    if (socketRedisClients.length === 0) adapterPromise = null
  }
}

/** Close Socket.IO Redis pub/sub clients on shutdown. */
export async function closeSocketRedisAdapter() {
  const closing = socketRedisClients.map((c) =>
    c.quit().catch(() => {
      try {
        c.disconnect()
      } catch {
        /* ignore */
      }
    }),
  )
  socketRedisClients = []
  adapterPromise = null
  await Promise.allSettled(closing)
}

/**
 * Attach Socket.IO to the HTTP server. Call once from server.js.
 * Redis adapter is attached later via enableSocketRedisAdapter() after Redis is ready.
 * JWT auth on handshake; each connection joins a private user room.
 */
export function initSocket(httpServer) {
  if (io) return io

  const origin = getAllowedOrigins()

  io = new Server(httpServer, {
    cors: {
      origin,
      credentials: true,
      methods: ["GET", "POST"],
    },
    path: "/socket.io",
    pingInterval: 25000,
    pingTimeout: 20000,
  })

  io.use(async (socket, next) => {
    try {
      const token = extractToken(socket)
      if (!token) return next(new Error("Authentication required"))

      const decoded = jwt.verify(token, getJwtSecret())
      const userId = decoded.id ?? decoded.userId
      if (!userId) return next(new Error("Invalid token payload"))

      const user = await User.findById(userId).select("_id name email")
      if (!user) return next(new Error("User not found"))

      socket.userId = String(user._id)
      socket.user = user
      next()
    } catch (err) {
      next(new Error(err.message === "jwt expired" ? "Token expired" : "Invalid token"))
    }
  })

  io.on("connection", (socket) => {
    const room = userRoom(socket.userId)
    socket.join(room)
    recordSocketConnect()
    logSocket.info("Socket connected", { userId: socket.userId, socketId: socket.id })

    socket.on("trip:subscribe", async (payload, ack) => {
      const result = await handleTripSubscribe(socket, payload?.tripId)
      if (typeof ack === "function") ack(result)
    })

    socket.on("trip:unsubscribe", async (payload, ack) => {
      const id = String(payload?.tripId || "")
      if (OBJECT_ID.test(id)) await socket.leave(tripRoom(id))
      if (typeof ack === "function") ack({ ok: true })
    })

    socket.on("disconnect", (reason) => {
      recordSocketDisconnect()
      logSocket.info("Socket disconnected", { userId: socket.userId, reason })
    })
  })

  logSocket.info("Socket.IO: real-time notifications enabled")
  return io
}

export function getIO() {
  return io
}

/** Emit an event only to sockets in the given user's private room. */
export function emitToUser(userId, event, payload) {
  if (!io || !userId) return false
  io.to(userRoom(userId)).emit(event, payload)
  return true
}

/** Emit to authorized members of a trip room, optionally skipping the acting user's own sockets. */
export function emitToTrip(tripId, event, payload, { exceptUserId = null } = {}) {
  if (!io || !tripId) return false
  const target = exceptUserId ? io.to(tripRoom(tripId)).except(userRoom(exceptUserId)) : io.to(tripRoom(tripId))
  target.emit(event, payload)
  return true
}

export function emitNotificationNew(userId, notification, unreadCount) {
  return emitToUser(userId, "notification:new", {
    notification,
    unreadCount,
    at: new Date().toISOString(),
  })
}

export function emitNotificationUpdate(userId, notification, unreadCount) {
  return emitToUser(userId, "notification:update", {
    notification,
    unreadCount,
    at: new Date().toISOString(),
  })
}

export function emitNotificationRead(userId, payload) {
  return emitToUser(userId, "notification:read", {
    ...payload,
    at: new Date().toISOString(),
  })
}

export function emitNotificationDelete(userId, notificationId, unreadCount) {
  return emitToUser(userId, "notification:delete", {
    id: String(notificationId),
    unreadCount,
    at: new Date().toISOString(),
  })
}
