import { afterEach, describe, it } from "node:test"
import assert from "node:assert/strict"
import Session from "../models/Session.js"
import { hotDel, hotGet, hotGetOrLoad, hotSet } from "../services/hotCache.js"
import {
  revokeAllUserSessions,
  revokeFamily,
  revokeSession,
} from "../services/sessionService.js"

const originalFind = Session.find
const originalUpdateMany = Session.updateMany
const originalUpdateOne = Session.updateOne
const cacheKeys = ["session:s1", "session:s2", "session:race"]

afterEach(() => {
  Session.find = originalFind
  Session.updateMany = originalUpdateMany
  Session.updateOne = originalUpdateOne
  for (const key of cacheKeys) hotDel(key)
})

function mockSessionRevocation(ids) {
  Session.find = () => ({
    select() {
      return this
    },
    lean: async () => ids.map((_id) => ({ _id })),
  })
  Session.updateMany = async () => ({ modifiedCount: ids.length })
}

describe("session cache invalidation", () => {
  it("invalidates session cache entries when revoking a family", async () => {
    hotSet("session:s1", { _id: "s1" }, 12_000)
    mockSessionRevocation(["s1"])

    await revokeFamily("family-1")

    assert.equal(hotGet("session:s1"), undefined)
  })

  it("invalidates session cache entries when revoking all user sessions", async () => {
    hotSet("session:s2", { _id: "s2" }, 12_000)
    mockSessionRevocation(["s2"])

    assert.equal(await revokeAllUserSessions("user-1"), 1)
    assert.equal(hotGet("session:s2"), undefined)
  })

  it("invalidates an individual session after its database revocation", async () => {
    let revoked = false
    hotSet("session:s1", { _id: "s1" }, 12_000)
    Session.updateOne = async () => {
      revoked = true
    }

    await revokeSession("s1")

    assert.equal(revoked, true)
    assert.equal(hotGet("session:s1"), undefined)
  })

  it("prevents an in-flight read from repopulating an invalidated cache entry", async () => {
    let resolveRead
    const oldRead = hotGetOrLoad(
      "session:race",
      12_000,
      () => new Promise((resolve) => {
        resolveRead = resolve
      }),
    )
    await Promise.resolve()
    hotDel("session:race")

    await hotGetOrLoad("session:race", 12_000, async () => ({ _id: "fresh" }))
    resolveRead({ _id: "stale" })
    await oldRead

    assert.deepEqual(hotGet("session:race"), { _id: "fresh" })
  })
})
