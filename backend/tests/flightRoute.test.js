import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  resolveDestinationAirport,
  resolveDestinationAirportCandidates,
  resolveOriginAirport,
} from "../utils/airportResolver.js"

describe("flight airport resolution", () => {
  it("uses Bhuntar for Manali and does not turn the route into Delhi to Delhi", () => {
    assert.equal(resolveDestinationAirport("Manali"), null)
    assert.deepEqual(resolveDestinationAirportCandidates("Manali"), ["KUU"])
    assert.equal(resolveDestinationAirportCandidates("Srinagar")[0], "SXR")
    const origin = resolveOriginAirport()
    const arrivals = resolveDestinationAirportCandidates("Manali").filter((code) => code !== origin)
    assert.deepEqual(arrivals, ["KUU"])
    assert.notEqual(origin, arrivals[0])
  })
})
