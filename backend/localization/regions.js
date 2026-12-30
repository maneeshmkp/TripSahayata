import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { uiLanguageFor } from "./languages.js"

const REGIONS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "regions.json"), "utf8"))

const BY_CODE = new Map(REGIONS.map((item) => [item.code, item]))

export function listRegions() {
  return REGIONS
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
