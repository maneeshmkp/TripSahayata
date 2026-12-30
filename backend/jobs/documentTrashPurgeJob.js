import { purgeExpiredTrashedDocuments } from "../services/documents/documentService.js"
import logger from "../logger/index.js"

/**
 * Daily (or on-demand) purge of documents that have been in trash ≥ 30 days.
 */
export async function processDocumentTrashPurgeJob() {
  try {
    const result = await purgeExpiredTrashedDocuments({ limit: 100 })
    if (result.failed > 0) {
      logger.warn("Document trash purge completed with failures", result)
    } else if (result.purged > 0) {
      logger.info("Document trash purge completed", result)
    }
    return result
  } catch (err) {
    logger.error("Document trash purge job failed", { message: err?.message })
    throw err
  }
}
