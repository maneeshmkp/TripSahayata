import { isIsoCurrency } from "../i18n/currencies.js"
import { isShippedLanguage } from "../i18n/languages.js"
import { findRegion, isValidRegion, listRegions, regionUiLanguage } from "../i18n/regions.js"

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

export function filterRegions(query, locale = "en") {
  const needle = String(query || "").trim().toLowerCase()
  const names = new Intl.DisplayNames([locale], { type: "region" })
  const languageNames = new Intl.DisplayNames([locale], { type: "language" })
  const rows = listRegions().map((item) => {
    let regionName = item.name
    try {
      regionName = names.of(item.code) || item.name
    } catch {
      regionName = item.name
    }
    const uiLanguage = regionUiLanguage(item.code)
    const spoken = item.languages?.[0]
    let spokenName = spoken || ""
    try {
      spokenName = spoken ? languageNames.of(spoken) || spoken : ""
    } catch {
      spokenName = spoken || ""
    }
    return { ...item, regionName, spokenName, uiLanguage }
  })
  if (!needle) return rows
  return rows.filter((item) =>
    [item.regionName, item.name, item.nativeName, item.spokenName, item.code, item.currency, item.uiLanguage]
      .filter(Boolean)
      .some((part) => String(part).toLowerCase().includes(needle)),
  )
}

export function filterCurrencies(options, query) {
  const needle = String(query || "").trim().toLowerCase()
  if (!needle) return options
  return options.filter((item) =>
    [item.code, item.name, item.symbol].filter(Boolean).some((part) => String(part).toLowerCase().includes(needle)),
  )
}

export const PREFERENCE_SAVE_ERROR = "Preference couldn't be saved. Try again."

export async function commitPreference({ current, patch, persist }) {
  const draft = applyPreferencePatch(current, patch)
  if (!draft.ok) {
    return { ok: false, preferences: publicPreferences(current), message: draft.message }
  }
  try {
    const saved = await persist(patch)
    return { ok: true, preferences: publicPreferences(saved || draft.preferences), message: "" }
  } catch {
    return { ok: false, preferences: publicPreferences(current), message: PREFERENCE_SAVE_ERROR }
  }
}
