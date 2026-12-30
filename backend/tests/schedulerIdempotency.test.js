/**
 * Focused tests for scheduler idempotency + legacy hash-key migration (no Redis required).
 * Run: node --test tests/schedulerIdempotency.test.js
 */
import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  removeLegacyDuplicateSchedules,
  isLegacyScheduleEntry,
  isModernSchedulerKey,
  KNOWN_SCHEDULER_IDS,
} from "../scheduler/index.js"

function createMockQueue(queueName, { schedulers = [], repeatables = [] } = {}) {
  let schedList = [...schedulers]
  let repList = [...repeatables]
  const removedSchedulers = []
  const removedRepeatables = []
  return {
    name: queueName,
    async getJobSchedulers() {
      return [...schedList]
    },
    async getRepeatableJobs() {
      return [...repList]
    },
    async removeJobScheduler(key) {
      removedSchedulers.push(key)
      schedList = schedList.filter((s) => (s.key || s.id) !== key)
      repList = repList.filter((r) => r.key !== key)
    },
    async removeRepeatableByKey(key) {
      removedRepeatables.push(key)
      repList = repList.filter((r) => r.key !== key)
      schedList = schedList.filter((s) => (s.key || s.id) !== key)
    },
    _removedSchedulers: removedSchedulers,
    _removedRepeatables: removedRepeatables,
  }
}

describe("isModernSchedulerKey", () => {
  it("recognizes stable sched:* ids", () => {
    assert.equal(isModernSchedulerKey("sched:flight-status"), true)
    assert.equal(isModernSchedulerKey("32c68f7903b9f870cede64d2c22ae4d1"), false)
    assert.equal(isModernSchedulerKey("a67687cf9cf236118e132aa2ccc21937"), false)
  })
})

describe("isLegacyScheduleEntry", () => {
  const ctx = {
    queueName: "flight-status-refresh",
    knownIds: ["sched:flight-status"],
    knownJobNames: new Set(["flight-status-refresh", "sched:flight-status"]),
  }

  it("treats hash-keyed same-name entries as legacy", () => {
    assert.equal(
      isLegacyScheduleEntry(
        { key: "32c68f7903b9f870cede64d2c22ae4d1", name: "flight-status-refresh", every: 300000 },
        ctx,
      ),
      true,
    )
    assert.equal(
      isLegacyScheduleEntry(
        { key: "a67687cf9cf236118e132aa2ccc21937", name: "flight-status-refresh", every: 300000 },
        ctx,
      ),
      true,
    )
  })

  it("preserves modern Job Scheduler key sched:*", () => {
    assert.equal(
      isLegacyScheduleEntry(
        { key: "sched:flight-status", name: "flight-status-refresh", every: 300000 },
        ctx,
      ),
      false,
    )
  })

  it("does not flag unrelated job names", () => {
    assert.equal(
      isLegacyScheduleEntry({ key: "abcdef0123456789abcdef0123456789", name: "custom-user-job", every: 1000 }, ctx),
      false,
    )
  })
})

describe("removeLegacyDuplicateSchedules", () => {
  it("removes hash-keyed duplicates and preserves sched:*", async () => {
    const q = createMockQueue("flight-status-refresh", {
      schedulers: [
        { key: "32c68f7903b9f870cede64d2c22ae4d1", name: "flight-status-refresh", every: 300000 },
        { key: "a67687cf9cf236118e132aa2ccc21937", name: "flight-status-refresh", every: 300000 },
        { key: "sched:flight-status", name: "flight-status-refresh", every: 300000 },
      ],
      repeatables: [
        { key: "32c68f7903b9f870cede64d2c22ae4d1", name: "flight-status-refresh", every: "300000" },
        { key: "a67687cf9cf236118e132aa2ccc21937", name: "flight-status-refresh", every: "300000" },
        { key: "sched:flight-status", name: "flight-status-refresh", every: "300000" },
      ],
    })

    const removed = await removeLegacyDuplicateSchedules(q, ["sched:flight-status"])
    assert.equal(removed, 2)
    assert.deepEqual(q._removedSchedulers.sort(), [
      "32c68f7903b9f870cede64d2c22ae4d1",
      "a67687cf9cf236118e132aa2ccc21937",
    ].sort())

    const leftSched = await q.getJobSchedulers()
    assert.equal(leftSched.length, 1)
    assert.equal(leftSched[0].key, "sched:flight-status")

    const leftRep = await q.getRepeatableJobs()
    assert.equal(leftRep.length, 1)
    assert.equal(leftRep[0].key, "sched:flight-status")
  })

  it("removes only legacy on weather-refresh and leaves modern", async () => {
    const q = createMockQueue("weather-refresh", {
      schedulers: [
        { key: "fd89ed893fa00e78b83ed0e6a7bc34c1", name: "weather-refresh", every: 600000 },
        { key: "d88583dc604c16be74bd90ff2969c0d0", name: "weather-refresh", every: 600000 },
        { key: "sched:weather-refresh", name: "weather-refresh", every: 600000 },
      ],
    })
    const removed = await removeLegacyDuplicateSchedules(q, ["sched:weather-refresh"])
    assert.equal(removed, 2)
    const left = await q.getJobSchedulers()
    assert.equal(left.length, 1)
    assert.equal(left[0].key, "sched:weather-refresh")
  })

  it("is a no-op when only modern scheduler exists (restart idempotency)", async () => {
    const q = createMockQueue("flight-status-refresh", {
      schedulers: [{ key: "sched:flight-status", name: "flight-status-refresh", every: 300000 }],
      repeatables: [{ key: "sched:flight-status", name: "flight-status-refresh", every: "300000" }],
    })
    const removed = await removeLegacyDuplicateSchedules(q, ["sched:flight-status"])
    assert.equal(removed, 0)
    assert.equal(q._removedSchedulers.length, 0)
    assert.equal((await q.getJobSchedulers()).length, 1)
  })

  it("exports stable known scheduler ids", () => {
    assert.ok(KNOWN_SCHEDULER_IDS.includes("sched:flight-status"))
    assert.ok(KNOWN_SCHEDULER_IDS.includes("sched:weather-refresh"))
    assert.ok(KNOWN_SCHEDULER_IDS.includes("sched:document-trash-purge"))
    assert.ok(KNOWN_SCHEDULER_IDS.includes("sched:document-import-purge"))
    assert.ok(KNOWN_SCHEDULER_IDS.includes("sched:premium-lifecycle"))
    assert.equal(new Set(KNOWN_SCHEDULER_IDS).size, KNOWN_SCHEDULER_IDS.length)
    assert.equal(KNOWN_SCHEDULER_IDS.length, 13)
  })
})
