import { getPlaceExperience, getPlaceSummary } from "../../services/places/placeExperienceService.js"

function send(res, data) {
  res.status(200).json({ success: true, ...data })
}

function fail(res, err, next) {
  const status = err.statusCode || err.status
  if (status) return res.status(status).json({ success: false, message: err.message })
  return next(err)
}

export async function getAttraction(req, res, next) {
  try {
    send(res, {
      data: await getPlaceExperience({
        slug: req.params.slug,
        id: req.query.id,
        q: req.query.q,
        hl: req.query.hl,
      }),
    })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getAttractionSummary(req, res, next) {
  try {
    send(res, {
      data: await getPlaceSummary({
        slug: req.params.slug,
        id: req.query.id,
        q: req.query.q,
        hl: req.query.hl,
        language: req.query.language,
      }),
    })
  } catch (err) {
    fail(res, err, next)
  }
}
