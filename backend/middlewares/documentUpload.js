import multer from "multer"
import { ALLOWED_MIME_TYPES, MAX_DOCUMENT_BYTES } from "../constants/documentTypes.js"

const storage = multer.memoryStorage()
const ALLOWED = new Set(ALLOWED_MIME_TYPES)

export const documentUpload = multer({
  storage,
  limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 },
  fileFilter(req, file, cb) {
    const mime = String(file?.mimetype || "").toLowerCase().trim()
    if (!ALLOWED.has(mime)) {
      return cb(new Error(`MIME type not allowed: ${mime || "unknown"}`))
    }
    cb(null, true)
  },
})
