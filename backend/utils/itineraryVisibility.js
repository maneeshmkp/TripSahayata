/**
 * Visibility rules for browse/catalog itineraries under multi-tenancy.
 *
 * Platform seed trips (`createdBy: "System"` with no private owner) often have
 * tenantId=null and were hidden after tenantScopePlugin started injecting
 * tenantId filters. Browse must show the community catalog + the caller's
 * tenant / owned / collaborated trips — not other users' private or E2E rows.
 */
import mongoose from "mongoose"
import Itinerary from "../models/Itinerary.js"
import { canEditItinerary } from "./itineraryAccess.js"
import { getTenantContext, runWithTenantContext } from "./tenantScope.js"

/**
 * @param {{ _id?: unknown, id?: unknown }} [user]
 * @param {string|import("mongoose").Types.ObjectId|null} [tenantId]
 */
export function browseItineraryVisibilityFilter(user, tenantId = null) {
  const ctxTenant = tenantId ?? getTenantContext()?.tenantId ?? null
  const uid = user?._id || user?.id || null
  const ors = [
    // Seeded / platform catalog (shared) — exclude owned test/E2E rows
    {
      createdBy: "System",
      $or: [{ ownerId: null }, { ownerId: { $exists: false } }],
    },
    { isRecommended: true },
  ]

  if (ctxTenant && mongoose.isValidObjectId(String(ctxTenant))) {
    ors.push({ tenantId: new mongoose.Types.ObjectId(String(ctxTenant)) })
  }
  if (uid && mongoose.isValidObjectId(String(uid))) {
    const oid = new mongoose.Types.ObjectId(String(uid))
    ors.push({ ownerId: oid })
    ors.push({ "collaborators.userId": oid })
  }

  return { $or: ors }
}

/**
 * Run a mongoose query/callback without tenant ALS injection.
 * The callback result is awaited inside the bypass context. A query returned
 * from a synchronous callback otherwise executes after the context has exited,
 * and the tenant plugin hides catalog trips whose tenantId is null.
 */
export function withBrowseItineraryScope(_user, fn) {
  return runWithTenantContext({ bypass: true, tenantId: null }, async () => await fn())
}

/**
 * Same document lookup the itinerary page uses: findById inside the browse
 * bypass, so catalog trips with tenantId null are not hidden by the caller's tenant.
 * `configure` may add select/populate. It must return the query.
 */
export async function findItineraryDocument(id, configure) {
  const raw = String(id ?? "").trim()
  if (!mongoose.Types.ObjectId.isValid(raw)) return { status: "invalid" }
  const itinerary = await withBrowseItineraryScope(null, async () => {
    const query = Itinerary.findById(raw)
    return configure ? configure(query) : query
  })
  if (!itinerary) return { status: "missing" }
  return { status: "found", itinerary }
}

/**
 * Agent access for a document already loaded by findItineraryDocument.
 * Missing stays 404. Another user's private trip is 403. A viewable catalog
 * trip is readable. Editing still requires ownership or collaboration.
 */
export function resolveAgentTripAccess(found, user, tenantId = null) {
  if (!found || found.status === "missing") return { statusCode: 404, message: "Trip not found" }
  if (found.status === "invalid") return { statusCode: 400, message: "Invalid trip id" }
  const viewer = user?._id || user?.id ? user : { _id: user }
  if (!canViewItineraryInBrowse(found.itinerary, viewer, tenantId)) {
    return { statusCode: 403, message: "Not authorized for this trip" }
  }
  const userId = viewer._id || viewer.id
  return {
    statusCode: 200,
    access: canEditItinerary(found.itinerary, userId) ? "edit" : "view",
    itinerary: found.itinerary,
  }
}

/**
 * Whether a loaded itinerary (lean or doc) is readable by this user in browse scope.
 */
export function canViewItineraryInBrowse(itinerary, user, tenantId = null) {
  if (!itinerary) return false
  if (itinerary.isRecommended === true) return true
  const ownerRef = itinerary.ownerId?._id || itinerary.ownerId
  const hasOwner = Boolean(ownerRef)
  if (itinerary.createdBy === "System" && !hasOwner) return true
  const ctxTenant = tenantId ?? getTenantContext()?.tenantId ?? null
  if (ctxTenant && itinerary.tenantId && String(itinerary.tenantId) === String(ctxTenant)) {
    return true
  }
  const uid = user?._id || user?.id
  if (uid && ownerRef && String(ownerRef) === String(uid)) return true
  const collabs = itinerary.collaborators || []
  if (uid && collabs.some((c) => String(c.userId?._id || c.userId) === String(uid))) {
    return true
  }
  return false
}
