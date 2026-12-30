import test from "node:test"
import assert from "node:assert/strict"
import mongoose from "mongoose"
import {
  assessUploadedObject,
  memoryObjectKey,
  orphanDecision,
  validateIntentMetadata,
} from "../services/memories/memoryUploadRules.js"

const tripId = new mongoose.Types.ObjectId().toString()
const memoryId = new mongoose.Types.ObjectId().toString()

test("object keys are server-built and reject traversal", () => {
  assert.equal(memoryObjectKey(tripId, memoryId, "original"), `trip-memories/${tripId}/${memoryId}/original`)
  assert.equal(memoryObjectKey(tripId, memoryId, "thumbnail"), `trip-memories/${tripId}/${memoryId}/thumbnail.jpg`)
  assert.throws(() => memoryObjectKey("../etc", memoryId, "original"))
  assert.throws(() => memoryObjectKey(tripId, memoryId, "../original"))
})

test("upload intent metadata rejects bad type, size, name, and id", () => {
  const ok = validateIntentMetadata({
    filename: "barcelona.jpg",
    contentType: "image/jpeg",
    size: 1024,
    clientRequestId: "memupload01",
  })
  assert.equal(ok.ok, true)
  assert.equal(validateIntentMetadata({ filename: "../x.jpg", contentType: "image/jpeg", size: 10, clientRequestId: "memupload01" }).ok, false)
  assert.equal(validateIntentMetadata({ filename: "a.jpg", contentType: "image/heic", size: 10, clientRequestId: "memupload01" }).ok, false)
  assert.equal(validateIntentMetadata({ filename: "a.jpg", contentType: "image/jpeg", size: 9 * 1024 * 1024, clientRequestId: "memupload01" }).ok, false)
  assert.equal(validateIntentMetadata({ filename: "a.jpg", contentType: "image/jpeg", size: 10, clientRequestId: "bad id" }).ok, false)
  assert.equal(validateIntentMetadata({ filename: { $gt: "" }, contentType: "image/jpeg", size: 10, clientRequestId: "memupload01" }).ok, false)
})

test("confirmation requires the object, the declared size, and the file signature", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88])
  assert.equal(
    assessUploadedObject({ declaredMime: "image/jpeg", declaredSize: 12, actualSize: null, headerMime: "image/jpeg", prefix: jpeg }).category,
    "missing_object",
  )
  assert.equal(
    assessUploadedObject({ declaredMime: "image/jpeg", declaredSize: 12, actualSize: 11, headerMime: "image/jpeg", prefix: jpeg }).category,
    "size_mismatch",
  )
  assert.equal(
    assessUploadedObject({ declaredMime: "image/png", declaredSize: 12, actualSize: 12, headerMime: "image/png", prefix: jpeg }).category,
    "signature_mismatch",
  )
  assert.equal(
    assessUploadedObject({ declaredMime: "image/jpeg", declaredSize: 12, actualSize: 12, headerMime: "image/jpeg", prefix: jpeg }).ok,
    true,
  )
})

test("orphan cleanup deletes only an expired unconfirmed upload", () => {
  const now = Date.now()
  assert.equal(orphanDecision({ status: "pending", expiresAt: now - 1000, now, memoryExists: false }), "delete")
  assert.equal(orphanDecision({ status: "pending", expiresAt: now - 1000, now, memoryExists: true }), "keep")
  assert.equal(orphanDecision({ status: "pending", expiresAt: now + 1000, now, memoryExists: false }), "keep")
  assert.equal(orphanDecision({ status: "completed", expiresAt: now - 1000, now, memoryExists: false }), "keep")
})
