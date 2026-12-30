/** Lightweight profile summaries derived from existing API payloads. */

export function memberSinceLabel(createdAt) {
  if (!createdAt) return ""
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" })
}

export function shortDate(value) {
  if (!value) return ""
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

export function signInMethods(user) {
  const providers = Array.isArray(user?.authProviders) ? user.authProviders : []
  const labels = []
  if (providers.includes("local")) labels.push("Email and password")
  if (providers.includes("google") || user?.googleId) labels.push("Google")
  return labels
}

/**
 * Analytics glance for the profile. Returns null when there is nothing to show,
 * so the page can use an empty state instead of a row of zeros.
 */
export function analyticsGlance(report) {
  const stats = report?.stats || report
  const trips = Number(stats?.totalTrips)
  if (!report?.exists || !Number.isFinite(trips) || trips <= 0) return null
  const countries = Array.isArray(stats.countriesVisited) ? stats.countriesVisited.length : 0
  return {
    trips,
    countries,
    days: Number(stats.totalTravelDays) || 0,
    spent: stats.totalSpent,
    currency: report.currency || stats.currency || "",
    favorite: typeof stats.favoriteDestination === "string" ? stats.favoriteDestination.trim() : "",
    score: report.travelScore ?? null,
    scoreLabel: report.travelScoreLabel || "",
    averageBudget: stats.averageBudget,
  }
}

export function savedTypeCounts(items = []) {
  const counts = {}
  for (const item of items) {
    const type = String(item?.type || "").trim()
    if (!type) continue
    counts[type] = (counts[type] || 0) + 1
  }
  return counts
}

export function premiumSummary(status) {
  const state = status?.state || ""
  const entitlement = status?.entitlement
  const until = entitlement?.expiresAt || entitlement?.trialEndAt || ""
  if (state === "PAID_ACTIVE" || state === "TRIALING") {
    return { active: true, trialing: state === "TRIALING", until }
  }
  return { active: false, trialing: false, until: "" }
}
