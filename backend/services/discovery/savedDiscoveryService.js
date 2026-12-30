import mongoose from "mongoose"
import SavedDiscovery, { SAVED_TYPES } from "../../models/SavedDiscovery.js"

function fail(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function httpsUrl(value) {
  const url = String(value || "").trim()
  return url.startsWith("https://") && url.length <= 500 ? url : ""
}

export function normalizeSavedItem(body = {}) {
  const type = String(body.type || "").trim()
  if (!SAVED_TYPES.includes(type)) throw fail("Invalid saved item type", 400)
  const name = String(body.name || "").trim()
  const source = String(body.source || "").trim()
  const sourceId = String(body.sourceId || "").trim()
  if (!name || name.length > 200) throw fail("name is required", 400)
  if (!source || source.length > 40 || /[$\u0000]/.test(source)) throw fail("source is invalid", 400)
  if (!sourceId || sourceId.length > 120 || /[$\u0000]/.test(sourceId)) throw fail("sourceId is invalid", 400)
  if (source === "mock" || source === "mock-fallback" || sourceId.startsWith("mock-")) {
    throw fail("Sample results cannot be saved as a provider stay", 400)
  }
  const price = body.price == null || body.price === "" ? undefined : Number(body.price)
  if (price != null && (!Number.isFinite(price) || price < 0)) throw fail("price is invalid", 400)
  const rating = body.rating == null || body.rating === "" ? undefined : Number(body.rating)
  const lat = body.location?.lat
  const lng = body.location?.lng
  return {
    type,
    source,
    sourceId,
    name,
    image: typeof body.image === "string" && body.image.startsWith("https://") ? body.image.slice(0, 500) : "",
    locationName: String(body.address || body.location?.name || "").trim().slice(0, 300),
    latitude: Number.isFinite(Number(lat)) ? Number(lat) : undefined,
    longitude: Number.isFinite(Number(lng)) ? Number(lng) : undefined,
    rating: rating != null && rating >= 1 && rating <= 5 ? rating : undefined,
    reviewCount: Number.isFinite(Number(body.reviewCount)) ? Number(body.reviewCount) : undefined,
    price,
    currency: price == null ? undefined : String(body.currency || "").trim().slice(0, 8),
    priceLevel: typeof body.priceLevel === "string" ? body.priceLevel.slice(0, 12) : undefined,
    url: httpsUrl(body.bookingUrl || body.url),
    provider: String(body.provider || source).trim().slice(0, 40),
  }
}

export function paginateSaved(query = {}) {
  const page = Math.min(50, Math.max(1, Number(query.page) || 1))
  const limit = Math.min(20, Math.max(1, Number(query.limit) || 10))
  const type = SAVED_TYPES.includes(query.type) ? query.type : ""
  return { page, limit, type }
}

function present(doc) {
  return {
    id: String(doc._id),
    type: doc.type,
    source: doc.source,
    sourceId: doc.sourceId,
    name: doc.name,
    image: doc.image || "",
    location: {
      name: doc.locationName || "",
      lat: doc.latitude ?? null,
      lng: doc.longitude ?? null,
    },
    rating: doc.rating ?? null,
    reviewCount: doc.reviewCount ?? null,
    price: doc.price ?? null,
    currency: doc.currency || null,
    priceLevel: doc.priceLevel || null,
    bookingUrl: doc.url || null,
    provider: doc.provider || doc.source,
    createdAt: doc.createdAt,
  }
}

export async function saveDiscoveryItem(userId, body) {
  const data = normalizeSavedItem(body)
  try {
    const created = await SavedDiscovery.create({ ...data, userId })
    return { item: present(created), duplicate: false }
  } catch (err) {
    if (err?.code === 11000) {
      const existing = await SavedDiscovery.findOne({ userId, source: data.source, sourceId: data.sourceId })
      if (!existing) throw err
      return { item: present(existing), duplicate: true }
    }
    throw err
  }
}

export async function listSavedDiscovery(userId, query) {
  const { page, limit, type } = paginateSaved(query)
  const filter = { userId }
  if (type) filter.type = type
  const [rows, total] = await Promise.all([
    SavedDiscovery.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    SavedDiscovery.countDocuments(filter),
  ])
  return {
    items: rows.map(present),
    page,
    limit,
    total,
    hasMore: page * limit < total,
  }
}

export async function deleteSavedDiscovery(userId, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw fail("Invalid saved item id", 400)
  const result = await SavedDiscovery.deleteOne({ _id: id, userId })
  if (result.deletedCount === 0) throw fail("Saved item not found", 404)
  return { deleted: true }
}
