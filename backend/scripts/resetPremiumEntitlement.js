/**
 * Development helper: revoke active Premium entitlement (+ optional pending payments)
 * for a single user email so Razorpay Checkout can be re-tested.
 *
 * Does NOT delete unrelated data. Does NOT flush Redis.
 *
 * Usage (Docker Mongo):
 *   docker exec -it travelplan-backend-1 node scripts/resetPremiumEntitlement.js you@example.com
 *
 * Or from host with backend/.env pointing at the same DB:
 *   node scripts/resetPremiumEntitlement.js you@example.com
 *
 * Guard: refuses to run when NODE_ENV=production unless ALLOW_PREMIUM_RESET=true.
 */
import dotenv from "dotenv"
import mongoose from "mongoose"
import connectDB from "../config/db.js"
import User from "../models/User.js"
import PremiumEntitlement from "../models/PremiumEntitlement.js"
import Payment from "../models/Payment.js"
import { ENTITLEMENT_STATUSES } from "../constants/payments.js"

dotenv.config()

async function main() {
  const email = String(process.argv[2] || "").trim().toLowerCase()
  if (!email) {
    console.error("Usage: node scripts/resetPremiumEntitlement.js <user-email>")
    process.exit(1)
  }

  if (process.env.NODE_ENV === "production" && process.env.ALLOW_PREMIUM_RESET !== "true") {
    console.error("Refusing to run in production without ALLOW_PREMIUM_RESET=true")
    process.exit(1)
  }

  await connectDB()

  const user = await User.findOne({ email }).select("_id email")
  if (!user) {
    console.error(`User not found: ${email}`)
    await mongoose.disconnect()
    process.exit(1)
  }

  const entResult = await PremiumEntitlement.updateMany(
    { userId: user._id, status: ENTITLEMENT_STATUSES.ACTIVE },
    {
      $set: {
        status: ENTITLEMENT_STATUSES.REVOKED,
        revokedAt: new Date(),
        "metadata.revokeReason": "dev_reset_script",
      },
    },
  )

  // Cancel non-terminal stub/test payments so a fresh create is clean
  const payResult = await Payment.updateMany(
    {
      userId: user._id,
      status: { $in: ["pending", "created", "processing"] },
    },
    {
      $set: {
        status: "cancelled",
        cancelledAt: new Date(),
        failureReason: "dev_reset_script",
      },
    },
  )

  console.log(
    JSON.stringify(
      {
        email: user.email,
        userId: String(user._id),
        entitlementsRevoked: entResult.modifiedCount ?? entResult.nModified ?? 0,
        paymentsCancelled: payResult.modifiedCount ?? payResult.nModified ?? 0,
      },
      null,
      2,
    ),
  )

  await mongoose.disconnect()
}

main().catch(async (err) => {
  console.error(err?.message || err)
  try {
    await mongoose.disconnect()
  } catch {
    /* ignore */
  }
  process.exit(1)
})
