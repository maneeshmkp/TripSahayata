import { canEditItinerary } from "../../utils/itineraryAccess.js"
import { canViewItineraryInBrowse } from "../../utils/itineraryVisibility.js"

function ownerRef(itinerary) {
  return itinerary?.ownerId?._id || itinerary?.ownerId || null
}

/**
 * Add a personal memory when the viewer can edit the trip, or when the trip
 * is an unowned catalog trip they are allowed to view. A same-tenant viewer
 * cannot attach photos to someone else's owned trip.
 */
export function canAddMemory(itinerary, user, tenantId = null) {
  const userId = user?._id || user?.id
  if (!itinerary || !userId) return false
  if (canEditItinerary(itinerary, userId)) return true
  if (ownerRef(itinerary)) return false
  return canViewItineraryInBrowse(itinerary, user, tenantId)
}

/** Owners and collaborators see every memory on the trip. Everyone else sees only their own. */
export function memoryListFilter(itinerary, userId) {
  if (canEditItinerary(itinerary, userId)) return {}
  return { ownerId: userId }
}

export function canManageMemory(memory, itinerary, userId) {
  if (!memory || !userId) return false
  if (String(memory.ownerId) === String(userId)) return true
  return canEditItinerary(itinerary, userId)
}
