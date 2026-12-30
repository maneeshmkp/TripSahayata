/**
 * Centralized Background Job Scheduler — registers all repeatable BullMQ jobs.
 * Uses BullMQ Job Schedulers (upsertJobScheduler) for idempotent registration.
 * Migrates away from legacy hash-keyed repeats / schedulers on known queues only.
 */
import { logRedis } from "../config/redis.js"
import { REPEAT_SCHEDULES, QUEUE_NAMES } from "../queues/definitions.js"
import { connection, getQueue } from "../queues/factory.js"

let started = false

const KNOWN_SCHEDULER_IDS = Object.freeze(REPEAT_SCHEDULES.map((s) => s.jobId))
const KNOWN_SCHEDULE_QUEUES = Object.freeze([...new Set(REPEAT_SCHEDULES.map((s) => s.queue))])

function knownIdsForQueue(queueName) {
  return REPEAT_SCHEDULES.filter((s) => s.queue === queueName).map((s) => s.jobId)
}

function knownJobNamesForQueue(queueName) {
  // upsertJobScheduler registers with name === queue (see registerRepeatableJobs)
  const names = new Set([queueName])
  for (const id of knownIdsForQueue(queueName)) names.add(id)
  return names
}

/** True when key/id is our stable modern Job Scheduler id (sched:…). */
export function isModernSchedulerKey(key, knownIds = KNOWN_SCHEDULER_IDS) {
  const k = String(key || "")
  if (!k) return false
  if (knownIds.includes(k)) return true
  return knownIds.some((id) => k === id || k.endsWith(`:${id}`))
}

/**
 * Legacy / hash-keyed schedule on a known REPEAT_SCHEDULES queue.
 * Old Queue.add({ repeat }) produced keys like "32c68f…" with name === queue name.
 * Those must be removed; keys exactly equal to sched:* must be preserved.
 */
export function isLegacyScheduleEntry(entry, { queueName, knownIds, knownJobNames } = {}) {
  if (!entry?.key) return false
  const key = String(entry.key)
  const ids = knownIds || KNOWN_SCHEDULER_IDS
  if (isModernSchedulerKey(key, ids)) return false

  const name = String(entry.name || "")
  const names = knownJobNames || knownJobNamesForQueue(queueName || "")
  // Scope: only entries for this app's scheduled job name on this queue
  if (names.has(name) || name === queueName) return true

  // Hash key with empty name still on a known schedule queue — treat as legacy
  // only when caller already scoped to a known schedule queue and name is empty.
  if (queueName && KNOWN_SCHEDULE_QUEUES.includes(queueName) && !name) {
    return /^[a-f0-9]{32}$/i.test(key)
  }
  return false
}

/**
 * Remove legacy hash-keyed Job Schedulers + repeatables for one known schedule queue.
 * Preserves modern sched:* registrations. Never flushes Redis or touches other queues.
 */
export async function removeLegacyDuplicateSchedules(queue, knownIds) {
  if (!queue) return 0
  const queueName = queue.name
  const ids = knownIds || knownIdsForQueue(queueName)
  const knownJobNames = knownJobNamesForQueue(queueName)
  const ctx = { queueName, knownIds: ids, knownJobNames }
  let removed = 0

  // 1) Job Schedulers API (BullMQ 5) — legacy hash keys appear here too
  if (typeof queue.getJobSchedulers === "function") {
    try {
      const schedulers = await queue.getJobSchedulers()
      for (const entry of schedulers) {
        if (!isLegacyScheduleEntry(entry, ctx)) continue
        const schedulerId = entry.key || entry.id
        if (!schedulerId) continue
        try {
          if (typeof queue.removeJobScheduler === "function") {
            await queue.removeJobScheduler(schedulerId)
          } else if (typeof queue.removeRepeatableByKey === "function") {
            await queue.removeRepeatableByKey(schedulerId)
          } else {
            continue
          }
          removed += 1
          logRedis.info("Legacy duplicate schedule removed", {
            queue: queueName,
            key: schedulerId,
            id: entry.id || null,
            name: entry.name || null,
            every: entry.every || null,
            via: "removeJobScheduler",
          })
        } catch (err) {
          logRedis.warn("Legacy schedule remove failed", {
            queue: queueName,
            key: schedulerId,
            message: err?.message,
          })
        }
      }
    } catch (err) {
      logRedis.warn("Could not list job schedulers", {
        queue: queueName,
        message: err?.message,
      })
    }
  }

  // 2) Legacy getRepeatableJobs — catch any remaining hash / repeat: keys
  if (typeof queue.getRepeatableJobs === "function") {
    try {
      const reps = await queue.getRepeatableJobs()
      for (const entry of reps) {
        if (!isLegacyScheduleEntry(entry, ctx)) continue
        try {
          await queue.removeRepeatableByKey(entry.key)
          removed += 1
          logRedis.info("Legacy duplicate schedule removed", {
            queue: queueName,
            key: entry.key,
            id: entry.id || null,
            name: entry.name || null,
            every: entry.every || null,
            via: "removeRepeatableByKey",
          })
        } catch (err) {
          logRedis.warn("Legacy schedule remove failed", {
            queue: queueName,
            key: entry.key,
            message: err?.message,
          })
        }
      }
    } catch (err) {
      logRedis.warn("Could not list legacy repeatable jobs", {
        queue: queueName,
        message: err?.message,
      })
    }
  }

  return removed
}

async function getExistingScheduler(queue, schedulerId) {
  if (!queue || typeof queue.getJobSchedulers !== "function") return null
  try {
    const list = await queue.getJobSchedulers()
    return (
      list.find(
        (s) =>
          s.id === schedulerId ||
          s.key === schedulerId ||
          String(s.key || "").endsWith(`:${schedulerId}`) ||
          String(s.name || "") === schedulerId,
      ) || null
    )
  } catch {
    return null
  }
}

