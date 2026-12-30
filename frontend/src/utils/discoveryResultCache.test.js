import { describe, expect, it } from "vitest"
import { discoveryCacheKey, readDiscoveryCache, writeDiscoveryCache } from "./discoveryResultCache"

describe("discovery result cache", () => {
  it("reuses a category result and misses a different destination", () => {
    const store = new Map()
    const hotels = discoveryCacheKey({ query: "Srinagar", kind: "hotels", page: 1, language: "en" })
    const flights = discoveryCacheKey({ query: "Srinagar", kind: "flights", page: 1, language: "en" })
    const manali = discoveryCacheKey({ query: "Manali", kind: "hotels", page: 1, language: "en" })
    writeDiscoveryCache(store, hotels, { items: [{ id: "h1" }] }, 1_000)
    expect(readDiscoveryCache(store, hotels, 1_000 + 10_000)).toEqual({ items: [{ id: "h1" }] })
    expect(readDiscoveryCache(store, flights, 1_000)).toBeNull()
    expect(readDiscoveryCache(store, manali, 1_000)).toBeNull()
    expect(readDiscoveryCache(store, hotels, 1_000 + 4 * 60 * 1000)).toBeNull()
  })
})
