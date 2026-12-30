/**
 * Aggregated API router — shared by /api and /api/v1 (backward compatible).
 * Does not alter route handlers; only centralizes mounts.
 */
import { Router } from "express"
import itineraryRoutes from "./itineraryRoutes.js"
import recommendationRoutes from "./recommendationRoutes.js"
import authRoutes from "./authRoutes.js"
import aiRoutes from "./aiRoutes.js"
import weatherRoutes from "./weatherRoutes.js"
import availabilityRoutes from "./availabilityRoutes.js"
import discoveryRoutes from "./discoveryRoutes.js"
import savedDiscoveryRoutes from "./savedDiscoveryRoutes.js"
import analyticsRoutes from "./analyticsRoutes.js"
import chatRoutes from "./chatRoutes.js"
import blogRoutes from "./blogRoutes.js"
import notificationRoutes from "./notifications.js"
import bookingRoutes from "./bookings.js"
import tripRoutes from "./tripRoutes.js"
import calendarRoutes from "./calendar.js"
import documentRoutes from "./documents.js"
import packingRoutes from "./packing.js"
import riskRoutes from "./risk.js"
import flightTrackingRoutes from "./flightTracking.js"
import budgetOptimizerRoutes from "./budgetOptimizer.js"
import paymentRoutes from "./payments.js"
import premiumRoutes from "./premium.js"
import subscriptionRoutes from "./subscriptions.js"
import monitoringRoutes from "./monitoring.js"
import adminRoutes from "./adminRoutes.js"
import fxRoutes from "./fx.js"
import {
  getPublicHealth,
  getLiveness,
} from "../controllers/monitoringController.js"
import { getPreferences, updatePreferences } from "../controllers/authController.js"
import { protect } from "../middlewares/authMiddleware.js"
import { publicApiRateLimiter } from "../middlewares/rateLimiter.js"
import { renderPreview } from "../services/email/emailTemplates.js"

const apiRouter = Router()

/** Stamp every response with API version for clients/proxy observability */
apiRouter.use((_req, res, next) => {
  res.setHeader("X-API-Version", "1")
  next()
})

apiRouter.get("/dev/email-preview/:template", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(404).json({ success: false, message: "Not found" })
  }
  const rendered = renderPreview(req.params.template)
  if (!rendered) return res.status(404).json({ success: false, message: "Unknown email preview" })
  res.type("html").send(rendered.html)
})

apiRouter.get("/health", getPublicHealth)
apiRouter.get("/health/live", getLiveness)

apiRouter.use("/auth", authRoutes)
apiRouter.use("/admin", adminRoutes)
apiRouter.use("/itineraries", itineraryRoutes)
apiRouter.use("/recommendations", recommendationRoutes)
apiRouter.use("/ai", aiRoutes)
apiRouter.use("/chat", chatRoutes)
apiRouter.use("/blogs", blogRoutes)
apiRouter.use("/notifications", notificationRoutes)
apiRouter.use("/bookings", bookingRoutes)
apiRouter.use("/trips", tripRoutes)
apiRouter.use("/calendar", calendarRoutes)
apiRouter.use("/documents", documentRoutes)
apiRouter.use("/packing", packingRoutes)
apiRouter.use("/risk", riskRoutes)
// Tracking routes are specific (/status, /track, /history, /trip). GET /flights
// does not match them and falls through to public availability search below.
apiRouter.use("/flights", flightTrackingRoutes)
apiRouter.use("/budget", budgetOptimizerRoutes)
apiRouter.use("/payments", paymentRoutes)
apiRouter.use("/premium", premiumRoutes)
apiRouter.use("/subscriptions", subscriptionRoutes)
apiRouter.use("/weather", weatherRoutes)
apiRouter.use("/analytics", analyticsRoutes)
apiRouter.use("/monitoring", monitoringRoutes)
apiRouter.use("/fx", fxRoutes)
apiRouter.get("/users/me/preferences", protect, getPreferences)
apiRouter.patch("/users/me/preferences", publicApiRateLimiter, protect, updatePreferences)
apiRouter.use("/discover", discoveryRoutes)
apiRouter.use("/saved", savedDiscoveryRoutes)
apiRouter.use("/", availabilityRoutes)

export default apiRouter
