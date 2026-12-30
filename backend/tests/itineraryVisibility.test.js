import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { canViewItineraryInBrowse, withBrowseItineraryScope } from "../utils/itineraryVisibility.js"
import { getTenantContext } from "../utils/tenantScope.js"

describe("browse itinerary visibility", () => {
  it("allows a system catalog trip that has no owner", () => {
    const trip = { createdBy: "System", ownerId: null, tenantId: null, isRecommended: false }
    assert.equal(canViewItineraryInBrowse(trip, { _id: "69d482f870d9c337708bf9b0" }, "6a571e92c438de9680d23dfe"), true)
  })

  it("keeps the browse bypass active until a returned query executes", async () => {
    let duringExec = null
    const query = {
      then(resolve) {
        duringExec = getTenantContext()
        resolve("loaded")
      },
    }
    const result = await withBrowseItineraryScope(null, () => query)
    assert.equal(result, "loaded")
    assert.equal(duringExec?.bypass, true)
    assert.equal(duringExec?.tenantId, null)
  })

  it("still hides another user's private trip", () => {
    const trip = {
      createdBy: "User",
      ownerId: "64b000000000000000000099",
      tenantId: "64b000000000000000000088",
      isRecommended: false,
      collaborators: [],
    }
    assert.equal(canViewItineraryInBrowse(trip, { _id: "69d482f870d9c337708bf9b0" }, "6a571e92c438de9680d23dfe"), false)
  })
})
