import express from "express"
import { protect } from "../middlewares/authMiddleware.js"
import { getSaved, postSaved, removeSaved, getEditableTrips } from "../controllers/discoveryPlanController.js"

const router = express.Router()

router.use(protect)
router.get("/trips", getEditableTrips)
router.post("/", postSaved)
router.get("/", getSaved)
router.delete("/:id", removeSaved)

export default router