async function countActiveKnownSchedulers() {
  let active = 0
  const byQueue = new Map()
  for (const sched of REPEAT_SCHEDULES) {
    if (!byQueue.has(sched.queue)) byQueue.set(sched.queue, new Set())
    byQueue.get(sched.queue).add(sched.jobId)
  }

  for (const [queueName, ids] of byQueue.entries()) {
    const q = getQueue(queueName)
    if (!q || typeof q.getJobSchedulers !== "function") continue
    try {
      const list = await q.getJobSchedulers()
      for (const s of list) {
        if (isModernSchedulerKey(s.key || s.id, [...ids])) active += 1
      }
    } catch {
      /* ignore */
    }
  }
  return active
}

/** Count leftover non-modern schedulers on known queues (should be 0 after migration). */
export async function countLegacySchedulesOnKnownQueues() {
  let legacy = 0
  for (const queueName of KNOWN_SCHEDULE_QUEUES) {
    const q = getQueue(queueName)
    if (!q) continue
    const ids = knownIdsForQueue(queueName)
    const ctx = { queueName, knownIds: ids, knownJobNames: knownJobNamesForQueue(queueName) }
    try {
      if (typeof q.getJobSchedulers === "function") {
        const list = await q.getJobSchedulers()
        legacy += list.filter((e) => isLegacyScheduleEntry(e, ctx)).length
      }
    } catch {
      /* ignore */
    }
  }
  return legacy
}

/**
 * Enroll every REPEAT_SCHEDULES entry. Idempotent via upsertJobScheduler + stable sched:* ids.
 */
export async function registerRepeatableJobs() {
  if (!connection()) {
    logRedis.info("Scheduler skipped — Redis not configured")
    return { registered: 0, skipped: 0, legacyRemoved: 0, active: 0, legacyRemaining: 0 }
  }

  const queuesTouched = new Set(REPEAT_SCHEDULES.map((s) => s.queue))
  let legacyRemoved = 0
  for (const queueName of queuesTouched) {
    const q = getQueue(queueName)
    if (!q) continue
    legacyRemoved += await removeLegacyDuplicateSchedules(q, knownIdsForQueue(queueName))
  }

  let registered = 0
  let skipped = 0
  let updated = 0

  for (const sched of REPEAT_SCHEDULES) {
    const q = getQueue(sched.queue)
    if (!q) {
      logRedis.warn("Scheduler register skipped — queue unavailable", {
        queue: sched.queue,
        jobId: sched.jobId,
      })
      continue
    }

    if (typeof q.upsertJobScheduler !== "function") {
      logRedis.error("BullMQ upsertJobScheduler unavailable — upgrade bullmq", {
        queue: sched.queue,
        jobId: sched.jobId,
      })
      continue
    }

    try {
      const existing = await getExistingScheduler(q, sched.jobId)
      await q.upsertJobScheduler(
        sched.jobId,
        { every: sched.every },
        {
          name: sched.queue,
          data: sched.data || {},
          opts: {
            removeOnComplete: { count: 50 },
            removeOnFail: { count: 30 },
          },
        },
      )

      if (existing) {
        const sameEvery = Number(existing.every) === Number(sched.every)
        if (sameEvery) {
          skipped += 1
          logRedis.info("Scheduler registration skipped because it already exists", {
            queue: sched.queue,
            jobId: sched.jobId,
            everyMs: sched.every,
            description: sched.description,
          })
        } else {
          updated += 1
          logRedis.info("Scheduler registered", {
            queue: sched.queue,
            jobId: sched.jobId,
            everyMs: sched.every,
            description: sched.description,
            action: "updated",
          })
        }
      } else {
        registered += 1
        logRedis.info("Scheduler registered", {
          queue: sched.queue,
          jobId: sched.jobId,
          everyMs: sched.every,
          description: sched.description,
          action: "created",
        })
      }
    } catch (err) {
      logRedis.warn("Repeatable job register failed", {
        queue: sched.queue,
        jobId: sched.jobId,
        message: err?.message,
      })
    }
  }

  // Second pass: remove any hash leftovers that race with upsert
  for (const queueName of queuesTouched) {
    const q = getQueue(queueName)
    if (!q) continue
    legacyRemoved += await removeLegacyDuplicateSchedules(q, knownIdsForQueue(queueName))
  }

  const active = await countActiveKnownSchedulers()
  const legacyRemaining = await countLegacySchedulesOnKnownQueues()
  started = true
  logRedis.info("Scheduler registration complete", {
    registered,
    updated,
    skipped,
    legacyRemoved,
    activeSchedules: active,
    legacyRemaining,
    expected: REPEAT_SCHEDULES.length,
  })
  return { registered, updated, skipped, legacyRemoved, active, legacyRemaining }
}

export async function listRepeatableJobs() {
  const out = []
  for (const sched of REPEAT_SCHEDULES) {
    const q = getQueue(sched.queue)
    if (!q) {
      out.push({ ...sched, active: false })
      continue
    }
    try {
      const existing = await getExistingScheduler(q, sched.jobId)
      if (existing) {
        out.push({
          ...sched,
          active: true,
          key: existing.key || existing.id || null,
          next: existing.next || null,
        })
        continue
      }
      out.push({ ...sched, active: false, key: null, next: null })
    } catch {
      out.push({ ...sched, active: false })
    }
  }
  return out
}

export async function startScheduler() {
  return registerRepeatableJobs()
}

export function isSchedulerStarted() {
  return started
}

export { REPEAT_SCHEDULES, QUEUE_NAMES, KNOWN_SCHEDULER_IDS, KNOWN_SCHEDULE_QUEUES }
