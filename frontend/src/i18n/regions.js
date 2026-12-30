import regions from "./regions.json"
import { uiLanguageFor } from "./languages.js"

const BY_CODE = new Map(regions.map((item) => [item.code, item]))

export function listRegions() {
  return regions
}

export function isValidRegion(code) {
  return BY_CODE.has(String(code || "").toUpperCase())
}

export function findRegion(code) {
  return BY_CODE.get(String(code || "").toUpperCase()) || null
}

export function regionUiLanguage(code) {
  const region = findRegion(code)
  return region ? uiLanguageFor(region.languages) : "en"
}
