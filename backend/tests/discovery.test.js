import { after, describe, it } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import { closeRedis } from "../config/redis.js"

after(async () => {
  await closeRedis()
})
import {
  discoveryCacheIdentity,
  normalizeActivity,
  normalizeHotel,
  normalizePlace,
  paginate,
  parseDiscoveryQuery,
} from "../services/discovery/normalize.js"
import { stableHash } from "../utils/cacheHelpers.js"
import { fetchWithTimeout, isTransientStatus } from "../services/discovery/providerHttp.js"
import { cacheGet, readThroughCache } from "../services/cacheService.js"
import { searchPlaces } from "../services/discovery/discoveryService.js"
import { discoveryRateLimiter } from "../middlewares/rateLimiter.js"

describe("discovery normalization", () => {
  it("keeps a live hotel price and omits fields the provider did not send", () => {
    const hotel = normalizeHotel(
      { id: "h1", name: "Riverside", totalPrice: 180, currency: "EUR", rating: 4.4, source: "serpapi" },
      { source: "serpapi", demo: false },
    )
    assert.equal(hotel.price, 180)
    assert.equal(hotel.currency, "EUR")
    assert.equal(hotel.reviewCount, null)
    const pictured = normalizeHotel(
      { id: "h1", name: "Riverside", image: "https://example.com/hotel.jpg", source: "serpapi", priceBasis: "per_night", totalPrice: 180 },
      { source: "serpapi", demo: false },
    )
    assert.deepEqual(pictured.images, ["https://example.com/hotel.jpg"])
    assert.equal(pictured.priceBasis, "per_night")
    const other = normalizeHotel(
      { id: "h9", name: "Other", image: "https://example.com/other.jpg", source: "serpapi" },
      { source: "serpapi", demo: false },
    )
    assert.deepEqual(other.images, ["https://example.com/other.jpg"])
    assert.equal(hotel.cancellationPolicy, null)
  })

  it("does not present mock or estimated activity prices as live", () => {
    const activity = normalizeActivity(
      { id: "a1", name: "Museum", price: 40, currency: "USD", rating: 4.6, source: "serpapi" },
      { source: "serpapi", demo: false },
    )
    assert.equal(activity.rating, 4.6)
    assert.equal(activity.price, null)
    const pictured = normalizeActivity(
      { id: "a2", name: "Dal Lake", thumbnail: "https://example.com/dal.jpg", priceLevel: "$$", rating: 4.5, source: "serpapi" },
      { source: "serpapi", demo: false },
    )
    assert.deepEqual(pictured.images, ["https://example.com/dal.jpg"])
    assert.equal(pictured.price, null)
    assert.equal(pictured.priceLevel, "$$")
    const mockHotel = normalizeHotel(
      { id: "h2", name: "Demo Inn", totalPrice: 99, source: "mock-fallback" },
      { source: "mock-fallback", demo: true },
    )
    assert.equal(mockHotel.price, null)
  })

  it("normalizes a place without inventing a rating", () => {
    const place = normalizePlace({ title: "Cafe", address: "Rua 1", price: "$$" })
    assert.equal(place.name, "Cafe")
    assert.equal(place.rating, null)
    assert.equal(place.priceLevel, "$$")
    assert.equal(place.location, null)
  })
})

describe("discovery query and pagination", () => {
  it("rejects invalid search text", () => {
    assert.throws(() => parseDiscoveryQuery({ q: "a" }), (err) => err.statusCode === 400)
  })

  it("caps page size", () => {
    const page = paginate(Array.from({ length: 30 }, (_, i) => i), { page: 1, limit: 100 })
    assert.equal(page.limit, 20)
    assert.equal(page.items.length, 20)
    assert.equal(page.hasMore, true)
  })

  it("returns an empty page", () => {
    const page = paginate([], { page: 1, limit: 10 })
    assert.deepEqual(page.items, [])
    assert.equal(page.total, 0)
  })
})

describe("discovery cache and providers", () => {
  it("keeps user identifiers out of the shared cache identity", () => {
    const withUser = stableHash(discoveryCacheIdentity("hotel", { q: "Lisbon", userId: "secret", authorization: "Bearer x" }))
    const plain = stableHash(discoveryCacheIdentity("hotel", { q: "Lisbon" }))
    assert.equal(withUser, plain)
  })

  it("retries only transient statuses", () => {
    assert.equal(isTransientStatus(429), true)
    assert.equal(isTransientStatus(503), true)
    assert.equal(isTransientStatus(400), false)
    assert.equal(typeof discoveryRateLimiter, "function")
  })

  it("times out a provider that does not respond", async () => {
    const server = http.createServer(() => {})
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address()
    try {
      await assert.rejects(
        () => fetchWithTimeout(`http://127.0.0.1:${port}/hang`, { timeoutMs: 80, retries: 0 }),
        (err) => err.code === "PROVIDER_TIMEOUT",
      )
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it("returns an empty place search when SerpAPI is not configured", async () => {
    const previous = process.env.SERPAPI_KEY
    delete process.env.SERPAPI_KEY
    try {
      const result = await searchPlaces({ q: "Lisbon", page: 1, limit: 10 }, "restaurant")
      assert.deepEqual(result.items, [])
      assert.equal(result.demo, false)
      assert.match(result.warning, /SERPAPI_KEY/)
    } finally {
      if (previous == null) delete process.env.SERPAPI_KEY
      else process.env.SERPAPI_KEY = previous
    }
  })

  it("retries one transient provider response", async () => {
    let hits = 0
    const server = http.createServer((req, res) => {
      hits += 1
      if (hits === 1) {
        res.writeHead(503)
        res.end("unavailable")
        return
      }
      res.writeHead(200, { "content-type": "text/plain" })
      res.end("ok")
    })
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address()
    try {
      const response = await fetchWithTimeout(`http://127.0.0.1:${port}/`, { timeoutMs: 1000, retries: 1 })
      assert.equal(response.status, 200)
      assert.equal(hits, 2)
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it("records a cache hit when Redis stored the value, otherwise bypasses", async () => {
    let calls = 0
    const key = `travelplan:test:discovery:hit:${Date.now()}`
    const producer = async () => {
      calls += 1
      return { n: calls }
    }
    await readThroughCache({ key, producer, ttlSeconds: 30, coalesce: false })
    await readThroughCache({ key, producer, ttlSeconds: 30, coalesce: false })
    const stored = await cacheGet(key)
    if (stored) assert.equal(calls, 1)
    else assert.equal(calls, 2)
  })

  it("still returns producer data when Redis is not required", async () => {
    const value = await readThroughCache({
      key: `travelplan:test:discovery:${Date.now()}`,
      producer: async () => ({ ok: true }),
      ttlSeconds: 30,
      coalesce: true,
    })
    assert.equal(value.ok, true)
  })
})
