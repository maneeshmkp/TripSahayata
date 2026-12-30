import { addDiscoveryToTrip, listEditableTrips } from "../services/discovery/planDiscovery.js"
import {
  deleteSavedDiscovery,
  listSavedDiscovery,
  saveDiscoveryItem,
} from "../services/discovery/savedDiscoveryService.js"

function fail(res, err, next) {
  const status = err.statusCode || err.status
  if (status) return res.status(status).json({ success: false, message: err.message })
  return next(err)
}

export async function postPlanDiscovery(req, res, next) {
  try {
    const data = await addDiscoveryToTrip(req.user._id || req.user.id, req.params.id, req.body)
    res.status(data.duplicate ? 200 : 201).json({ success: true, data })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getEditableTrips(req, res, next) {
  try {
    const rows = await listEditableTrips(req.user._id || req.user.id)
    res.json({
      success: true,
      data: rows.map((row) => ({
        id: String(row._id),
        title: row.title,
        destination: row.destination,
        totalDays: row.totalDays,
        startDate: row.startDate || null,
      })),
    })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function postSaved(req, res, next) {
  try {
    const data = await saveDiscoveryItem(req.user._id || req.user.id, req.body)
    res.status(data.duplicate ? 200 : 201).json({ success: true, data })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getSaved(req, res, next) {
  try {
    const data = await listSavedDiscovery(req.user._id || req.user.id, req.query)
    res.json({ success: true, data })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function removeSaved(req, res, next) {
  try {
    const data = await deleteSavedDiscovery(req.user._id || req.user.id, req.params.id)
    res.json({ success: true, data })
  } catch (err) {
    fail(res, err, next)
  }
}
