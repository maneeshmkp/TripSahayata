import { updateItinerarySchedule } from "../../services/trips/scheduleService.js"
import { presentItinerary } from "../itineraryController.js"
import { buildItineraryPlaceImages } from "../../services/placeImageService.js"
import { buildCollaborationMeta } from "../../utils/itineraryAccess.js"
import { notifyTripUpdated } from "../../services/notifications/notificationTriggers.js"
import { publishAsync, DOMAIN_EVENTS } from "../../events/index.js"

export async function updateSchedule(req, res, next) {
  try {
    const result = await updateItinerarySchedule({
      itineraryId: req.params.id,
      user: req.user,
      body: req.body,
    })
    if (result.status !== 200) {
      return res.status(result.status).json(result.body)
    }

    const data = presentItinerary(result.itinerary)
    if (!data) {
      return res.status(404).json({ success: false, error: "Itinerary not found" })
    }
    data.placeImages = buildItineraryPlaceImages(result.itinerary)
    const frontendBase = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, "")
    data.collaboration = buildCollaborationMeta(result.itinerary, req.user, frontendBase)
    res.status(200).json({ success: true, data })

    const userId = req.user?._id || req.user?.id
    if (userId) {
      notifyTripUpdated(userId, result.itinerary).catch(() => {})
      publishAsync(
        DOMAIN_EVENTS.TRIP_UPDATED,
        {
          userId: String(userId),
          tripId: String(result.itinerary._id),
          id: String(result.itinerary._id),
          title: result.itinerary.title,
          skipEventNotification: true,
        },
        { source: "scheduleController.update", userId: String(userId) },
      )
    }
  } catch (error) {
    next(error)
  }
}
