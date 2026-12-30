import {
  getDestinationSummary,
  listDiscoveryProviders,
  searchActivities,
  searchDestinations,
  searchFlights,
  searchHotels,
  searchPlaces,
} from "../services/discovery/discoveryService.js"

function send(res, data) {
  res.status(200).json({ success: true, ...data })
}

function fail(res, err, next) {
  const status = err.statusCode || err.status
  if (status) return res.status(status).json({ success: false, message: err.message })
  return next(err)
}

export async function getProviders(req, res, next) {
  try {
    send(res, { data: listDiscoveryProviders() })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getDestinations(req, res, next) {
  try {
    send(res, { data: await searchDestinations(req.query) })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getSummary(req, res, next) {
  try {
    send(res, { data: await getDestinationSummary(req.params.name) })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getHotels(req, res, next) {
  try {
    send(res, { data: await searchHotels({ ...req.query, q: req.params.name }) })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getActivities(req, res, next) {
  try {
    send(res, { data: await searchActivities({ ...req.query, q: req.params.name }) })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getPlaces(req, res, next) {
  try {
    const type = req.params.kind === "restaurants" ? "restaurant" : "attraction"
    send(res, { data: await searchPlaces({ ...req.query, q: req.params.name }, type) })
  } catch (err) {
    fail(res, err, next)
  }
}

export async function getFlights(req, res, next) {
  try {
    send(res, { data: await searchFlights({ ...req.query, q: req.params.name }) })
  } catch (err) {
    fail(res, err, next)
  }
}
