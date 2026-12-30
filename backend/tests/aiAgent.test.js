import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { compactTripContext } from "../services/aiAgent/tripContext.js"
import { bookingLock } from "../services/aiAgent/bookingGuard.js"
import { optimizeActivityOrder } from "../services/aiAgent/routeOptimizer.js"
import { parseAgentIntent, nextConversationState } from "../services/aiAgent/agentIntent.js"
import { planAgentChange } from "../services/aiAgent/agentPlanner.js"
import { signPreview, verifyPreview } from "../services/aiAgent/agentPreview.js"
import { claimPreviewNonce, resetPreviewClaims } from "../services/aiAgent/previewClaim.js"
import { assertOperations, runTravelAgent } from "../services/aiAgent/agentService.js"

const owner = "64b000000000000000000001"

function context() {
  return compactTripContext({
    itinerary: {
      _id: "64b0000000000000000000aa",
      title: "Lisbon",
      destination: "Lisbon",
      budget: { max: 1000, currency: "EUR" },
      password: "nope",
      days: [
        {
          dayNumber: 2,
          hotel: { name: "Riverside", location: "Alfama" },
          activities: [
            { _id: "a1", name: "Museum", time: "10:00", category: "sightseeing", cost: 20, latitude: 38.71, longitude: -9.14 },
            { _id: "a2", name: "Lunch", time: "13:00", category: "dining", cost: 15, latitude: 38.72, longitude: -9.13 },
            { _id: "a3", name: "Beach", time: "15:00", category: "relaxation", cost: 0, latitude: 38.76, longitude: -9.09 },
          ],
        },
      ],
    },
    bookings: [{ _id: "b1", status: "confirmed", locationName: "Museum", planLink: { activityId: "a1" } }],
    documents: [{ _id: "d1", title: "Ticket", documentType: "other", documentNumber: "SECRET" }],
  })
}

describe("travel agent", () => {
  it("builds a compact context and drops secrets", () => {
    const ctx = context()
    assert.equal(ctx.trip.destination, "Lisbon")
    assert.equal(ctx.trip.password, undefined)
    assert.equal(ctx.documents[0].documentNumber, undefined)
    assert.equal(ctx.days[0].activities.length, 3)
  })

  it("remembers the day from the previous turn", () => {
    const first = parseAgentIntent("Make day 2 more relaxed")
    const state = nextConversationState({}, first)
    const second = parseAgentIntent("Also add a restaurant", state)
    assert.equal(second.dayNumber, 2)
    assert.equal(second.mode, "mutation")
  })

  it("protects a confirmed booking and allows a planned item", () => {
    const ctx = context()
    const museum = ctx.days[0].activities[0]
    const beach = ctx.days[0].activities[2]
    assert.equal(bookingLock(museum, ctx.bookings).status, "confirmed")
    assert.equal(bookingLock(beach, ctx.bookings), null)
    const preview = planAgentChange(ctx, parseAgentIntent("Remove museums"))
    assert.equal(preview.operations.length, 0)
    assert.match(preview.note, /confirmed/)
  })

  it("previews a cheaper change only when a real price exists", () => {
    const ctx = context()
    ctx.bookings = []
    const preview = planAgentChange(ctx, parseAgentIntent("Make my trip cheaper"))
    assert.equal(preview.operations[0].activityName, "Museum")
    assert.equal(preview.preview.cost.before - preview.preview.cost.after, 20)
    ctx.days[0].activities.forEach((activity) => {
      activity.cost = 0
    })
    const missing = planAgentChange(ctx, parseAgentIntent("Make my trip cheaper"))
    assert.match(missing.error, /don't have prices/)
  })

  it("optimizes order without dropping items or moving a fixed booking", () => {
    const activities = [
      { id: "far", name: "Far", latitude: 38.8, longitude: -9.2 },
      { id: "fixed", name: "Museum", latitude: 38.71, longitude: -9.14 },
      { id: "near", name: "Near", latitude: 38.711, longitude: -9.141 },
    ]
    const result = optimizeActivityOrder(activities, { lockedIds: new Set(["fixed"]), start: { lat: 38.7, longitude: -9.14 } })
    assert.equal(result.activities.length, 3)
    assert.equal(result.activities[1].id, "fixed")
    assert.equal(result.before.traffic, false)
    const missing = optimizeActivityOrder([{ id: "x", name: "Walk" }, { id: "y", name: "Cafe" }])
    assert.deepEqual(missing.skipped, ["Walk", "Cafe"])
    assert.equal(missing.activities.length, 2)
  })

  it("rejects a preview signed for someone else and a bad operation", () => {
    const token = signPreview({ userId: owner, tripId: "t1", operations: [{ action: "remove_activity", activityId: "a1" }] })
    assert.throws(() => verifyPreview(token, "other"), (err) => err.statusCode === 403)
    assert.throws(() => assertOperations([{ action: "remove_activity", $where: "1" }]), (err) => err.statusCode === 400)
    assert.throws(() => assertOperations([{ action: "drop_database" }]), (err) => err.statusCode === 400)
  })

  it("rejects a second apply of the same preview and an invalid trip id", async () => {
    resetPreviewClaims()
    const first = await claimPreviewNonce("nonce-1", null)
    const second = await claimPreviewNonce("nonce-1", null)
    assert.equal(first.claimed, true)
    assert.equal(second.claimed, false)
    const redis = { async set() { throw new Error("redis down") } }
    const fallback = await claimPreviewNonce("nonce-2", redis)
    assert.equal(fallback.claimed, true)
    await assert.rejects(() => runTravelAgent({ userId: owner, tripId: "bad", message: "What's my itinerary?" }), (err) => err.statusCode === 400)
    await assert.rejects(() => runTravelAgent({ userId: owner, tripId: "bad", message: "the second one" }), (err) => err.statusCode === 400)
  })

  it("does not treat an unknown question as a mutation", () => {
    const intent = parseAgentIntent("Tell me a joke")
    assert.equal(intent.mode, "unknown")
  })
})
