import { describe, expect, it } from "vitest"
import { hotelCardImageSize, hotelCardImageUrl, hotelCardLayout } from "./hotelPhoto"

describe("horizontal hotel cards", () => {
  it("keeps a large hotel photo in a left-side frame", () => {
    const large = hotelCardLayout({ naturalWidth: 1600, naturalHeight: 900, cardWidth: 640 })
    expect(large.layout).toBe("horizontal")
    expect(large.fit).toBe("cover")
    expect(large.imageWidth).toBeGreaterThanOrEqual(220)
    expect(large.imageWidth).toBeLessThanOrEqual(280)
    expect(large.imageWidth).toBeLessThan(640)
    expect(large.imageHeight / large.imageWidth).toBeCloseTo(0.75, 2)
    expect(large.imageWidth).toBeLessThanOrEqual(1600)
    expect(large.imageHeight).toBeLessThanOrEqual(900)
  })

  it("keeps a small houseboat photo horizontal without enlarging it", () => {
    const target = hotelCardLayout({ cardWidth: 640 })
    const small = hotelCardLayout({ naturalWidth: 200, naturalHeight: 140, cardWidth: 640 })
    expect(small.layout).toBe("horizontal")
    expect(small.fit).toBe("cover")
    expect(small.imageWidth).toBeLessThanOrEqual(200)
    expect(small.imageHeight).toBeLessThanOrEqual(140)
    expect(small.imageWidth).toBeLessThan(target.imageWidth)
    expect(small.imageWidth / target.imageWidth).toBeCloseTo(small.imageHeight / target.imageHeight, 2)

    const tiny = hotelCardLayout({ naturalWidth: 80, naturalHeight: 60, cardWidth: 640 })
    expect(tiny.layout).toBe("horizontal")
    expect(tiny.imageWidth).toBeLessThanOrEqual(80)
    expect(tiny.imageHeight).toBeLessThanOrEqual(60)
    expect(tiny.imageWidth / tiny.imageHeight).toBeCloseTo(80 / 60, 1)
  })

  it("does not reserve an image when the photo is missing or broken", () => {
    expect(hotelCardImageUrl("")).toBe("")
    expect(hotelCardImageUrl("http://images.example.com/hotel.jpg")).toBe("")
    expect(hotelCardImageUrl("https://images.example.com/hotel.jpg")).toBe("https://images.example.com/hotel.jpg")
    expect(hotelCardLayout({}).layout).toBe("horizontal")
    expect(hotelCardLayout({ naturalWidth: 0, naturalHeight: 0, cardWidth: 640 }).measured).toBe(false)
  })

  it("narrows the left image when the results column shrinks", () => {
    const wide = hotelCardLayout({ naturalWidth: 1600, naturalHeight: 900, cardWidth: 640 })
    const narrow = hotelCardLayout({ naturalWidth: 1600, naturalHeight: 900, cardWidth: 320 })
    expect(narrow.layout).toBe("horizontal")
    expect(narrow.imageWidth).toBeLessThan(wide.imageWidth)
    expect(narrow.imageWidth).toBeLessThanOrEqual(320 - 140)
    expect(narrow.imageHeight / narrow.imageWidth).toBeCloseTo(wide.imageHeight / wide.imageWidth, 2)
    expect(narrow.imageWidth).toBeLessThanOrEqual(1600)
    expect(narrow.imageHeight).toBeLessThanOrEqual(900)
  })

  it("fills the row only when the source can cover it without enlarging", () => {
    const large = hotelCardLayout({ naturalWidth: 1600, naturalHeight: 900, cardWidth: 640 })
    const filled = hotelCardImageSize(large, { naturalWidth: 1600, naturalHeight: 900, rowHeight: 280 })
    expect(filled.fillRow).toBe(true)
    expect(filled.imageWidth).toBe(large.imageWidth)
    expect(filled.imageHeight).toBe(280)
    expect(filled.imageHeight).toBeLessThanOrEqual(900)

    const small = hotelCardLayout({ naturalWidth: 200, naturalHeight: 140, cardWidth: 640 })
    const capped = hotelCardImageSize(small, { naturalWidth: 200, naturalHeight: 140, rowHeight: 280 })
    expect(capped.fillRow).toBe(false)
    expect(capped.imageWidth).toBeLessThanOrEqual(200)
    expect(capped.imageHeight).toBeLessThanOrEqual(140)
  })
})
