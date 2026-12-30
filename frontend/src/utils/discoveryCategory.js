export const KIND_RESULT_TYPES = {
  destinations: ["destination"],
  hotels: ["hotel"],
  activities: ["activity"],
  restaurants: ["restaurant"],
  attractions: ["attraction"],
  flights: ["flight"],
}

export function itemsForKind(items, kind) {
  const allowed = new Set(KIND_RESULT_TYPES[kind] || [])
  return (Array.isArray(items) ? items : []).filter((item) => allowed.has(item?.type))
}

/** A response may update the screen only when it is still the active search. */
export function applyDiscoveryResponse(panels, { responseKey, activeKey, data }) {
  if (!responseKey || responseKey !== activeKey) return panels
  return { ...(panels || {}), [responseKey]: data }
}
