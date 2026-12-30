import { createMemory, listMemories, updateMemory, deleteMemory, createUploadIntent, completeUpload } from "../../services/memories/memoryService.js"

function sendError(res, err, next) {
  const status = err.statusCode || err.status
  if (status) return res.status(status).json({ success: false, message: err.message })
  return next(err)
}

export async function postUploadIntent(req, res, next) {
  try {
    const data = await createUploadIntent(req.user, req.params.id, req.body || {})
    res.status(200).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}

export async function postUploadComplete(req, res, next) {
  try {
    const data = await completeUpload(req.user, req.params.id, req.body || {})
    res.status(201).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}

export async function postMemory(req, res, next) {
  try {
    const data = await createMemory(req.user, req.params.id, {
      file: req.file,
      caption: req.body?.caption,
      dayId: req.body?.dayId,
      activityId: req.body?.activityId,
      takenAt: req.body?.takenAt,
      clientToken: req.body?.clientToken,
    })
    res.status(201).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}

export async function getMemories(req, res, next) {
  try {
    const data = await listMemories(req.user, req.params.id, {
      limit: req.query.limit,
      cursor: req.query.cursor,
    })
    res.status(200).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}

export async function patchMemory(req, res, next) {
  try {
    const data = await updateMemory(req.user, req.params.id, req.params.memoryId, req.body || {})
    res.status(200).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}

export async function removeMemory(req, res, next) {
  try {
    await deleteMemory(req.user, req.params.id, req.params.memoryId)
    res.status(200).json({ success: true })
  } catch (err) {
    sendError(res, err, next)
  }
}
