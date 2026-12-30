import cron from "node-cron"
import { processDocumentTrashPurgeJob } from "../jobs/documentTrashPurgeJob.js"

let scheduledTask = null
let isRunning = false

/**
 * Fallback when BullMQ/Redis is unavailable — purge expired trash once daily.
 */
export function startDocumentTrashPurgeScheduler() {
  if (scheduledTask) return scheduledTask

  scheduledTask = cron.schedule(
    "15 3 * * *",
    async () => {
      if (isRunning) return
      isRunning = true
      try {
        await processDocumentTrashPurgeJob()
      } catch (err) {
        console.error("Document trash purge scheduler error:", err?.message || err)
      } finally {
        isRunning = false
      }
    },
    { scheduled: true },
  )

  console.log("Document trash purge scheduler: started (daily 03:15)")
  return scheduledTask
}

export function stopDocumentTrashPurgeScheduler() {
  if (scheduledTask) {
    scheduledTask.stop()
    scheduledTask = null
  }
}
