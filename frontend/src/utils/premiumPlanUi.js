/** Pure helpers for Premium pricing UI — kept separate for unit tests. */

export const PREMIUM_UI_STATES = Object.freeze({
  IDLE: "IDLE",
  PLAN_SELECTED: "PLAN_SELECTED",
  CHECKOUT_LOADING: "CHECKOUT_LOADING",
  PAYMENT_PENDING: "PAYMENT_PENDING",
  PAYMENT_VERIFYING: "PAYMENT_VERIFYING",
  PAYMENT_SUCCESS: "PAYMENT_SUCCESS",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  PAYMENT_CANCELLED: "PAYMENT_CANCELLED",
  PREMIUM_ACTIVE: "PREMIUM_ACTIVE",
})

export const EXPECTED_PLAN_AMOUNTS = Object.freeze({
  premium_quarterly: 79900,
  premium_half_yearly: 129900,
  premium_annual: 199900,
})

export function planDisplayName(plan) {
  const key = plan?.planKey || String(plan?.code || "").replace(/^premium_/, "")
  if (key === "quarterly") return "Quarterly"
  if (key === "half_yearly") return "Half-Yearly"
  if (key === "annual") return "Annual"
  return plan?.name || "Premium"
}

export function isRecommendedPlan(plan) {
  return plan?.planKey === "annual" || plan?.code === "premium_annual"
}

export function assertCheckoutAmountSafe(amountPaise, { catalogAmount } = {}) {
  const n = Number(amountPaise)
  if (!Number.isFinite(n) || n <= 0) return false
  // Refuse known mandate/test authorization amounts
  if (n === 500 || n === 100) return false
  if (catalogAmount != null) {
    const catalog = Number(catalogAmount)
    return n >= 10000 && n <= catalog
  }
  const known = Object.values(EXPECTED_PLAN_AMOUNTS)
  if (known.includes(n) || n === 49900) return true
  // Allow server-priced coupon totals under catalog annual max
  return n >= 10000 && n <= 199900
}

export function cancellationBannerCopy() {
  return "Payment window was closed. Please try again."
}

export function failureBannerCopy() {
  return "We couldn't confirm your payment. No Premium access has been activated."
}

export function isRazorpayTestKey(keyId) {
  return String(keyId || "").startsWith("rzp_test_")
}

/**
 * Build Razorpay Checkout options for preferred method.
 * UPI → open on UPI (QR / apps). Other → cards, netbanking, wallets.
 * Never invents a custom QR; Razorpay Standard Checkout renders methods.
 *
 * @param {"upi"|"other"} preferredMethod
 */
export function buildRazorpayMethodOptions(preferredMethod, keyId) {
  const test = isRazorpayTestKey(keyId)

  if (preferredMethod === "upi") {
    // Live: full UPI including QR. Test: QR often broken — still open UPI but keep collect/intent.
    if (test) {
      return {
        method: "upi",
        config: {
          display: {
            // Do not hide QR entirely — user asked for UPI QR path; show warning in UI instead.
            blocks: {
              upi: {
                name: "UPI",
                instruments: [{ method: "upi", flows: ["qr", "intent", "collect"] }],
              },
            },
            sequence: ["block.upi", "upi", "card", "netbanking", "wallet"],
            preferences: { show_default_blocks: true },
          },
        },
      }
    }
    return {
      method: "upi",
      config: {
        display: {
          blocks: {
            upi: {
              name: "UPI",
              instruments: [{ method: "upi" }],
            },
          },
          sequence: ["block.upi", "upi", "card", "netbanking", "wallet"],
          preferences: { show_default_blocks: true },
        },
      },
    }
  }

  // Other Options: cards, netbanking, wallets (and UPI as fallback)
  return {
    method: "card",
    config: {
      display: {
        blocks: {
          other: {
            name: "Cards, Netbanking & more",
            instruments: [
              { method: "card" },
              { method: "netbanking" },
              { method: "wallet" },
              { method: "upi", flows: ["intent", "collect"] },
            ],
          },
        },
        sequence: ["block.other", "card", "netbanking", "wallet", "upi"],
        preferences: { show_default_blocks: true },
      },
    },
  }
}

/** @deprecated Prefer buildRazorpayMethodOptions — kept for older tests */
export function buildRazorpayDisplayConfig(keyId) {
  const opts = buildRazorpayMethodOptions("other", keyId)
  return opts.config
}
