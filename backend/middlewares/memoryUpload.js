import multer from "multer"
import { MAX_MEMORY_BYTES, MEMORY_MIME_TYPES } from "../constants/memories.js"

const storage = multer.memoryStorage()

export const memoryUpload = multer({
  storage,
  limits: { fileSize: MAX_MEMORY_BYTES, files: 1 },
  fileFilter(req, file, cb) {
    if (!MEMORY_MIME_TYPES.includes(file.mimetype)) {
      const err = new Error("Use a JPEG, PNG, or WebP photo.")
      err.code = "UNSUPPORTED_TYPE"
      return cb(err)
    }
    cb(null, true)
  },
})

export function handleMemoryUpload(req, res, next) {
  memoryUpload.single("photo")(req, res, (err) => {
    if (!err) return next()
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ success: false, message: "Photos must be 8 MB or smaller." })
    }
    return res.status(400).json({ success: false, message: "Use a JPEG, PNG, or WebP photo." })
  })
}
