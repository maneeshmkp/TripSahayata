import express from "express"
import { discoveryRateLimiter } from "../middlewares/rateLimiter.js"
import {
  getActivities,
  getDestinations,
  getFlights,
  getHotels,
  getPlaces,
  getProviders,
  getSummary,
} from "../controllers/discoveryController.js"
import { getAttraction, getAttractionSummary } from "../controllers/places/placeController.js"

const router = express.Router()

router.use(discoveryRateLimiter)
router.get("/providers", getProviders)
router.get("/destinations", getDestinations)
router.get("/destinations/:name/summary", getSummary)
router.get("/destinations/:name/hotels", getHotels)
router.get("/destinations/:name/activities", getActivities)
router.get("/destinations/:name/flights", getFlights)
router.get("/attractions/:slug/summary", getAttractionSummary)
router.get("/attractions/:slug", getAttraction)
router.get("/destinations/:name/places/:kind", (req, res, next) => {
  if (req.params.kind !== "restaurants" && req.params.kind !== "attractions") {
    return res.status(400).json({ success: false, message: "kind must be restaurants or attractions" })
  }
  return getPlaces(req, res, next)
})

export default router
