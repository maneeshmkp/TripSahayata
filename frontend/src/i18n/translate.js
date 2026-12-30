import en from "./catalogs/en.js"
import es from "./catalogs/es.js"
import pt from "./catalogs/pt.js"
import { surfaceEn, surfaceEs, surfacePt } from "./catalogs/surfaces.js"

export const catalogs = {
  en: { ...en, ...surfaceEn },
  es: { ...es, ...surfaceEs },
  pt: { ...pt, ...surfacePt },
}

const missing = new Set()

export function fill(template, vars = {}) {
  return String(template ?? "").replace(/\{(\w+)\}/g, (_, key) => (vars[key] == null ? "" : String(vars[key])))
}

export function translate(language, key) {
  const catalog = catalogs[language] || catalogs.en
  if (catalog[key]) return catalog[key]
  if (catalogs.en[key]) {
    if (import.meta.env?.DEV && language !== "en" && !missing.has(`${language}:${key}`)) {
      missing.add(`${language}:${key}`)
      console.warn(`Missing translation: ${language} ${key}`)
    }
    return catalogs.en[key]
  }
  return key
}

export function formatDate(value, locale, options) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat(locale, options || { dateStyle: "long" }).format(date)
}

export function formatDateTime(value, locale) {
  return formatDate(value, locale, { dateStyle: "medium", timeStyle: "short" })
}

export function formatNumber(value, locale) {
  const n = Number(value)
  if (!Number.isFinite(n)) return ""
  return new Intl.NumberFormat(locale).format(n)
}
