import { purgeExpiredDocumentImports } from "../services/documents/documentImportService.js"
import logger from "../logger/index.js"

/**
 * Purge expired pending document-import staging files.
 * Safe to run repeatedly; skips keys still referenced by TravelDocument.
 */
export async function processDocumentImportPurgeJob() {
  try {
    const result = await purgeExpiredDocumentImports({ limit: 50 })
    if (result.failed > 0) {
      logger.warn("Document import staging purge completed with failures", {
        scanned: result.scanned,
        purged: result.purged,
        skippedInUse: result.skippedInUse,
        failed: result.failed,
        // errors include only intent ids + messages — no storage keys or file content
        errorCount: result.errors?.length || 0,
      })
    } else if (result.purged > 0 || result.skippedInUse > 0) {
      logger.info("Document import staging purge completed", {
        scanned: result.scanned,
        purged: result.purged,
        skippedInUse: result.skippedInUse,
        failed: result.failed,
      })
    }
    return result
  } catch (err) {
    logger.error("Document import staging purge job failed", { message: err?.message })
    throw err
  }
}
