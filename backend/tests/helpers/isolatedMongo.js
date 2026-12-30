/**
 * Guards for disposable local MongoDB used by document integration tests.
 * Never connects to Atlas / shared cloud URIs. Destructive cleanup is limited
 * to database names matching `tripsahayata_docs_it_*`.
 */
import net from "node:net"
import mongoose from "mongoose"
import { randomUUID } from "node:crypto"

const DB_PREFIX = "tripsahayata_docs_it_"

export function buildIsolatedDocsMongoUri(suffix = randomUUID().replace(/-/g, "").slice(0, 12)) {
  const dbName = `${DB_PREFIX}${suffix}`
  return {
    dbName,
    uri: `mongodb://127.0.0.1:27017/${dbName}`,
  }
}

export function assertSafeTestMongoUri(uri) {
  const value = String(uri || "")
  if (!value) throw new Error("Isolated Mongo URI is required")
  if (/mongodb\.net|atlas|amazonaws|documentdb|cosmos\.azure|mongo\.api/i.test(value)) {
    throw new Error("Refusing document integration tests against cloud MongoDB")
  }
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(value)) {
    throw new Error("Document integration tests require mongodb://127.0.0.1/... or localhost")
  }
  const dbName = value.split("/").pop().split("?")[0]
  if (!dbName.startsWith(DB_PREFIX)) {
    throw new Error(`Refusing non-isolated database name: ${dbName}`)
  }
  return dbName
}

export function probeLocalMongo({ host = "127.0.0.1", port = 27017, timeoutMs = 2000 } = {}) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port })
    const finish = (ok) => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(timeoutMs)
    socket.once("connect", () => finish(true))
    socket.once("timeout", () => finish(false))
    socket.once("error", () => finish(false))
  })
}

export async function connectIsolatedMongo(uri) {
  const expectedName = assertSafeTestMongoUri(uri)
  if (mongoose.connection.readyState === 1) {
    await mongoose.disconnect()
  }
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    family: 4,
  })
  const name = mongoose.connection.name
  if (name !== expectedName || !name.startsWith(DB_PREFIX)) {
    await mongoose.disconnect().catch(() => {})
    throw new Error(`Connected to unexpected database "${name}" (expected "${expectedName}")`)
  }
  return name
}

/**
 * Drop only the isolated test database, then disconnect.
 * Aborts if the active connection is not a tripsahayata_docs_it_* DB.
 */
export async function dropIsolatedDatabaseAndDisconnect() {
  const name = mongoose.connection?.name
  if (!name || !name.startsWith(DB_PREFIX)) {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {})
    }
    throw new Error(`Refusing dropDatabase on non-isolated database: ${name || "(none)"}`)
  }
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase()
  }
  await mongoose.disconnect()
}
