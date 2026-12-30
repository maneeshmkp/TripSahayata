export function previewStatusLabel(status) {
  if (status === "applying") return "Applying changes"
  if (status === "applied") return "Changes applied"
  if (status === "cancelled") return "Changes cancelled"
  if (status === "error") return "Could not apply changes"
  return "Review proposed changes"
}

export function formatTravelEstimate(travel) {
  if (!travel?.before || !travel?.after) return null
  const before = `${travel.before.distanceKm} km · ${travel.before.travelMinutes ?? "—"} min`
  const after = `${travel.after.distanceKm} km · ${travel.after.travelMinutes ?? "—"} min`
  const saved = travel.saved?.travelMinutes
  return {
    before,
    after,
    saved: saved == null ? null : `${saved} min`,
    estimate: true,
  }
}

export function agentErrorMessage(error) {
  return error?.response?.data?.message || error?.message || "The assistant could not complete that request."
}
