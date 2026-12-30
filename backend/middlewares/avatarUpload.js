import multer from "multer"
import { AVATAR_MAX_BYTES, AVATAR_MIME_MESSAGE, AVATAR_SIZE_MESSAGE } from "../utils/avatarFile.js"

export const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1, fields: 2 },
})

export function handleAvatarUpload(req, res, next) {
  avatarUpload.single("file")(req, res, (err) => {
    if (!err) return next()
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ success: false, message: AVATAR_SIZE_MESSAGE })
    }
    return res.status(400).json({ success: false, message: AVATAR_MIME_MESSAGE })
  })
}
