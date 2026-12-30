import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { normalizePlace, paginate } from "../services/discovery/normalize.js"
import { cleanPlaceId, parsePlaceSlug, placeCacheIdentity, placeSlug } from "../services/places/placeIdentity.js"
import {
  EMPTY_REVIEWS,
  breadcrumbs,
  evidenceIsSufficient,
  groupExperiences,
  hasUnsupportedNumber,
  knowBefore,
  lowestListedPrice,
  placeEvidence,
  publicNearby,
  publicPlace,
  sanitizePlaceSummary,
} from "../services/places/placeView.js"

describe("place identity", () => {
  it("builds a reusable slug and rejects unsafe ids", () => {
    assert.equal(placeSlug("Taj Mahal", "ChIJabcdefghij"), "taj-mahal--abcdefghij")
    assert.throws(() => parsePlaceSlug("../admin"), (err) => err.statusCode === 400)
    assert.throws(() => cleanPlaceId("id with spaces"), (err) => err.statusCode === 400)
  })

  it("keeps user and trip identifiers out of the public cache identity", () => {
    const identity = placeCacheIdentity({ id: "ChIJabc", q: "Agra", hl: "en", userId: "secret", tripId: "trip" })
    assert.deepEqual(identity, { id: "ChIJabc", q: "Agra", hl: "en" })
  })
})

describe("place view model", () => {
  it("does not invent a rating, price, or review count", () => {
    const place = publicPlace(normalizePlace({ title: "Colosseum", address: "Rome, Italy", type: "attraction" }))
    assert.equal(place.rating, null)
    assert.equal(place.reviewCount, null)
    assert.equal(place.priceLevel, null)
    assert.equal(knowBefore(place).some((block) => block.id === "hours"), false)
    assert.equal(JSON.stringify(place).includes("userId"), false)
  })

  it("builds breadcrumbs from the provider address", () => {
    const crumbs = breadcrumbs({ name: "Colosseum", address: "Piazza del Colosseo, Rome, Italy" })
    assert.deepEqual(crumbs.map((crumb) => crumb.label), [
      "Discover",
      "Attractions",
      "Piazza del Colosseo",
      "Rome",
      "Italy",
      "Colosseum",
    ])
  })

  it("drops demo nearby results instead of presenting them as live", () => {
    const nearby = publicNearby({ demo: true, data: [{ name: "Fake Cafe", rating: 5 }] }, "restaurant")
    assert.deepEqual(nearby.items, [])
    assert.equal(nearby.demo, false)
  })

  it("groups only the experiences that were returned and caps the page", () => {
    const page = paginate(
      Array.from({ length: 12 }, (_, index) => ({ id: String(index), type: index % 2 ? "tour" : "ticket", name: `Item ${index}` })),
      { page: 1, limit: 8 },
    )
    const groups = groupExperiences(page.items)
    assert.equal(page.items.length, 8)
    assert.equal(groups.length, 2)
    assert.equal(lowestListedPrice([{ price: null }, { price: 40, currency: "EUR" }, { price: 25, currency: "EUR" }]).price, 25)
  })

  it("keeps place reviews empty until a place review store exists", () => {
    assert.equal(EMPTY_REVIEWS.available, false)
    assert.deepEqual(EMPTY_REVIEWS.items, [])
    assert.equal(EMPTY_REVIEWS.summary, null)
  })
})

describe("place AI context", () => {
  it("refuses a summary when the provider sent no descriptive facts", () => {
    const evidence = placeEvidence({ name: "Petra" })
    assert.equal(evidenceIsSufficient(evidence), false)
    const summary = sanitizePlaceSummary({ summary: "Petra costs 50" }, evidence)
    assert.equal(summary.status, "insufficient")
    assert.equal(summary.generated, false)
  })

  it("strips numbers the evidence does not contain", () => {
    const evidence = placeEvidence({
      name: "Petra",
      address: "Wadi Musa, Jordan",
      description: "Ancient Nabataean city carved into sandstone.",
    })
    assert.equal(hasUnsupportedNumber("Visit for 3 hours", evidence), true)
    const summary = sanitizePlaceSummary(
      {
        summary: "An ancient city in Wadi Musa.",
        highlights: [
          { label: "Location", value: "Wadi Musa, Jordan" },
          { label: "Price", value: "From 50 JOD" },
        ],
      },
      evidence,
    )
    assert.equal(summary.generated, true)
    assert.equal(summary.highlights.length, 1)
    assert.equal(summary.highlights[0].label, "Location")
  })
})
