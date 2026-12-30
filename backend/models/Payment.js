import mongoose from "mongoose"
import { CURRENCY_CODES } from "../constants/currencies.js"
import {
  PAYMENT_STATUS_IDS,
  PAYMENT_STATUSES,
  PAYMENT_PROVIDER_IDS,
  PAYMENT_PROVIDERS,
} from "../constants/payments.js"
import { tenantScopePlugin } from "../utils/tenantScope.js"

const paymentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tenant",
      index: true,
      default: null,
    },
    /** Product code from PAYMENT_PRODUCTS (e.g. premium) */
    productCode: { type: String, required: true, trim: true, index: true },
    /** Optional future trip-scoped purchase */
    tripId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Itinerary",
      default: null,
      index: true,
    },
    /** Amount in minor units (e.g. paise). Always set server-side from catalog. */
    amount: { type: Number, required: true, min: 1 },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      enum: CURRENCY_CODES,
      default: "INR",
    },
    status: {
      type: String,
      enum: PAYMENT_STATUS_IDS,
      default: PAYMENT_STATUSES.PENDING,
      index: true,
    },
    provider: {
      type: String,
      enum: PAYMENT_PROVIDER_IDS,
      default: PAYMENT_PROVIDERS.STUB,
      index: true,
    },
    providerOrderId: { type: String, trim: true, default: null, index: true },
    providerPaymentId: { type: String, trim: true, default: null, index: true },
    /** Last processed provider webhook event id (audit); uniqueness is on PaymentWebhookEvent */
    providerWebhookEventId: { type: String, trim: true, default: null },
    idempotencyKey: { type: String, trim: true, maxlength: 128 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    failureReason: { type: String, trim: true, maxlength: 500, default: null },
    paidAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true },
)

paymentSchema.index({ userId: 1, createdAt: -1 })
paymentSchema.index({ userId: 1, status: 1 })
paymentSchema.index({ provider: 1, providerOrderId: 1 })
paymentSchema.index({ provider: 1, providerPaymentId: 1 })

// Multi-replica idempotency: same user + key → one logical payment
paymentSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  },
)

paymentSchema.plugin(tenantScopePlugin)

export default mongoose.model("Payment", paymentSchema)
