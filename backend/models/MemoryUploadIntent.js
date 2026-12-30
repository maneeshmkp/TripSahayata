import mongoose from "mongoose"
import { MAX_MEMORY_CAPTION } from "../constants/memories.js"

const memoryUploadIntentSchema = new mongoose.Schema(
  {
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Itinerary", required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    memoryId: { type: mongoose.Schema.Types.ObjectId, required: true },
    clientToken: { type: String, required: true },
    storageKey: { type: String, required: true },
    contentType: { type: String, required: true },
    byteSize: { type: Number, required: true },
    caption: { type: String, trim: true, maxlength: MAX_MEMORY_CAPTION, default: "" },
    dayId: { type: mongoose.Schema.Types.ObjectId, ref: "Day", default: null },
    activityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    takenAt: { type: Date, default: null },
    status: { type: String, enum: ["pending", "completed", "rejected", "expired"], default: "pending" },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
)

memoryUploadIntentSchema.index({ status: 1, expiresAt: 1 })
memoryUploadIntentSchema.index(
  { tripId: 1, ownerId: 1, clientToken: 1 },
  { unique: true },
)

export default mongoose.model("MemoryUploadIntent", memoryUploadIntentSchema)
