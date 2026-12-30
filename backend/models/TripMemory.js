import mongoose from "mongoose"
import { MAX_MEMORY_CAPTION } from "../constants/memories.js"

const tripMemorySchema = new mongoose.Schema(
  {
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Itinerary", required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    dayId: { type: mongoose.Schema.Types.ObjectId, ref: "Day", default: null },
    activityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    caption: { type: String, trim: true, maxlength: MAX_MEMORY_CAPTION, default: "" },
    takenAt: { type: Date, default: null },
    storageProvider: { type: String, default: "local" },
    storageKey: { type: String, required: true },
    thumbnailKey: { type: String, default: "" },
    fileUrl: { type: String, default: "" },
    thumbnailUrl: { type: String, default: "" },
    contentType: { type: String, required: true },
    byteSize: { type: Number, required: true },
    processingStatus: { type: String, enum: ["ready", "processing", "thumbnail_failed"], default: "ready" },
    includeInStory: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    clientToken: { type: String, default: "" },
  },
  { timestamps: true },
)

tripMemorySchema.index({ tripId: 1, createdAt: -1 })
tripMemorySchema.index({ tripId: 1, dayId: 1, createdAt: -1 })
tripMemorySchema.index({ tripId: 1, activityId: 1, createdAt: -1 })
tripMemorySchema.index({ ownerId: 1, createdAt: -1 })
tripMemorySchema.index(
  { tripId: 1, ownerId: 1, clientToken: 1 },
  { unique: true, partialFilterExpression: { clientToken: { $type: "string", $gt: "" } } },
)

export default mongoose.model("TripMemory", tripMemorySchema)
