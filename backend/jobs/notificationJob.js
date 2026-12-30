export async function processNotificationJob(job) {
  if (job.data?.task === "booking-calendar-sync") {
    const { syncTripCalendarsForUser } = await import("../services/calendar/calendarSyncService.js")
    const { recordBookingMetric } = await import("../services/monitoring/metricsStore.js")
    try {
      const results = await syncTripCalendarsForUser(job.data.userId, job.data.tripId)
      const failed = (results || []).filter((row) => row && row.success === false)
      recordBookingMetric(failed.length ? "calendarFail" : "calendarOk")
      return { calendar: failed.length ? "provider_unavailable" : "synced" }
    } catch (err) {
      recordBookingMetric("calendarFail")
      return { calendar: "failed", message: err?.message || "calendar sync failed" }
    }
  }
  const { createNotification } = await import("../services/notifications/notificationService.js")
  if (job.data?.skipCreate) return { skipped: true }
  await createNotification(job.data || {})
  return { created: true }
}
