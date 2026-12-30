import mongoose from "mongoose"

const storyDaySchema = new mongoose.Schema(
  {
    dayNumber: { type: Number, required: true },
    title: { type: String, default: "" },
    summary: { type: String, default: "" },
    memoryIds: [{ type: mongoose.Schema.Types.ObjectId }],
    activityIds: [{ type: mongoose.Schema.Types.ObjectId }],
  },
  { _id: false },
)

const tripStorySchema = new mongoose.Schema(
  {
    tripId: { type: mongoose.Schema.Types.ObjectId, ref: "Itinerary", required: true, unique: true },
    sourceVersion: { type: String, required: true },
    kind: { type: String, enum: ["ai", "recap"], default: "recap" },
    title: { type: String, default: "" },
    subtitle: { type: String, default: "" },
    closing: { type: String, default: "" },
    heroMemoryId: { type: mongoose.Schema.Types.ObjectId, default: null },
    days: { type: [storyDaySchema], default: [] },
    userTitle: { type: String, default: "" },
    userSubtitle: { type: String, default: "" },
    omittedDayNumbers: { type: [Number], default: [] },
    provider: { type: String, default: "" },
    generationCount: { type: Number, default: 0 },
  },
  { timestamps: true },
)

export default mongoose.model("TripStory", tripStorySchema)
