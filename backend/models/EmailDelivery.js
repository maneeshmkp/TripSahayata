import mongoose from "mongoose"

const emailDeliverySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    template: { type: String, default: "" },
    eventType: { type: String, default: "" },
    resourceId: { type: String, default: "" },
    idempotencyKey: { type: String, required: true },
    status: { type: String, enum: ["queued", "sending", "sent", "failed", "retrying"], default: "queued" },
    provider: { type: String, default: "gmail" },
    providerMessageId: { type: String, default: "" },
    attempts: { type: Number, default: 0 },
    lastErrorCode: { type: String, default: "" },
    recipientHash: { type: String, default: "" },
  },
  { timestamps: true },
)

emailDeliverySchema.index({ idempotencyKey: 1 }, { unique: true })
emailDeliverySchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 })

export default mongoose.model("EmailDelivery", emailDeliverySchema)
