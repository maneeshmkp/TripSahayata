import mongoose from "mongoose"

const SAVED_TYPES = ["hotel", "restaurant", "activity", "attraction", "destination", "flight"]

const savedDiscoverySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: SAVED_TYPES, required: true },
    source: { type: String, required: true, trim: true, maxlength: 40 },
    sourceId: { type: String, required: true, trim: true, maxlength: 120 },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    image: { type: String, trim: true, maxlength: 500, default: "" },
    locationName: { type: String, trim: true, maxlength: 300, default: "" },
    latitude: { type: Number, min: -90, max: 90 },
    longitude: { type: Number, min: -180, max: 180 },
    rating: { type: Number, min: 0, max: 5 },
    reviewCount: { type: Number, min: 0 },
    price: { type: Number, min: 0 },
    currency: { type: String, trim: true, maxlength: 8 },
    priceLevel: { type: String, trim: true, maxlength: 12 },
    url: { type: String, trim: true, maxlength: 500 },
    provider: { type: String, trim: true, maxlength: 40 },
  },
  { timestamps: true },
)

savedDiscoverySchema.index({ userId: 1, type: 1, createdAt: -1 })
savedDiscoverySchema.index({ userId: 1, source: 1, sourceId: 1 }, { unique: true })

export { SAVED_TYPES }
export default mongoose.model("SavedDiscovery", savedDiscoverySchema)
