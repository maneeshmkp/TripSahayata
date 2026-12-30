/**
 * Regression: null-tenant document repair must not pay updateMany on every list
 * once complete, but must still repair rows that need it.
 * Uses injectable deps only — never Atlas / production Mongo.
 */
import { describe, it, beforeEach } from "node:test"
import assert from "node:assert/strict"
import mongoose from "mongoose"
import {
  repairNullTenantDocuments,
  invalidateNullTenantDocumentRepair,
} from "../services/documents/documentService.js"
import { RedisKeys } from "../services/redisKeys.js"

function createMemoryDocStore(seed = []) {
  const rows = seed.map((r) => ({ ...r }))

  return {
    rows,
    async findOne(filter = {}) {
      const match = rows.find((row) => {
        if (filter.userId && String(row.userId) !== String(filter.userId)) return false
        if (filter.$or) {
          const nullish = row.tenantId == null || row.tenantId === undefined
          if (!nullish) return false
        } else if (Object.prototype.hasOwnProperty.call(filter, "tenantId")) {
          if (String(row.tenantId) !== String(filter.tenantId)) return false
        }
        return true
      })
      if (!match) return null
      return {
        ...match,
        lean: async () => match,
      }
    },
    select() {
      return this
    },
    lean() {
      return this
    },
    async updateMany(filter = {}, update = {}) {
      let modifiedCount = 0
      for (const row of rows) {
        if (filter.userId && String(row.userId) !== String(filter.userId)) continue
        const nullish = row.tenantId == null || row.tenantId === undefined
        if (filter.$or && !nullish) continue
        if (update.$set?.tenantId != null) {
          row.tenantId = update.$set.tenantId
          modifiedCount += 1
        }
      }
      return { modifiedCount, acknowledged: true }
    },
  }
}

/** findOne().select().lean() chain compatible with repairNullTenantDocuments */
function wrapDocModel(store) {
  return {
    findOne(filter) {
      const result = {
        async lean() {
          const row = store.rows.find((r) => {
            if (filter.userId && String(r.userId) !== String(filter.userId)) return false
            if (filter.$or) {
              return r.tenantId == null || r.tenantId === undefined
            }
            return true
          })
          return row ? { _id: row._id } : null
        },
        select() {
          return result
        },
      }
      // Also support await findOne() without lean (not used, but safe)
      result.then = (resolve, reject) => result.lean().then(resolve, reject)
      return result
    },
    updateMany: (...args) => store.updateMany(...args),
  }
}

describe("repairNullTenantDocuments hot-path skip", () => {
  let redis
  let userId
  let tenantId

  beforeEach(() => {
    userId = new mongoose.Types.ObjectId()
    tenantId = new mongoose.Types.ObjectId()
    redis = new Map()
  })

  function redisDeps() {
    return {
      redisGet: async (key) => redis.get(key) || null,
      redisSet: async (key, value) => {
        redis.set(key, value)
      },
      redisDel: async (key) => {
        redis.delete(key)
      },
    }
  }

  it("repairs null-tenant documents then skips updateMany on the next call", async () => {
    const store = createMemoryDocStore([
      { _id: new mongoose.Types.ObjectId(), userId, tenantId: null, title: "legacy" },
    ])
    const DocModel = wrapDocModel(store)
    const deps = { TravelDocument: DocModel, ...redisDeps() }

    let updateCalls = 0
    const originalUpdate = DocModel.updateMany.bind(DocModel)
    DocModel.updateMany = async (...args) => {
      updateCalls += 1
      return originalUpdate(...args)
    }

    const first = await repairNullTenantDocuments(userId, tenantId, deps)
    assert.equal(first.skipped, false)
    assert.equal(first.repaired, 1)
    assert.equal(String(store.rows[0].tenantId), String(tenantId))
    assert.equal(updateCalls, 1)
    assert.equal(redis.get(RedisKeys.docsNullTenantRepaired(userId, tenantId)), "1")

    const second = await repairNullTenantDocuments(userId, tenantId, deps)
    assert.equal(second.skipped, true)
    assert.equal(second.repaired, 0)
    assert.equal(updateCalls, 1, "second call must not run updateMany")
  })

  it("does not mark complete when null-tenant rows still remain after update", async () => {
    const store = createMemoryDocStore([
      { _id: new mongoose.Types.ObjectId(), userId, tenantId: null, title: "a" },
    ])
    const DocModel = wrapDocModel(store)
    // Simulate a concurrent insert: after updateMany, findOne still sees a null row.
    let updates = 0
    DocModel.updateMany = async () => {
      updates += 1
      store.rows.push({ _id: new mongoose.Types.ObjectId(), userId, tenantId: null, title: "race" })
      // Leave original still null to force stillBroken
      return { modifiedCount: 0 }
    }
    const deps = { TravelDocument: DocModel, ...redisDeps() }

    const result = await repairNullTenantDocuments(userId, tenantId, deps)
    assert.equal(result.skipped, false)
    assert.equal(updates, 1)
    assert.equal(redis.has(RedisKeys.docsNullTenantRepaired(userId, tenantId)), false)
  })

  it("skips the Mongo probe entirely when the shared Redis marker is already set", async () => {
    redis.set(RedisKeys.docsNullTenantRepaired(userId, tenantId), "1")
    let findCalls = 0
    const DocModel = {
      findOne() {
        findCalls += 1
        throw new Error("findOne should not run when marker is set")
      },
      updateMany() {
        throw new Error("updateMany should not run when marker is set")
      },
    }
    const result = await repairNullTenantDocuments(userId, tenantId, {
      TravelDocument: DocModel,
      ...redisDeps(),
    })
    assert.equal(result.skipped, true)
    assert.equal(findCalls, 0)
  })

  it("re-runs repair after invalidateNullTenantDocumentRepair", async () => {
    const store = createMemoryDocStore([])
    const DocModel = wrapDocModel(store)
    const deps = { TravelDocument: DocModel, ...redisDeps() }

    await repairNullTenantDocuments(userId, tenantId, deps)
    assert.equal(redis.get(RedisKeys.docsNullTenantRepaired(userId, tenantId)), "1")

    store.rows.push({ _id: new mongoose.Types.ObjectId(), userId, tenantId: null, title: "new-null" })
    await invalidateNullTenantDocumentRepair(userId, tenantId, deps)
    assert.equal(redis.has(RedisKeys.docsNullTenantRepaired(userId, tenantId)), false)

    const again = await repairNullTenantDocuments(userId, tenantId, deps)
    assert.equal(again.skipped, false)
    assert.equal(again.repaired, 1)
    assert.equal(String(store.rows[0].tenantId), String(tenantId))
  })

  it("when Redis is absent, still repairs then avoids updateMany if nothing left", async () => {
    const store = createMemoryDocStore([
      { _id: new mongoose.Types.ObjectId(), userId, tenantId: null, title: "x" },
    ])
    const DocModel = wrapDocModel(store)
    let updateCalls = 0
    const originalUpdate = DocModel.updateMany.bind(DocModel)
    DocModel.updateMany = async (...args) => {
      updateCalls += 1
      return originalUpdate(...args)
    }

    // No redis deps → markers no-op; each call probes findOne.
    const first = await repairNullTenantDocuments(userId, tenantId, { TravelDocument: DocModel })
    assert.equal(first.repaired, 1)
    assert.equal(updateCalls, 1)

    const second = await repairNullTenantDocuments(userId, tenantId, { TravelDocument: DocModel })
    assert.equal(second.repaired, 0)
    assert.equal(updateCalls, 1, "empty probe must not call updateMany")
  })
})
