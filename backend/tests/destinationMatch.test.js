import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { destinationMatchesQuery } from "../services/discovery/destinationMatch.js"

describe("destination search matching", () => {
  it("keeps a single city and rejects a combined Jammu, Katra, and Srinagar label", () => {
    assert.equal(destinationMatchesQuery("Srinagar, Kashmir, India", "Srinagar"), true)
    assert.equal(destinationMatchesQuery("Jammu, Katra, Srinagar, Kashmir, India", "Srinagar"), false)
    assert.equal(destinationMatchesQuery("Jammu, Katra, Srinagar, Kashmir, India", "Katra"), false)
    assert.equal(destinationMatchesQuery("Jammu, Katra, Srinagar, Kashmir, India", "Jammu"), false)
    assert.equal(destinationMatchesQuery("Manali, Himachal Pradesh", "Manali"), true)
    assert.equal(destinationMatchesQuery("Manali, Himachal Pradesh", "Srinagar"), false)
  })
})
