/**
 * Persist / resolve Razorpay plan IDs so we do not recreate Plans every checkout.
 * Cached entries store amount/period/interval so mismatched IDs are rejected.
 */
import SystemSettings from "../../models/SystemSettings.js"
import { PAYMENT_PROVIDERS } from "../../constants/payments.js"
import logger from "../../logger/index.js"

const log = logger.child({ domain: "subscriptions" })
const SETTINGS_KEY = "razorpay_subscription_plan_ids"

const ENV_PLAN_KEYS = Object.freeze({
  quarterly: "RAZORPAY_PLAN_ID_QUARTERLY",
  half_yearly: "RAZORPAY_PLAN_ID_HALF_YEARLY",
  annual: "RAZORPAY_PLAN_ID_ANNUAL",
  test_inr_1: "RAZORPAY_PLAN_ID_TEST_INR_1",
})

function normalizeEntry(raw) {
  if (!raw) return null
  if (typeof raw === "string" && raw.trim()) {
    return { planId: raw.trim(), amount: null, period: null, interval: null }
  }
  if (typeof raw === "object" && raw.planId) {
    return {
      planId: String(raw.planId).trim(),
      amount: raw.amount != null ? Number(raw.amount) : null,
      period: raw.period != null ? String(raw.period) : null,
      interval: raw.interval != null ? Number(raw.interval) : null,
      currency: raw.currency != null ? String(raw.currency).toUpperCase() : null,
    }
  }
  return null
}

export function envPlanIdForCode(localPlanCode) {
  const envKey = ENV_PLAN_KEYS[String(localPlanCode || "")]
  if (!envKey) return null
  const v = String(process.env[envKey] || "").trim()
  return v || null
}

export function catalogMatchesCachedEntry(plan, entry) {
  if (!plan || !entry?.planId) return false
  if (entry.amount != null && Number(entry.amount) !== Number(plan.amount)) return false
  if (entry.period != null && String(entry.period) !== String(plan.razorpayPeriod)) return false
  if (entry.interval != null && Number(entry.interval) !== Number(plan.razorpayInterval)) return false
  if (entry.currency != null && String(entry.currency).toUpperCase() !== String(plan.currency || "INR").toUpperCase()) {
    return false
  }
  return true
}

export async function getCachedProviderPlanEntry(localPlanCode) {
  const fromEnv = envPlanIdForCode(localPlanCode)
  if (fromEnv) return { planId: fromEnv, amount: null, period: null, interval: null, fromEnv: true }

  const doc = await SystemSettings.findOne({ key: SETTINGS_KEY }).lean()
  const map = doc?.value && typeof doc.value === "object" ? doc.value : {}
  return normalizeEntry(map[String(localPlanCode)])
}

/** @deprecated use getCachedProviderPlanEntry */
export async function getCachedProviderPlanId(localPlanCode) {
  const entry = await getCachedProviderPlanEntry(localPlanCode)
  return entry?.planId || null
}

export async function cacheProviderPlanId(localPlanCode, providerPlanId, meta = {}) {
  if (!localPlanCode || !providerPlanId) return
  const code = String(localPlanCode)
  const planId = String(providerPlanId).trim()
  try {
    const existing = await SystemSettings.findOne({ key: SETTINGS_KEY })
    const prev = existing?.value && typeof existing.value === "object" ? existing.value : {}
    const value = {
      ...prev,
      [code]: {
        planId,
        amount: meta.amount != null ? Number(meta.amount) : prev[code]?.amount ?? null,
        period: meta.period != null ? String(meta.period) : prev[code]?.period ?? null,
        interval: meta.interval != null ? Number(meta.interval) : prev[code]?.interval ?? null,
        currency: meta.currency != null ? String(meta.currency).toUpperCase() : prev[code]?.currency ?? "INR",
      },
      provider: PAYMENT_PROVIDERS.RAZORPAY,
      updatedAt: new Date().toISOString(),
    }
    if (existing) {
      existing.value = value
      await existing.save()
    } else {
      await SystemSettings.create({ key: SETTINGS_KEY, value })
    }
    log.info("Cached Razorpay plan id", {
      localPlanCode: code,
      providerPlanId: planId,
      amount: value[code].amount,
      period: value[code].period,
      interval: value[code].interval,
    })
  } catch (err) {
    log.warn("Failed to cache Razorpay plan id", {
      localPlanCode: code,
      message: err?.message,
    })
  }
}

export async function clearCachedProviderPlanId(localPlanCode) {
  const code = String(localPlanCode || "")
  if (!code) return
  const existing = await SystemSettings.findOne({ key: SETTINGS_KEY })
  if (!existing?.value || typeof existing.value !== "object") return
  if (!(code in existing.value)) return
  const next = { ...existing.value }
  delete next[code]
  existing.value = next
  await existing.save()
  log.info("Cleared cached Razorpay plan id", { localPlanCode: code })
}

export { ENV_PLAN_KEYS, SETTINGS_KEY }
