import { getTripJourney } from "../../services/trips/journeyService.js"

export async function getTripJourneyHandler(req, res, next) {
  try {
    const data = await getTripJourney(req.user._id || req.user.id, req.params.id)
    res.status(200).json({ success: true, data })
  } catch (err) {
    const status = err.statusCode || err.status
    if (status) {
      return res.status(status).json({ success: false, message: err.message })
    }
    next(err)
  }
}
