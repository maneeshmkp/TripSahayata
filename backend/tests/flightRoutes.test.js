import { describe, it, before, after } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import express from "express"
import flightTrackingRoutes from "../routes/flightTracking.js"
import availabilityRoutes from "../routes/availabilityRoutes.js"
import {
  describeFlightSearchChain,
  resolveAvailabilityFailure,
} from "../services/availabilityService.js"
import { closeRedis } from "../config/redis.js"

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server))
  })
}

function getJson(server, path) {
  const { port } = server.address()
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port, path }, (res) => {
      let body = ""
      res.on("data", (chunk) => {
        body += chunk
      })
      res.on("end", () => {
        resolve({ status: res.statusCode, body: body ? JSON.parse(body) : {} })
      })
    })
    req.on("error", reject)
  })
}

describe("public flight search routing", () => {
  let server

  before(async () => {
    const app = express()
    app.use("/flights", flightTrackingRoutes)
    app.use("/", availabilityRoutes)
    server = await listen(app)
  })

  after(async () => {
    if (server) {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
    }
    await closeRedis()
  })

  it("sends GET /flights to availability search", async () => {
    const res = await getJson(server, "/flights")
    assert.equal(res.status, 400)
    assert.match(res.body.message, /destination/i)
  })

  it("keeps flight tracking authenticated", async () => {
    const history = await getJson(server, "/flights/history")
    assert.equal(history.status, 401)
    const status = await getJson(server, "/flights/status/AI101")
    assert.equal(status.status, 401)
  })
})

describe("flight provider fallback", () => {
  it("describes the configured search chain", () => {
    const chain = describeFlightSearchChain()
    assert.ok(Array.isArray(chain))
    assert.ok(chain.length >= 1)
    assert.ok(["serpapi", "amadeus", "unconfigured"].includes(chain[0]))
  })

  it("returns an empty live result when the provider has no matches", () => {
    const err = new Error("No results")
    err.code = "SERPAPI_NO_RESULTS"
    const resolved = resolveAvailabilityFailure(err, [{ id: "should-not-appear" }])
    assert.equal(resolved.thrown, false)
    assert.equal(resolved.demo, false)
    assert.deepEqual(resolved.data, [])
  })

  it("does not fabricate inventory when a provider fails, even if the old mock flag is set", () => {
    const previous = process.env.ALLOW_MOCK_AVAILABILITY
    process.env.ALLOW_MOCK_AVAILABILITY = "true"
    const blocked = resolveAvailabilityFailure(new Error("upstream down"), [{ id: "fake" }])
    assert.equal(blocked.thrown, true)
    if (previous == null) delete process.env.ALLOW_MOCK_AVAILABILITY
    else process.env.ALLOW_MOCK_AVAILABILITY = previous
  })
})
