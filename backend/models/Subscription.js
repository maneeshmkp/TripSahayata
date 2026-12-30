import mongoose from "mongoose"
import { CURRENCY_CODES } from "../constants/currencies.js"
import {
  SUBSCRIPTION_STATUS_IDS,
  SUBSCRIPTION_STATUSES,
} from "../constants/subscriptions.js"
import { PAYMENT_PROVIDER_IDS, PAYMENT_PROVIDERS } from "../constants/payments.js"
import { tenantScopePlugin } from "../utils/tenantScope.js"

const subscriptionSchema = new mongoose.Schema(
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
      default: null,
      index: true,
    },
    provider: {
      type: String,
      enum: PAYMENT_PROVIDER_IDS,
      default: PAYMENT_PROVIDERS.RAZORPAY,
      index: true,
    },
    providerSubscriptionId: { type: String, trim: true, default: null, index: true },
    providerPlanId: { type: String, trim: true, default: null, index: true },
    localPlanCode: { type: String, required: true, trim: true, index: true },
    amount: { type: Number, required: true, min: 1 },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      enum: CURRENCY_CODES,
      default: "INR",
    },
    billingInterval: { type: String, required: true, trim: true },
    billingIntervalCount: { type: Number, required: true, min: 1 },
    trialStartAt: { type: Date, default: null },
    trialEndAt: { type: Date, default: null },
    currentPeriodStart: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    nextBillingAt: { type: Date, default: null },
    status: {
      type: String,
      enum: SUBSCRIPTION_STATUS_IDS,
      default: SUBSCRIPTION_STATUSES.CREATED,
      index: true,
    },
    cancelledAt: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    idempotencyKey: { type: String, trim: true, maxlength: 128 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    failureReason: { type: String, trim: true, maxlength: 500, default: null },
  },
  { timestamps: true },
)

subscriptionSchema.index({ userId: 1, createdAt: -1 })
subscriptionSchema.index({ userId: 1, status: 1 })
subscriptionSchema.index({ provider: 1, providerSubscriptionId: 1 })
subscriptionSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  },
)

subscriptionSchema.plugin(tenantScopePlugin)

export default mongoose.model("Subscription", subscriptionSchema)
