export function findTimeConflict(activities, time) {
  const needle = String(time || "").trim()
  if (!needle) return null
  const match = (activities || []).find((row) => row && typeof row === "object" && String(row.time || "").trim() === needle)
  if (!match) return null
  return { name: match.name || "another stop", time: needle }
}
