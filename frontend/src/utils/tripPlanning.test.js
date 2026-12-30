import { describe, it, expect, beforeEach } from "vitest"
import {
  nightsBetween,
  buildCreatePrefill,
  stashCreatePrefill,
  takeCreatePrefill,
} from "./tripPlanning"

describe("nightsBetween", () => {
  it("returns null for missing dates", () => {
    expect(nightsBetween("", "2026-09-20")).toBeNull()
    expect(nightsBetween("2026-09-15", "")).toBeNull()
  })

  it("computes whole nights", () => {
    expect(nightsBetween("2026-09-15", "2026-09-18")).toBe(3)
  })

  it("rejects inverted ranges", () => {
    expect(nightsBetween("2026-09-20", "2026-09-15")).toBeNull()
  })
})

describe("buildCreatePrefill", () => {
  it("prefills destination and nights from dates", () => {
    expect(
      buildCreatePrefill({
        destination: "  Bali ",
        startDate: "2026-09-15",
        endDate: "2026-09-20",
      }),
    ).toEqual({
      destination: "Bali",
      numberOfNights: 5,
      title: "Bali trip",
    })
  })

  it("falls back to default nights", () => {
    expect(buildCreatePrefill({ destination: "Tokyo" })).toEqual({
      destination: "Tokyo",
      numberOfNights: 3,
      title: "Tokyo trip",
    })
  })
})

describe("create prefill session stash", () => {
  const memory = new Map()

  beforeEach(() => {
    memory.clear()
    globalThis.sessionStorage = {
      getItem: (k) => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => memory.set(k, String(v)),
      removeItem: (k) => memory.delete(k),
    }
  })

  it("round-trips prefill through sessionStorage", () => {
    stashCreatePrefill({ destination: "Paris", numberOfNights: 4 })
    expect(takeCreatePrefill()).toEqual({ destination: "Paris", numberOfNights: 4 })
    expect(takeCreatePrefill()).toBeNull()
  })
})
