/**
 * Compare Razorpay Orders vs Plans auth with the same keys (no secrets logged).
 */
import Razorpay from "razorpay"

async function main() {
  const key_id = (process.env.RAZORPAY_KEY_ID || "").trim()
  const key_secret = (process.env.RAZORPAY_KEY_SECRET || "").trim()
  const client = new Razorpay({ key_id, key_secret })

  const results = {}

  try {
    const order = await client.orders.create({
      amount: 100,
      currency: "INR",
      receipt: `diag_${Date.now()}`.slice(0, 40),
    })
    results.orders = { ok: true, orderId: order.id, amount: order.amount }
  } catch (err) {
    results.orders = {
      ok: false,
      statusCode: err.statusCode || err.status || null,
      error: err.error || err.message || null,
    }
  }

  try {
    const plan = await client.plans.create({
      period: "monthly",
      interval: 1,
      item: {
        name: "Diag Plan INR 1",
        amount: 100,
        currency: "INR",
        description: "diagnostic",
      },
    })
    results.plans = { ok: true, planId: plan.id, amount: plan.item?.amount }
  } catch (err) {
    results.plans = {
      ok: false,
      statusCode: err.statusCode || err.status || null,
      error: err.error || err.message || null,
      description: err.error?.description || null,
      code: err.error?.code || null,
    }
  }

  try {
    const listed = await client.plans.all({ count: 1 })
    results.plansList = { ok: true, count: listed?.count ?? null }
  } catch (err) {
    results.plansList = {
      ok: false,
      statusCode: err.statusCode || err.status || null,
      error: err.error || err.message || null,
    }
  }

  console.log(JSON.stringify(results, null, 2))
  process.exit(results.plans?.ok ? 0 : 1)
}

main()
