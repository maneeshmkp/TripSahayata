/**
 * One-shot Razorpay plan create diagnostic — never prints secrets.
 * Usage (in container): node scripts/diagnoseRazorpayPlan.js
 */
import Razorpay from "razorpay"
import { SUBSCRIPTION_PLANS } from "../constants/subscriptions.js"

function summarizeKey(id = "") {
  return {
    present: Boolean(id),
    length: id.length,
    prefix: id.slice(0, 8),
    trimmedDiff: id !== id.trim(),
  }
}

async function main() {
  const keyId = process.env.RAZORPAY_KEY_ID || ""
  const keySecret = process.env.RAZORPAY_KEY_SECRET || ""
  console.log(
    JSON.stringify(
      {
        paymentProvider: process.env.PAYMENT_PROVIDER || null,
        allowStub: process.env.PAYMENT_ALLOW_STUB || null,
        keyId: summarizeKey(keyId),
        keySecret: { present: Boolean(keySecret), length: keySecret.length, trimmedDiff: keySecret !== keySecret.trim() },
      },
      null,
      2,
    ),
  )

  if (!keyId || !keySecret) {
    console.error("MISSING_KEYS")
    process.exit(2)
  }

  const client = new Razorpay({ key_id: keyId.trim(), key_secret: keySecret.trim() })
  const plan = SUBSCRIPTION_PLANS.quarterly
  const payload = {
    period: plan.razorpayPeriod,
    interval: plan.razorpayInterval,
    item: {
      name: plan.name,
      amount: Number(plan.amount),
      currency: String(plan.currency || "INR").toUpperCase(),
      description: plan.description || plan.name,
    },
    notes: {
      localPlanCode: plan.code,
      testOnly: "false",
    },
  }
  console.log("PAYLOAD", JSON.stringify(payload, null, 2))

  try {
    const created = await client.plans.create(payload)
    console.log(
      "SUCCESS",
      JSON.stringify({
        planId: created.id,
        period: created.period,
        interval: created.interval,
        amount: created.item?.amount,
        currency: created.item?.currency,
      }),
    )
  } catch (err) {
    console.error(
      "FAILURE",
      JSON.stringify(
        {
          statusCode: err.statusCode || err.status || null,
          message: err.message || null,
          error: err.error || null,
          description: err.error?.description || err.description || null,
          code: err.error?.code || err.code || null,
          reason: err.error?.reason || null,
          field: err.error?.field || null,
          source: err.error?.source || null,
          step: err.error?.step || null,
        },
        null,
        2,
      ),
    )
    process.exit(1)
  }
}

main()
