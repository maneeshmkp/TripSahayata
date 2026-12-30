import express from "express"
import { handleProviderWebhook } from "../services/bookings/bookingIngestion.js"
import { mongoBookingStore, queueBookingEffects } from "../services/bookings/bookingIngestionStore.js"

const router = express.Router()

router.post("/:provider", async (req, res) => {
  const signature = req.get("x-booking-signature") || ""
  const result = await handleProviderWebhook({
    providerKey: req.params.provider,
    rawBody: req.rawBody || Buffer.from(JSON.stringify(req.body || {})),
    signature,
    body: req.body,
    store: mongoBookingStore(),
    effects: queueBookingEffects,
  })
  res.status(result.httpStatus).json(result.body)
})

export default router
