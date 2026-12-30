import { test, afterEach } from "node:test"
import assert from "node:assert/strict"
import { searchGoogleMaps, serpApiSearch } from "../services/serpApiClient.js"
import { nearbyProviderWarning } from "../services/nearbyPlacesService.js"

const originalFetch = globalThis.fetch
const originalKey = process.env.SERPAPI_KEY

afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalKey === undefined) delete process.env.SERPAPI_KEY
  else process.env.SERPAPI_KEY = originalKey
})

test("searchGoogleMaps calls SerpAPI through the shared timeout helper", async () => {
  process.env.SERPAPI_KEY = "test-key"
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    return new Response(JSON.stringify({ local_results: [{ title: "Cafe" }] }), { status: 200 })
  }

  const data = await searchGoogleMaps({ q: "cafes", ll: "@12.9,77.5,14z" })

  assert.equal(data.local_results.length, 1)
  assert.equal(calls.length, 1)
  assert.match(calls[0].url, /^https:\/\/serpapi\.com\/search\?/)
  assert.ok(calls[0].init?.signal, "request must carry an abort signal for the timeout")
})

test("serpApiSearch returns empty results for a no-results error", async () => {
  process.env.SERPAPI_KEY = "test-key"
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: "Google hasn't returned any results for this query." }), { status: 200 })

  const data = await serpApiSearch({ engine: "google_maps", q: "x" }, { allowNoResults: true })
  assert.deepEqual(data.local_results, [])
})

test("nearby provider warnings never expose internal error text", () => {
  const internal = new ReferenceError("fetchWithTimeout is not defined")
  const warning = nearbyProviderWarning(internal)
  assert.doesNotMatch(warning, /fetchWithTimeout|not defined|ReferenceError/)

  const timeout = Object.assign(new Error("Provider request timed out"), { code: "PROVIDER_TIMEOUT" })
  assert.match(nearbyProviderWarning(timeout), /timed out/)
})
