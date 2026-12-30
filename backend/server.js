import http from "http"
import app from "./app.js"
import { initSocket, enableSocketRedisAdapter, closeSocketRedisAdapter } from "./socket/index.js"
import { startNotificationScheduler, stopNotificationScheduler } from "./utils/notificationScheduler.js"
import {
  startDocumentTrashPurgeScheduler,
  stopDocumentTrashPurgeScheduler,
} from "./utils/documentTrashPurgeScheduler.js"
import {
  startDocumentImportPurgeScheduler,
  stopDocumentImportPurgeScheduler,
} from "./utils/documentImportPurgeScheduler.js"
import {
  startFlightTrackingPoller,
  stopFlightTrackingPoller,
} from "./services/flightTracking/flightPollingService.js"
import { isGoogleGeocodingConfigured } from "./services/geocodingService.js"
import { isAmadeusConfigured } from "./services/amadeusClient.js"
import { isSerpApiConfigured } from "./services/serpApiClient.js"
import { getAvailabilityProviders } from "./services/availabilityService.js"
import { getStorageProvider } from "./services/storage/index.js"
import { isS3Configured } from "./services/storage/s3StorageProvider.js"
import {
  waitForRedisReady,
  closeRedis,
  isRedisConfigured,
} from "./config/redis.js"
import { startQueueWorkers, closeQueues, startScheduler } from "./queues/index.js"
import { bootstrapDomainEvents } from "./events/index.js"
import {
  resolveAppRole,
  shouldRunApiSurface,
  shouldRunBackgroundJobs,
} from "./config/appRole.js"
import mongoose from "mongoose"
import FlightStatus from "./models/FlightStatus.js"
import logger from "./logger/index.js"
import { logStartup } from "./middlewares/requestMetrics.js"

const PORT = process.env.PORT || 5000
const appRole = resolveAppRole()
const runApi = shouldRunApiSurface(appRole)
const runJobs = shouldRunBackgroundJobs(appRole)

bootstrapDomainEvents()

const httpServer = http.createServer(app)
if (runApi) {
  initSocket(httpServer)
}

const server = httpServer.listen(PORT, () => {
  logStartup("Server listening", {
    port: PORT,
    env: process.env.NODE_ENV || "development",
    node: process.version,
    appRole,
  })
  if (runApi) {
    logger.info(`Backend API available at http://localhost:${PORT}/api`, { appRole })
  } else {
    logger.info(`Worker process listening for health on port ${PORT}`, { appRole })
  }

  startInfrastructure()
    .then(() => {
      logOptionalIntegrations()
      logger.info("Application ready", { appRole })
    })
    .catch((err) => {
      logger.warn("Infrastructure startup error", { message: err?.message, appRole })
      logOptionalIntegrations()
    })
})

/**
 * Ordered startup: Redis → (optional) BullMQ/schedulers → (optional) Socket adapter.
 * APP_ROLE=api skips workers/schedulers; APP_ROLE=worker skips Socket.IO adapter.
 * Unset APP_ROLE keeps legacy combined behavior.
 */
async function startInfrastructure() {
  if (!isRedisConfigured()) {
    logger.warn("Redis: not configured — set REDIS_URL for caching / BullMQ / Socket scale-out")
    if (runJobs) {
      startNotificationScheduler()
      startFlightTrackingPoller()
    }
    await verifyFlightStatusIndexes()
    return
  }

  const redis = await waitForRedisReady({ timeoutMs: 20_000 })
  if (!redis) {
    logger.warn("BullMQ unavailable — using in-process notification/flight pollers", {
      reason: "unreachable",
      appRole,
    })
    if (runJobs) {
      startNotificationScheduler()
      startDocumentTrashPurgeScheduler()
      startDocumentImportPurgeScheduler()
      startFlightTrackingPoller()
    }
    await verifyFlightStatusIndexes()
    return
  }

  if (runJobs) {
    const result = await startQueueWorkers()
    if (result?.started) {
      try {
        const sched = await startScheduler()
        logger.info("Background job scheduler ready", { ...sched, appRole })
      } catch (err) {
        logger.warn("Scheduler start failed", { message: err.message, appRole })
        startDocumentTrashPurgeScheduler()
        startDocumentImportPurgeScheduler()
      }
    } else {
      logger.warn("BullMQ unavailable — using in-process notification/flight pollers", {
        reason: result?.reason,
        appRole,
      })
      startNotificationScheduler()
      startDocumentTrashPurgeScheduler()
      startDocumentImportPurgeScheduler()
      startFlightTrackingPoller()
    }

    if (process.env.LEGACY_POLLERS === "true") {
      startNotificationScheduler()
      startFlightTrackingPoller()
      logger.warn("Legacy pollers enabled (LEGACY_POLLERS=true) — may duplicate BullMQ schedules")
    }
  } else {
    logger.info("APP_ROLE=api — BullMQ workers and schedulers not started on this process")
  }

  if (runApi) {
    await enableSocketRedisAdapter()
  }

  await verifyFlightStatusIndexes()
}

