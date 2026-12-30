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

export function placePath(item, query = "") {
  const slug = placeSlug(item?.name, item?.sourceId || item?.id)
  const params = new URLSearchParams()
  const id = item?.sourceId || item?.id
  if (id) params.set("id", id)
  if (query) params.set("q", query)
  const search = params.toString()
  return `/discover/attractions/${slug}${search ? `?${search}` : ""}`
}
