import { isIsoCurrency } from "../localization/currencies.js"
import { isShippedLanguage } from "../localization/languages.js"
import { findRegion, isValidRegion, regionUiLanguage } from "../localization/regions.js"

export const DEFAULT_PREFERENCES = {
  region: "IN",
  language: "en",
  currency: "INR",
  currencyChosen: false,
  languageChosen: false,
  recentRegions: [],
}

const RECENT_LIMIT = 8

function recentRegions(list, ensure) {
  const codes = []
  for (const code of [...(ensure ? [ensure] : []), ...(Array.isArray(list) ? list : [])]) {
    const upper = String(code || "").toUpperCase()
    if (!isValidRegion(upper) || codes.includes(upper)) continue
    codes.push(upper)
    if (codes.length >= RECENT_LIMIT) break
  }
  return codes
}

export function publicPreferences(raw) {
  const region = isValidRegion(raw?.region) ? String(raw.region).toUpperCase() : DEFAULT_PREFERENCES.region
  const language = isShippedLanguage(raw?.language) ? String(raw.language).toLowerCase() : DEFAULT_PREFERENCES.language
  const currency = isIsoCurrency(raw?.currency) ? String(raw.currency).toUpperCase() : DEFAULT_PREFERENCES.currency
  return {
    region,
    language,
    currency,
    currencyChosen: Boolean(raw?.currencyChosen),
    languageChosen: Boolean(raw?.languageChosen),
    recentRegions: recentRegions(raw?.recentRegions),
  }
}

/** Accept only preference fields. Account identifiers in the body are ignored. */
export function preferencePatchFromBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {}
  const patch = {}
  if (Object.hasOwn(body, "region")) patch.region = body.region
  if (Object.hasOwn(body, "language")) patch.language = body.language
  if (Object.hasOwn(body, "currency")) patch.currency = body.currency
  return patch
}

export function applyPreferencePatch(current, patch) {
  const next = publicPreferences(current)
  if (!patch || typeof patch !== "object") {
    return { ok: true, message: "", preferences: next }
  }

  if (Object.hasOwn(patch, "region")) {
    const region = String(patch.region || "").toUpperCase()
    if (!isValidRegion(region)) {
      return { ok: false, message: "Invalid region", preferences: publicPreferences(current) }
    }
    next.region = region
    next.recentRegions = recentRegions(next.recentRegions, region)
    if (!next.languageChosen && !Object.hasOwn(patch, "language")) {
      next.language = regionUiLanguage(region)
    }
    const locale = findRegion(region)
    if (!next.currencyChosen && !Object.hasOwn(patch, "currency") && locale && isIsoCurrency(locale.currency)) {
      next.currency = locale.currency
    }
  }

  if (Object.hasOwn(patch, "language")) {
    const language = String(patch.language || "").toLowerCase()
    if (!isShippedLanguage(language)) {
      return { ok: false, message: "Invalid language", preferences: publicPreferences(current) }
    }
    next.language = language
    next.languageChosen = true
  }

  if (Object.hasOwn(patch, "currency")) {
    const currency = String(patch.currency || "").toUpperCase()
    if (!isIsoCurrency(currency)) {
      return { ok: false, message: "Invalid currency", preferences: publicPreferences(current) }
    }
    next.currency = currency
    next.currencyChosen = true
  }

  return { ok: true, message: "", preferences: next }
}
