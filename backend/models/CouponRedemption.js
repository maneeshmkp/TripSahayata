import mongoose from "mongoose"

/**
 * Tracks successful Premium coupon redemptions (after payment succeeds).
 * Validation also counts pending/created checkouts with the same coupon to reduce abuse.
 */
const couponRedemptionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    couponCode: { type: String, required: true, uppercase: true, trim: true, index: true },
    productCode: { type: String, required: true, trim: true },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
      index: true,
    },
    discountPaise: { type: Number, required: true, min: 0 },
    finalAmountPaise: { type: Number, required: true, min: 1 },
  },
  { timestamps: true },
)

couponRedemptionSchema.index({ userId: 1, couponCode: 1 })

export default mongoose.model("CouponRedemption", couponRedemptionSchema)
