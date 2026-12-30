import { describe, it, expect, beforeEach } from "vitest"
import { canCompare, readCompare, toggleCompare, writeCompare } from "./discoveryCompare.js"

function memoryStorage() {
  const data = new Map()
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  }
}

describe("discovery compare", () => {
  beforeEach(() => {
    globalThis.sessionStorage = memoryStorage()
  })

  it("adds and removes a comparison item", () => {
    const hotel = { id: "h1", sourceId: "h1", type: "hotel", name: "A", price: 100, currency: "EUR" }
    const next = toggleCompare([], hotel)
    expect(next).toHaveLength(1)
    expect(toggleCompare(next, hotel)).toHaveLength(0)
  })

  it("rejects comparing a hotel with a flight", () => {
    const selected = [{ id: "h1", sourceId: "h1", type: "hotel", name: "A" }]
    expect(canCompare(selected, { id: "f1", type: "flight" })).toBe(false)
    expect(() => toggleCompare(selected, { id: "f1", sourceId: "f1", type: "flight", name: "Flight" })).toThrow(
      /same type/,
    )
  })

  it("keeps an empty comparison list", () => {
    writeCompare([])
    expect(readCompare()).toEqual([])
  })
})
