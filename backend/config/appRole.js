/**
 * Process role for API vs background-worker isolation (Phase 2).
 *
 * APP_ROLE unset | all | combined  → full process (backward compatible)
 * APP_ROLE=api                     → HTTP + Socket.IO only (no BullMQ workers/schedulers)
 * APP_ROLE=worker                  → BullMQ workers + schedulers/pollers (no Socket.IO)
 */
export function resolveAppRole(raw = process.env.APP_ROLE) {
  const value = String(raw || "")
    .trim()
    .toLowerCase()
  if (!value || value === "all" || value === "combined" || value === "default") {
    return "all"
  }
  if (value === "api") return "api"
  if (value === "worker" || value === "jobs" || value === "background") {
    return "worker"
  }
  return "all"
}

export function shouldRunApiSurface(role = resolveAppRole()) {
  return role === "all" || role === "api"
}

export function shouldRunBackgroundJobs(role = resolveAppRole()) {
  return role === "all" || role === "worker"
}
