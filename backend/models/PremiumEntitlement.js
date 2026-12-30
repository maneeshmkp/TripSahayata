import mongoose from "mongoose"
import {
  ENTITLEMENT_CAPABILITIES,
  ENTITLEMENT_STATUSES,
} from "../constants/payments.js"
import { tenantScopePlugin } from "../utils/tenantScope.js"

const premiumEntitlementSchema = new mongoose.Schema(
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
    /** Capability code, e.g. premium */
    capability: {
      type: String,
      required: true,
      default: ENTITLEMENT_CAPABILITIES.PREMIUM,
      index: true,
    },
    /** Display / catalog plan label (premium). Distinct from Tenant.plan (free|pro|enterprise). */
    plan: {
      type: String,
      required: true,
      default: "premium",
      trim: true,
    },
    status: {
      type: String,
      enum: Object.values(ENTITLEMENT_STATUSES),
      default: ENTITLEMENT_STATUSES.ACTIVE,
      index: true,
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
      index: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subscription",
      default: null,
      index: true,
    },
    /** How access was granted: trial | payment | subscription | legacy */
    source: {
      type: String,
      enum: ["trial", "payment", "subscription", "legacy"],
      default: "legacy",
      index: true,
    },
    trialStartAt: { type: Date, default: null },
    trialEndAt: { type: Date, default: null, index: true },
    activatedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },
    cancelledAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
)

// One active entitlement row per user+capability (status filtered)
premiumEntitlementSchema.index(
  { userId: 1, capability: 1 },
  {
    unique: true,
    partialFilterExpression: { status: ENTITLEMENT_STATUSES.ACTIVE },
  },
)
premiumEntitlementSchema.index({ userId: 1, status: 1 })

premiumEntitlementSchema.plugin(tenantScopePlugin)

export default mongoose.model("PremiumEntitlement", premiumEntitlementSchema)
