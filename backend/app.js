import "./config/loadEnv.js"
import express from "express"
import cors from "cors"
import cookieParser from "cookie-parser"
import mongoose from "mongoose"
import connectDB from "./config/db.js"
import errorHandler from "./middlewares/errorHandler.js"
import { requestLogger, metricsMiddleware, logStartup } from "./middlewares/requestMetrics.js"
import {
  securityHeaders,
  noSqlSanitize,
  hardenParams,
  sanitizeInputs,
  csrfProtection,
} from "./middlewares/security.js"
import { globalApiRateLimiter } from "./middlewares/rateLimiter.js"
import { getPublicHealth, getLiveness } from "./controllers/monitoringController.js"
import apiRouter from "./routes/apiRouter.js"
import paymentWebhookRoutes from "./routes/paymentWebhooks.js"
import bookingWebhookRoutes from "./routes/bookingWebhooks.js"
import { mountSwagger } from "./config/swagger.js"
import { corsOriginDelegate } from "./config/corsOrigins.js"
import { emailLogoFilePath } from "./services/email/emailBrand.js"

function isPaymentWebhookPath(req) {
  const p = req.path || ""
  return (
    p === "/api/v1/payments/webhooks" ||
    p.startsWith("/api/v1/payments/webhooks/") ||
    p === "/api/payments/webhooks" ||
    p.startsWith("/api/payments/webhooks/")
  )
}

function isBookingWebhookPath(req) {
  const p = req.path || ""
  return p === "/api/webhooks/bookings" || p.startsWith("/api/webhooks/bookings/")
}

function isRawWebhookPath(req) {
  return isPaymentWebhookPath(req) || isBookingWebhookPath(req)
}

connectDB()

const app = express()

/** Trust proxy for correct IP / secure cookies behind ALB/nginx */
if (process.env.TRUST_PROXY === "true" || process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1)
}

/** CORS must run early so preflight gets Access-Control-Allow-Origin */
app.use(
  cors({
    origin: corsOriginDelegate,
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "X-CSRF-Token",
      "X-XSRF-Token",
      "X-Device-Id",
      "Idempotency-Key",
      "X-Idempotency-Key",
    ],
    exposedHeaders: ["X-API-Version", "X-Request-Id", "X-RateLimit-Limit", "X-RateLimit-Remaining"],
  }),
)

app.use(securityHeaders())
app.use(cookieParser())

/**
 * Payment webhooks need the raw body for future Razorpay signature verification.
 * Applied only to webhook paths — does not change global JSON parsing.
 */
app.use((req, res, next) => {
  if (!isRawWebhookPath(req)) return next()
  express.raw({ type: "application/json", limit: "1mb" })(req, res, (err) => {
    if (err) return next(err)
    if (Buffer.isBuffer(req.body)) {
      req.rawBody = req.body
      try {
        const text = req.body.toString("utf8")
        req.body = text ? JSON.parse(text) : {}
      } catch {
        req.body = {}
      }
    }
    return next()
  })
})

app.use((req, res, next) => {
  if (isRawWebhookPath(req)) return next()
  return express.json({ limit: "10mb" })(req, res, next)
})
app.use(express.urlencoded({ extended: true }))
app.use(noSqlSanitize())
app.use(hardenParams())
app.use(sanitizeInputs)
app.use((req, res, next) => {
  if (isRawWebhookPath(req)) return next()
  return csrfProtection(req, res, next)
})

/** Webhooks mounted before versioned apiRouter auth surface */
app.use("/api/v1/payments/webhooks", paymentWebhookRoutes)
app.use("/api/payments/webhooks", paymentWebhookRoutes)
app.use("/api/webhooks/bookings", bookingWebhookRoutes)

app.use((req, res, next) => {
  const path = req.path || ""
  if (
    path === "/" ||
    path === "/health" ||
    path.startsWith("/health/") ||
    path.startsWith("/docs") ||
    !path.startsWith("/api")
  ) {
    return next()
  }
  if (mongoose.connection.readyState === 1) return next()
  return res.status(503).json({
    success: false,
    code: "DATABASE_UNAVAILABLE",
    message: "Database is temporarily unavailable. Please try again in a moment.",
  })
})

app.get("/branding/tripsahayata-logo.png", (_req, res) => {
  res.setHeader("Content-Type", "image/png")
  res.setHeader("Cache-Control", "public, max-age=86400")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.sendFile(emailLogoFilePath(), (err) => {
    if (err && !res.headersSent) res.status(404).end()
  })
})

app.use(globalApiRateLimiter)
app.use(metricsMiddleware)
app.use(requestLogger)

app.get("/", (_req, res) => {
  res.json({
    success: true,
    name: "TravelPlan API",
    message: "backend app is running...",
    documentation: "/docs",
    openapi: "/docs/openapi.json",
    versions: {
      current: "/api/v1",
      legacy: "/api",
    },
  })
})

/** Spec + backward compatible comprehensive health */
app.get("/health", getPublicHealth)
app.get("/health/live", getLiveness)

/**
 * API versioning
 * - /api/v1/*  preferred (versioned)
 * - /api/*     legacy alias (identical router; X-API-Version: 1)
 */
app.use("/api/v1", apiRouter)
app.use("/api", apiRouter)

/** OpenAPI 3.1 + Swagger UI */
mountSwagger(app)

app.use((req, res) => {
  res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    error: "Route not found",
    message: "Route not found",
    hint: "See /docs for the public API catalogue. Prefer /api/v1/...",
  })
})

app.use(errorHandler)

logStartup("Express app configured", {
  routes: "api/v1 + legacy /api, swagger /docs",
  security: "helmet+sanitize+rateLimit+sessions",
})

export default app
