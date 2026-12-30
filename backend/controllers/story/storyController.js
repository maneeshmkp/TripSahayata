import { generateTripStory, readTripStory, updateTripStory } from "../../services/story/tripStoryService.js"

function sendError(res, err, next) {
  const status = err.statusCode || err.status
  if (status) return res.status(status).json({ success: false, message: err.message })
  return next(err)
}

export async function getStory(req, res, next) {
  try {
    const data = await readTripStory(req.user, req.params.id)
    res.status(200).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}

export async function postStory(req, res, next) {
  try {
    const data = await generateTripStory(req.user, req.params.id)
    res.status(200).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}

export async function patchStory(req, res, next) {
  try {
    const data = await updateTripStory(req.user, req.params.id, req.body || {})
    res.status(200).json({ success: true, data })
  } catch (err) {
    sendError(res, err, next)
  }
}
