/** Served from `public/` when remote destination images fail to load. */
export const DESTINATION_IMAGE_FALLBACK = "/default-travel.svg"

/** How long a visible remote image may stay pending before the neutral fallback replaces it. */
export const IMAGE_LOAD_LIMIT_MS = 12000

const AUTHORITATIVE_COVER_SOURCES = new Set(["upload", "user", "manual", "selected"])

/** Previously used as a Phuket photo. The scene is Santorini, so it cannot represent another place. */
const SANTORINI_STYLE_PHOTO_ID = "photo-1613395877344-13d4a8e0d49e"

export function remotePhotoConflicts(url, destination) {
  if (!String(url || "").includes(SANTORINI_STYLE_PHOTO_ID)) return false
  return !/santorini|\boia\b/i.test(String(destination || ""))
}

export function isLocalAsset(url) {
  return typeof url === "string" && url.startsWith("/")
}

const THEME_LOCAL_FALLBACKS = {
  spiritual: "/fallbacks/temple.svg",
  beach: "/fallbacks/beach.svg",
  mountain: "/fallbacks/mountain.svg",
  adventure: "/fallbacks/mountain.svg",
  snowfall: "/fallbacks/mountain.svg",
  cultural: "/fallbacks/city.svg",
  history: "/fallbacks/temple.svg",
}

const DESTINATION_LOCAL_FALLBACKS = [
  { pattern: /ujjain|mahakal/i, src: "/fallbacks/temple.svg" },
  { pattern: /madurai|meenakshi|tirupati|rameswaram|temple|pilgrimage/i, src: "/fallbacks/temple.svg" },
  { pattern: /darjeeling|kashmir|gulmarg|pahalgam|mountain|hill|corbett|wildlife|national park/i, src: "/fallbacks/mountain.svg" },
  { pattern: /phuket|goa|krabi|beach|island/i, src: "/fallbacks/beach.svg" },
  { pattern: /prayagraj|sangam|allahabad|odisha|puri|bhubaneswar/i, src: "/fallbacks/temple.svg" },
  { pattern: /barcelona|tokyo|japan|spain|paris|london|rome|city/i, src: "/fallbacks/city.svg" },
  { pattern: /agra|delhi|mumbai|jaipur|udaipur|rajasthan/i, src: "/fallbacks/city.svg" },
]

/**
 * Resolve persisted cover image URL from trip document (backend-selected).
 */
/**
 * Remote photo for this trip only.
 * A URL is shown when the traveler chose it, or when the API marked it associated
 * with this destination. Any other stored URL is ignored.
 */
export function resolveDisplayCoverUrl(itinerary) {
  const cover = itinerary?.coverImage
  const url = typeof cover?.url === "string" ? cover.url.trim() : ""
  if (!url || isLocalAsset(url)) return null
  const source = String(cover.source || "").toLowerCase()
  if (AUTHORITATIVE_COVER_SOURCES.has(source)) return url
  if (remotePhotoConflicts(url, itinerary?.destination)) return null
  if (cover.associated === true) return url
  return null
}

export function displayImageSrc(itinerary) {
  return resolveDisplayCoverUrl(itinerary) || resolveLocalThemedFallback(itinerary)
}

export function nextImageAfterError(currentSrc, { remoteUrl, themedFallback }) {
  if (remoteUrl && currentSrc === remoteUrl) return themedFallback || DESTINATION_IMAGE_FALLBACK
  if (currentSrc !== DESTINATION_IMAGE_FALLBACK) return DESTINATION_IMAGE_FALLBACK
  return currentSrc
}

export function shouldReplaceSlowImage({ loaded, visible, elapsedMs, limitMs = IMAGE_LOAD_LIMIT_MS }) {
  return loaded !== true && visible === true && elapsedMs >= limitMs
}

export function imageLoadSettled(complete, naturalWidth) {
  return complete === true && naturalWidth > 0
}

export function resolveTripCoverUrl(itinerary) {
  if (!itinerary) return null
  return (
    itinerary.coverImage?.url ||
    itinerary.imageUrl ||
    itinerary.image ||
    itinerary.thumbnail ||
    itinerary.heroImage ||
    null
  )
}

export function resolveTripCoverAlt(itinerary) {
  if (!itinerary) return "Travel destination"
  return (
    itinerary.coverImage?.alt ||
    `${itinerary.title || itinerary.destination || "Trip"} travel destination`
  )
}

/**
 * Last-resort local themed fallback (no API keys, no random picsum).
 */
export function resolveLocalThemedFallback(itinerary) {
  const blob = [
    itinerary?.title,
    itinerary?.destination,
    ...(itinerary?.tags || []),
    itinerary?.coverImage?.query,
  ]
    .filter(Boolean)
    .join(" ")

  for (const entry of DESTINATION_LOCAL_FALLBACKS) {
    if (entry.pattern.test(blob)) return entry.src
  }

  for (const tag of itinerary?.tags || []) {
    if (THEME_LOCAL_FALLBACKS[tag]) return THEME_LOCAL_FALLBACKS[tag]
  }

  return DESTINATION_IMAGE_FALLBACK
}

/** @deprecated Use resolveTripCoverUrl from API — kept for legacy callers */
export function buildDestinationImageUrl(destination) {
  void destination
  return DESTINATION_IMAGE_FALLBACK
}

export function destinationImageSeed(destination) {
  const raw = (destination && String(destination).trim()) || "travel"
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "travel"
}
