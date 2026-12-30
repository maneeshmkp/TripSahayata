import mongoose from "mongoose"
import "./loadEnv.js"
import { logDb } from "../logger/index.js"
import { recordMongoMs } from "../services/monitoring/metricsStore.js"

const SLOW_QUERY_MS = Number(process.env.MONGO_SLOW_MS || 2000)
let instrumentationInstalled = false
const slowLogAt = new Map()

/**
 * Instrument all Query / Aggregate executions for monitoring.
 * Safe regardless of model load order — wraps prototypes once.
 */
function installMongoQueryInstrumentation() {
  if (instrumentationInstalled) return
  instrumentationInstalled = true

  const originalExec = mongoose.Query.prototype.exec
  mongoose.Query.prototype.exec = async function timedExec(...args) {
    const started = Date.now()
    let failed = null
    try {
      return await originalExec.apply(this, args)
    } catch (err) {
      failed = err
      throw err
    } finally {
      noteMongoTiming({
        failed,
        ms: Date.now() - started,
        collection: this.model?.collection?.collectionName || "unknown",
        op: this.op || "find",
      })
    }
  }

  const originalAggregateExec = mongoose.Aggregate.prototype.exec
  mongoose.Aggregate.prototype.exec = async function timedAggregateExec(...args) {
    const started = Date.now()
    let failed = null
    try {
      return await originalAggregateExec.apply(this, args)
    } catch (err) {
      failed = err
      throw err
    } finally {
      noteMongoTiming({
        failed,
        ms: Date.now() - started,
        collection: this._model?.collection?.collectionName || "unknown",
        op: "aggregate",
      })
    }
  }
}

function noteMongoTiming({ failed, ms, collection, op }) {
  const buffering = /buffering timed out/i.test(failed?.message || "")
  if (buffering || mongoose.connection.readyState !== 1) return
  recordMongoMs({ op, collection, ms })
  if (ms < SLOW_QUERY_MS) return
  const key = `${collection}:${op}`
  const now = Date.now()
  if (now - (slowLogAt.get(key) || 0) < 20_000) return
  slowLogAt.set(key, now)
  logDb.warn(op === "aggregate" ? "Slow Mongo aggregate" : "Slow Mongo query", {
    collection,
    op,
    ms,
  })
}

installMongoQueryInstrumentation()

mongoose.set("bufferTimeoutMS", 2000)

function mongoUri() {
  return process.env.MONGO_URI || process.env.MONGODB_URI
}

async function connectOnce() {
  const uri = mongoUri()
  if (!uri) {
    throw new Error("MONGO_URI is not configured")
  }
  return mongoose.connect(uri, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
    family: 4,
  })
}

const connectDB = async () => {
  let lastError = null
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const conn = await connectOnce()
      logDb.info("MongoDB connected", { host: conn.connection.host, attempt })
      return
    } catch (error) {
      lastError = error
      logDb.warn("MongoDB connect attempt failed", { attempt, message: error.message })
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
      }
    }
  }

  logDb.error("Database connection failed", { message: lastError?.message })
  const timer = setInterval(async () => {
    if (mongoose.connection.readyState === 1) {
      clearInterval(timer)
      return
    }
    try {
      const conn = await connectOnce()
      logDb.info("MongoDB connected", { host: conn.connection.host })
      clearInterval(timer)
    } catch (error) {
      logDb.warn("MongoDB still unavailable", { message: error.message })
    }
  }, 20000)
  if (typeof timer.unref === "function") timer.unref()
}

export default connectDB
