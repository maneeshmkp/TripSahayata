/**
 * A destination image is shown only when the source explicitly belongs to that place.
 * Theme pools, shared travel photos, and search queries are not proof.
 */
import {
  BROKEN_UNSPLASH_PHOTO_IDS,
  GENERIC_SHARED_PHOTO_IDS,
  THEME_FALLBACKS,
  TRIP_IMAGE_FALLBACKS,
  UNIQUE_OVERFLOW_POOL,
  UNRELATED_IMAGE_PATTERNS,
} from "../config/tripImageFallbacks.js"

const GENERIC_WORDS = new Set([
  "beach",
  "city",
  "destination",
  "hotel",
  "india",
  "local",
  "north",
  "south",
  "east",
  "west",
  "temple",
  "tour",
  "travel",
])

function stem(url) {
  return String(url || "").split("?")[0].toLowerCase()
}

const GENERIC_STEMS = new Set()
const GENERIC_ALTS = new Set()
for (const theme of Object.values(THEME_FALLBACKS)) {
  if (theme?.alt) GENERIC_ALTS.add(String(theme.alt).trim().toLowerCase())
  for (const url of [theme?.url, ...(theme?.urls || [])]) {
    if (url) GENERIC_STEMS.add(stem(url))
  }
}
for (const url of UNIQUE_OVERFLOW_POOL) GENERIC_STEMS.add(stem(url))
for (const entry of TRIP_IMAGE_FALLBACKS) {
  if (entry?.cover?.url) GENERIC_STEMS.delete(stem(entry.cover.url))
}

function blocked(url) {
  if (!url || typeof url !== "string") return true
  if (UNRELATED_IMAGE_PATTERNS.some((pattern) => pattern.test(url))) return true
  if (BROKEN_UNSPLASH_PHOTO_IDS.some((id) => url.includes(id))) return true
  if (GENERIC_SHARED_PHOTO_IDS.some((id) => url.includes(id))) return true
  if (GENERIC_STEMS.has(stem(url))) return true
  return false
}

function placeTokens(destination) {
  return String(destination || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4 && !GENERIC_WORDS.has(token))
}

function altNamesPlace(destination, cover) {
  const alt = String(cover?.alt || "").trim().toLowerCase()
  const query = String(cover?.query || "").trim().toLowerCase()
  const place = String(destination || "").trim().toLowerCase()
  if (!alt || GENERIC_ALTS.has(alt)) return false
  if (alt === place || alt === query) return false
  if (query && (alt.includes(query) || query.includes(alt))) return false
  const tokens = placeTokens(destination)
  return tokens.some((token) => alt.includes(token))
}

function matchesPlace(pattern, destination) {
  const text = String(destination || "")
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`
  const global = new RegExp(pattern.source, flags)
  for (const match of text.matchAll(global)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    const before = start > 0 ? text[start - 1] : ""
    const after = end < text.length ? text[end] : ""
    const left = !before || /[^a-z0-9]/i.test(before)
    const right = !after || /[^a-z0-9]/i.test(after)
    if (left && right && match[0]) return true
  }
  return false
}

/** Photo id previously labeled as Phuket. It is a Santorini-style scene and must not fill another place. */
const SANTORINI_STYLE_PHOTO_ID = "photo-1613395877344-13d4a8e0d49e"

function placeContext(input) {
  if (input && typeof input === "object") {
    const highlights = Array.isArray(input.highlights) ? input.highlights : []
    const tags = Array.isArray(input.tags) ? input.tags : []
    const label = [input.destination, input.title].filter(Boolean).join(" ")
    const text = [label, ...highlights, ...tags].filter(Boolean).join(" ")
    return { label, text }
  }
  const text = String(input || "")
  return { label: text, text }
}

function depictsSomewhereElse(url, text) {
  if (!String(url || "").includes(SANTORINI_STYLE_PHOTO_ID)) return false
  return !/santorini|\boia\b/i.test(String(text || ""))
}

/** Srinagar's Dal Lake photo must not be reused as another region's cover. */
function wrongLandmark(url, text) {
  if (String(url || "").includes("photo-1476514525535-07fb3b4ae5f1")) {
    return !/srinagar|dal lake|kashmir|shikara|gulmarg|pahalgam|jammu/i.test(String(text || ""))
  }
  return depictsSomewhereElse(url, text)
}

function curatedPrimary(input) {
  const { text } = placeContext(input)
  const entry = TRIP_IMAGE_FALLBACKS.find((item) => item.patterns.some((pattern) => matchesPlace(pattern, text)))
  const url = entry?.cover?.url
  if (!url) return null
  if (UNRELATED_IMAGE_PATTERNS.some((pattern) => pattern.test(url))) return null
  if (BROKEN_UNSPLASH_PHOTO_IDS.some((id) => url.includes(id))) return null
  if (wrongLandmark(url, text)) return null
  return {
    url,
    alt: entry.cover.alt || text,
    associated: true,
  }
}

const AUTHORITATIVE_SOURCES = new Set(["upload", "user", "manual", "selected"])

/**
 * Cover shown for a destination.
 * A stored URL is not proof. User-selected sources stay as saved.
 * Otherwise only an explicit place match or an existing curated place image is used.
 * @returns {{ url: string, alt: string, associated: true, source?: string } | null}
 */
export function coverForDisplay(destination, cover) {
  const url = typeof cover?.url === "string" ? cover.url.trim() : ""
  const source = String(cover?.source || "").toLowerCase()
  if (url && AUTHORITATIVE_SOURCES.has(source)) {
    return {
      ...cover,
      url,
      alt: cover.alt || String(destination || "Trip"),
      associated: true,
    }
  }
  const verified = associatedDestinationCover(destination, cover)
  if (!verified?.url) return null
  return {
    ...(cover || {}),
    url: verified.url,
    alt: verified.alt,
    associated: true,
  }
}

/**
 * @returns {{ url: string, alt: string, associated: true } | null}
 */
export function associatedDestinationCover(destination, cover) {
  const { label, text } = placeContext(destination)
  const curated = curatedPrimary(destination)
  const url = cover?.url
  if (url && !blocked(url) && !wrongLandmark(url, text)) {
    if (curated && stem(url) === stem(curated.url)) return curated
    if (altNamesPlace(label, cover)) {
      return { url, alt: cover.alt, associated: true }
    }
  }
  if (curated) return curated
  return null
}
