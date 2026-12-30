import test from "node:test"
import assert from "node:assert/strict"
import { canAddMemory, canManageMemory, memoryListFilter } from "../services/memories/memoryAccess.js"
import { detectImageType, validateMemoryImage } from "../services/memories/imageType.js"

const owner = "507f1f77bcf86cd799439011"
const other = "507f1f77bcf86cd799439012"

test("edit access can add memories; another user cannot add to an owned trip", () => {
  const owned = { ownerId: owner, collaborators: [{ userId: other }] }
  assert.equal(canAddMemory(owned, { id: owner }), true)
  assert.equal(canAddMemory(owned, { id: other }), true)
  assert.equal(canAddMemory(owned, { id: "507f1f77bcf86cd799439099" }), false)
})

test("an unowned catalog trip accepts a personal memory from a viewer", () => {
  const catalog = { createdBy: "System", ownerId: null, isRecommended: false }
  assert.equal(canAddMemory(catalog, { id: other }), true)
})

test("collaborators see every memory; other viewers see only their own", () => {
  const owned = { ownerId: owner, collaborators: [] }
  assert.deepEqual(memoryListFilter(owned, owner), {})
  assert.deepEqual(memoryListFilter(owned, other), { ownerId: other })
})

test("memory management is limited to the uploader or a trip editor", () => {
  const owned = { ownerId: owner, collaborators: [] }
  const memory = { ownerId: other }
  assert.equal(canManageMemory(memory, owned, other), true)
  assert.equal(canManageMemory(memory, owned, owner), true)
  assert.equal(canManageMemory(memory, owned, "507f1f77bcf86cd799439099"), false)
})

test("image bytes must be jpeg, png, or webp within 8 MB", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88])
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00])
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP")])
  assert.equal(detectImageType(jpeg), "image/jpeg")
  assert.equal(detectImageType(png), "image/png")
  assert.equal(detectImageType(webp), "image/webp")
  assert.equal(validateMemoryImage({ buffer: jpeg, declaredMime: "image/jpeg", size: jpeg.length }).ok, true)
  assert.equal(validateMemoryImage({ buffer: Buffer.from("not-a-photo-!!!!"), declaredMime: "image/jpeg", size: 16 }).ok, false)
  assert.equal(validateMemoryImage({ buffer: jpeg, declaredMime: "image/png", size: jpeg.length }).message, "That file does not match its photo type.")
  assert.equal(validateMemoryImage({ buffer: jpeg, declaredMime: "image/jpeg", size: 9 * 1024 * 1024 }).ok, false)
})
