import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { sanitizeTravelProfile, travelProfileContextBlock } from "../utils/travelProfile.js"

describe("travel profile", () => {
  it("keeps only the fields the traveler entered", () => {
    const profile = sanitizeTravelProfile({
      location: "  Agra  ",
      travelStyle: "relaxed",
      budgetPreference: "mid-range",
      pace: "slow",
      companions: "couple",
      interests: ["food", "  temples  ", ""],
      password: "secret",
      tenantId: "nope",
    })
    assert.equal(profile.location, "Agra")
    assert.deepEqual(profile.interests, ["food", "temples"])
    assert.equal(profile.password, undefined)
    assert.equal(profile.tenantId, undefined)
  })

  it("returns an empty profile when nothing has been saved", () => {
    const profile = sanitizeTravelProfile(null)
    assert.equal(profile.location, "")
    assert.deepEqual(profile.interests, [])
  })

  it("builds compact preference context without account secrets", () => {
    const block = travelProfileContextBlock({
      location: "Agra",
      travelStyle: "Budget",
      budgetPreference: "₹15,000",
      pace: "Relaxed",
      companions: "Family",
      interests: ["Food", "Culture"],
      email: "traveler@example.com",
      password: "secret",
      avatarKey: "profile-avatars/secret/file.webp",
      token: "jwt-token",
    })
    assert.match(block, /USER TRAVEL PROFILE/)
    assert.match(block, /Location: Agra/)
    assert.match(block, /explicit request/i)
    assert.equal(block.includes("traveler@example.com"), false)
    assert.equal(block.includes("secret"), false)
    assert.equal(block.includes("avatarKey"), false)
    assert.equal(block.includes("jwt-token"), false)
    assert.equal(travelProfileContextBlock(null), "")
  })
})
