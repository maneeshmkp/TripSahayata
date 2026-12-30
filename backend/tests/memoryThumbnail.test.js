import test from "node:test"
import assert from "node:assert/strict"
import sharp from "sharp"
import { detectImageType } from "../services/memories/imageType.js"
import { MEMORY_THUMB_MAX, renderThumbnailBuffer } from "../services/memories/memoryThumbnail.js"

async function fixture(format) {
  const image = sharp({
    create: { width: 1400, height: 900, channels: 3, background: { r: 20, g: 90, b: 160 } },
  })
  if (format === "jpeg") return image.jpeg({ quality: 95 }).toBuffer()
  if (format === "png") return image.png().toBuffer()
  return image.webp({ quality: 95 }).toBuffer()
}

test("thumbnail generation keeps the original bytes and writes a separate smaller JPEG", async () => {
  for (const format of ["jpeg", "png", "webp"]) {
    const original = await fixture(format)
    const before = Buffer.from(original)
    const thumb = await renderThumbnailBuffer(original)

    assert.deepEqual(original, before)
    assert.equal(detectImageType(original), `image/${format === "jpeg" ? "jpeg" : format}`)
    assert.equal(detectImageType(thumb), "image/jpeg")
    assert.notDeepEqual(thumb, original)

    const meta = await sharp(thumb).metadata()
    assert.ok(meta.width <= MEMORY_THUMB_MAX)
    assert.ok(meta.height <= MEMORY_THUMB_MAX)
    assert.equal(meta.width, MEMORY_THUMB_MAX)
    const source = await sharp(original).metadata()
    assert.equal(source.width, 1400)
    assert.equal(source.height, 900)
  }
})
