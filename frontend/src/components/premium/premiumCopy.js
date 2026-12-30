/** Shared Premium UI copy + savings helpers (frontend). */

export const PREMIUM_GREEN = {
  main: "#14532d",
  fill: "#00EA5B",
  onFill: "#062810",
  hover: "#00C94E",
  soft: "#e8f6e9",
  border: "#cfe3d2",
  selectedBg: "#f4faf4",
  text: "#14532d",
}

/** Truthful benefits mapped to existing TravelPlan features. */
export const PREMIUM_BENEFITS = [
  {
    id: "plan",
    title: "Travel planning",
    description: "Build day-by-day itineraries and keep the schedule for each trip in one place.",
  },
  {
    id: "book",
    title: "Booking organization",
    description: "Keep flight, hotel, and other reservations organized with the trip they belong to.",
  },
  {
    id: "flight",
    title: "Flight status",
    description: "Follow flight status, gate, and baggage details for trips that include a flight.",
  },
  {
    id: "docs",
    title: "Travel documents",
    description: "Store passports, tickets, and confirmations with the trip they belong to.",
  },
  {
    id: "expense",
    title: "Expense tracking",
    description: "Record spending, group it by category, and see how a trip is tracking against its budget.",
  },
  {
    id: "ai",
    title: "AI travel tools",
    description: "Use TravelPlan’s AI itinerary, packing, and risk tools while you shape a trip.",
  },
  {
    id: "workspace",
    title: "One travel workspace",
    description: "Keep the itinerary, bookings, documents, and expenses for a trip in one workspace.",
  },
]

export const PLAN_CARD_FEATURES = [
  "Itineraries & trip schedules",
  "Booking organization",
  "Flight status tracking",
  "Document vault",
  "Expense tracking",
  "AI travel tools",
]

export const COMPARE_ROWS = [
  { label: "Itinerary planning", free: true, premium: true },
  { label: "Booking storage", free: true, premium: true },
  { label: "Flight status tracking", free: "Limited", premium: true },
  { label: "Document vault", free: "Limited", premium: true },
  { label: "Expense tracking", free: true, premium: true },
  { label: "AI travel tools", free: "Limited", premium: true },
  { label: "Premium entitlement period", free: "3-day trial", premium: "3 / 6 / 12 months" },
  { label: "One-time Razorpay payment", free: false, premium: true },
  { label: "No automatic renewal charge", free: true, premium: true },
]

export function formatInrFromPaise(paise, { fractionDigits = 0 } = {}) {
  const n = Number(paise || 0) / 100
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: fractionDigits,
    minimumFractionDigits: fractionDigits,
  }).format(n)
}

export function formatDateOnly(value) {
  if (!value) return "—"
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(new Date(value))
  } catch {
    return String(value)
  }
}

export function remainingDurationLabel(endsAt) {
  if (!endsAt) return null
  const ms = new Date(endsAt).getTime() - Date.now()
  if (ms <= 0) return "Ended"
  const hours = Math.floor(ms / (1000 * 60 * 60))
  const days = Math.floor(hours / 24)
  const remH = hours % 24
  if (days <= 0) return `${hours} hour${hours === 1 ? "" : "s"}`
  return `${days} day${days === 1 ? "" : "s"} ${remH} hour${remH === 1 ? "" : "s"}`
}

export function cycleTitle(plan) {
  const key = plan?.planKey || String(plan?.code || "").replace(/^premium_/, "")
  if (key === "annual") return "Pay annually"
  if (key === "half_yearly") return "Pay half-yearly"
  if (key === "quarterly") return "Pay quarterly"
  return plan?.name || "Premium"
}

export function planShortName(plan) {
  const key = plan?.planKey || String(plan?.code || "").replace(/^premium_/, "")
  if (key === "annual") return "Annual"
  if (key === "half_yearly") return "Half-Yearly"
  if (key === "quarterly") return "Quarterly"
  return "Premium"
}

export function monthlyPaise(plan) {
  if (plan?.monthlyEquivalentPaise != null) return plan.monthlyEquivalentPaise
  const months = Number(plan?.durationMonths) || 1
  return Math.round(Number(plan?.amount || 0) / months)
}

export function sortPlansForBilling(plans) {
  const order = { annual: 0, half_yearly: 1, quarterly: 2 }
  return [...(plans || [])].sort((a, b) => {
    const ak = a.planKey || String(a.code || "").replace(/^premium_/, "")
    const bk = b.planKey || String(b.code || "").replace(/^premium_/, "")
    return (order[ak] ?? 9) - (order[bk] ?? 9)
  })
}

/** Display order on pricing grid: Quarterly → Half → Annual */
export function sortPlansForPricingGrid(plans) {
  const order = { quarterly: 0, half_yearly: 1, annual: 2 }
  return [...(plans || [])].sort((a, b) => {
    const ak = a.planKey || String(a.code || "").replace(/^premium_/, "")
    const bk = b.planKey || String(b.code || "").replace(/^premium_/, "")
    return (order[ak] ?? 9) - (order[bk] ?? 9)
  })
}

export const FALLBACK_PLANS = [
  {
    code: "premium_quarterly",
    planKey: "quarterly",
    name: "TravelPlan Premium — Quarterly",
    amount: 79900,
    currency: "INR",
    durationMonths: 3,
    billingLabel: "every 3 months",
    monthlyEquivalentPaise: 26633,
    saveVsQuarterlyYearPaise: null,
    recommended: false,
  },
  {
    code: "premium_half_yearly",
    planKey: "half_yearly",
    name: "TravelPlan Premium — Half-Yearly",
    amount: 129900,
    currency: "INR",
    durationMonths: 6,
    billingLabel: "every 6 months",
    monthlyEquivalentPaise: 21650,
    saveVsQuarterlyYearPaise: 29900,
    recommended: false,
  },
  {
    code: "premium_annual",
    planKey: "annual",
    name: "TravelPlan Premium — Annual",
    amount: 199900,
    currency: "INR",
    durationMonths: 12,
    billingLabel: "every year",
    monthlyEquivalentPaise: 16658,
    saveVsQuarterlyYearPaise: 119700,
    recommended: true,
  },
]
