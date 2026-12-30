import cron from "node-cron"
import { processDocumentImportPurgeJob } from "../jobs/documentImportPurgeJob.js"

let scheduledTask = null
let isRunning = false

/**
 * Fallback when BullMQ/Redis is unavailable — purge expired import staging periodically.
 * Mirrors documentTrashPurgeScheduler for parity with the legacy in-process path.
 */
export function startDocumentImportPurgeScheduler() {
  if (scheduledTask) return scheduledTask

  // Every 30 minutes (aligned with sched:document-import-purge everyMs).
  scheduledTask = cron.schedule(
    "*/30 * * * *",
    async () => {
      if (isRunning) return
      isRunning = true
      try {
        await processDocumentImportPurgeJob()
      } catch (err) {
        console.error("Document import staging purge scheduler error:", err?.message || err)
      } finally {
        isRunning = false
      }
    },
    { scheduled: true },
  )

  console.log("Document import staging purge scheduler: started (every 30 minutes)")
  return scheduledTask
}

export function stopDocumentImportPurgeScheduler() {
  if (scheduledTask) {
    scheduledTask.stop()
    scheduledTask = null
  }
}
