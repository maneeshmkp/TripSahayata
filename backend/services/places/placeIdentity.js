const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:--[a-z0-9]{4,16})?$/

export function slugifyPlaceName(name) {
  const base = String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72)
  return base || "place"
}

export function placeSlug(name, id) {
  const base = slugifyPlaceName(name)
  const tail = String(id || "").replace(/[^a-zA-Z0-9]/g, "").slice(-10).toLowerCase()
  return tail.length >= 4 ? `${base}--${tail}` : base
}

export function parsePlaceSlug(slug) {
  const text = String(slug || "").trim().toLowerCase()
  if (!SLUG.test(text) || text.length > 120) {
    const err = new Error("Place address is invalid")
    err.statusCode = 400
    throw err
  }
  const [namePart, tail = ""] = text.split("--")
  return {
    slug: text,
    tail,
    nameQuery: namePart.replace(/-/g, " ").trim(),
  }
}

export function cleanPlaceId(value) {
  const text = String(value || "").trim()
  if (!text) return ""
  if (text.length > 160 || /[^a-zA-Z0-9_:\-.]/.test(text)) {
    const err = new Error("Place id is invalid")
    err.statusCode = 400
    throw err
  }
  return text
}

/** Public cache identity. User ids, tokens, and trip ids are ignored. */
export function placeCacheIdentity({ id = "", q = "", hl = "en" } = {}) {
  const language = hl === "es" || hl === "pt" ? hl : "en"
  return { id: String(id || ""), q: String(q || "").slice(0, 80), hl: language }
}
