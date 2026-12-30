import { io } from "socket.io-client"
import { resolveSocketOrigin } from "../apiBaseUrl.helper.js"

/**
 * Resolve Socket.IO HTTP origin (no /api path).
 * Dev: talk to backend directly so WS upgrades aren't lost on the Vite proxy.
 * Prod: Render backend (never Vercel origin / never localhost).
 */
export function resolveSocketUrl() {
  return resolveSocketOrigin({
    socketUrl: import.meta.env.VITE_SOCKET_URL,
    apiUrl: import.meta.env.VITE_API_URL,
    isDev: import.meta.env.DEV,
  })
}

let socketSingleton = null
const domainSubscribers = new Set()
/** tripId -> number of mounted subscribers. The server re-checks access on every join. */
const tripRoomRefs = new Map()

function joinTripRoom(socket, tripId) {
  if (socket?.connected) socket.emit("trip:subscribe", { tripId }, () => {})
}

function bindDomainEvents(socket) {
  if (!socket || socket.__domainEventsBound) return
  socket.__domainEventsBound = true
  socket.on("domain:event", (message) => {
    for (const handler of domainSubscribers) handler(message)
  })
  socket.on("connect", () => {
    for (const tripId of tripRoomRefs.keys()) joinTripRoom(socket, tripId)
  })
}

/** Receive collaborators' itinerary updates for one trip. Rejoined automatically after reconnects. */
export function subscribeTripRoom(tripId) {
  const id = String(tripId || "")
  if (!id) return () => {}
  const count = tripRoomRefs.get(id) || 0
  tripRoomRefs.set(id, count + 1)
  if (count === 0) joinTripRoom(socketSingleton, id)
  return () => {
    const left = (tripRoomRefs.get(id) || 1) - 1
    if (left > 0) {
      tripRoomRefs.set(id, left)
      return
    }
    tripRoomRefs.delete(id)
    if (socketSingleton?.connected) socketSingleton.emit("trip:unsubscribe", { tripId: id })
  }
}

export function getNotificationSocket() {
  return socketSingleton
}

/** Listen for existing domain:event messages on the shared notification socket. */
export function subscribeDomainEvents(handler) {
  domainSubscribers.add(handler)
  if (socketSingleton) bindDomainEvents(socketSingleton)
  return () => domainSubscribers.delete(handler)
}

/**
 * Connect with JWT. Reuses a single socket; reconnects with the latest token.
 */
export function connectNotificationSocket(token) {
  if (!token) {
    disconnectNotificationSocket()
    return null
  }

  if (socketSingleton?.connected && socketSingleton.auth?.token === token) {
    return socketSingleton
  }

  if (socketSingleton) {
    socketSingleton.auth = { token }
    bindDomainEvents(socketSingleton)
    if (!socketSingleton.connected) socketSingleton.connect()
    return socketSingleton
  }

  socketSingleton = io(resolveSocketUrl(), {
    path: "/socket.io",
    transports: ["websocket", "polling"],
    auth: { token },
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 20000,
  })

  bindDomainEvents(socketSingleton)
  return socketSingleton
}

export function disconnectNotificationSocket() {
  if (!socketSingleton) return
  socketSingleton.removeAllListeners()
  socketSingleton.disconnect()
  socketSingleton = null
}
