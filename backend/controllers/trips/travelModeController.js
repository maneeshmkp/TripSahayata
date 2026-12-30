import { getTravelMode } from "../../services/trips/travelMode/travelModeService.js"
import { isValidTimeZone } from "../../services/trips/travelMode/travelClock.js"

export async function getTravelModeHandler(req, res, next) {
  try {
    const tz = typeof req.query.tz === "string" && isValidTimeZone(req.query.tz) ? req.query.tz : null
    const data = await getTravelMode(req.user._id || req.user.id, req.params.id, { deviceTimeZone: tz })
    res.set("Cache-Control", "private, no-store")
    res.status(200).json({ success: true, data })
  } catch (err) {
    const status = err.statusCode || err.status
    if (status) {
      return res.status(status).json({ success: false, message: err.message })
    }
    next(err)
  }
}
