import mongoose from "mongoose"

/**
 * Durable webhook event ledger for multi-replica idempotency.
 * Same provider + eventId can only be recorded once.
 */
const paymentWebhookEventSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true, trim: true, index: true },
    eventId: { type: String, required: true, trim: true },
    eventType: { type: String, trim: true, default: "" },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
      index: true,
    },
    signatureValid: { type: Boolean, default: null },
    processed: { type: Boolean, default: false },
    result: { type: String, trim: true, default: "" },
    /** Non-sensitive summary only — never store secrets or full payloads with keys */
    summary: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
)

paymentWebhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true })

export default mongoose.model("PaymentWebhookEvent", paymentWebhookEventSchema)