async function verifyFlightStatusIndexes() {
  if (mongoose.connection.readyState !== 1) {
    mongoose.connection.once("connected", () => {
      verifyFlightStatusIndexes().catch((err) => {
        logger.warn("Mongo index sync skipped", { message: err?.message })
      })
    })
    logger.info("Mongo index sync deferred until the database is connected")
    return
  }
  try {
    await FlightStatus.syncIndexes()
    logger.info("Mongo indexes verified")
  } catch (err) {
    logger.warn("Mongo index sync skipped", { message: err?.message })
  }
}

function logOptionalIntegrations() {
  if (isGoogleGeocodingConfigured()) {
    logger.info("Google Geocoding API: configured")
  } else {
    logger.warn(
      "Google Geocoding API: not configured — set GOOGLE_GEOCODING_API_KEY in backend/.env",
    )
  }
  if (isSerpApiConfigured()) {
    logger.info("SerpAPI (Google Flights/Hotels): configured")
  } else {
    logger.warn("SerpAPI: not configured — set SERPAPI_KEY in backend/.env for live prices")
  }
  const providers = getAvailabilityProviders()
  if (providers.length > 0) {
    logger.info(`Live availability providers: ${providers.join(", ")}`)
  } else if (!isAmadeusConfigured()) {
    logger.warn("No live availability provider — use SERPAPI_KEY for live rates.")
  }
  if (isAmadeusConfigured()) {
    logger.info("Amadeus availability API: configured (legacy fallback)")
  }
  const storage = getStorageProvider()
  if (storage === "s3") {
    if (isS3Configured()) {
      logger.info("Document storage: AWS S3 (bucket configured)")
    } else {
      logger.warn("STORAGE_PROVIDER=s3 but AWS credentials/bucket missing")
    }
  } else {
    logger.info(`Document storage: ${storage}`)
  }

  try {
    // Lazy import — avoid coupling server boot to payment SDK when unused
    import("./services/payments/providers/index.js")
      .then(({ describePaymentProviderConfig }) => {
        logger.info("Payment provider config", describePaymentProviderConfig())
      })
      .catch((err) => {
        logger.warn("Payment provider config unavailable", { message: err?.message })
      })
  } catch (err) {
    logger.warn("Payment provider config unavailable", { message: err?.message })
  }
}

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    logger.error(`Port ${PORT} is already in use. Stop the other backend process.`)
    process.exit(1)
  }
  throw err
})

async function gracefulShutdown(signal) {
  logger.info(`${signal} received — shutting down`, { appRole })
  try {
    stopNotificationScheduler()
    stopDocumentTrashPurgeScheduler()
    stopDocumentImportPurgeScheduler()
    stopFlightTrackingPoller()
  } catch {
    /* ignore */
  }
  server.close(async () => {
    try {
      await closeQueues()
      await closeSocketRedisAdapter()
      await closeRedis()
    } catch (err) {
      logger.warn("Shutdown cleanup error", { message: err?.message })
    }
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 10_000).unref()
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"))
process.on("SIGINT", () => gracefulShutdown("SIGINT"))

process.on("unhandledRejection", (err) => {
  logger.error("Unhandled rejection", { message: err.message, stack: err.stack })
  server.close(() => {
    process.exit(1)
  })
})
