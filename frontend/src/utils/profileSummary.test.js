import { describe, expect, it } from "vitest"
import { analyticsGlance, memberSinceLabel, premiumSummary, savedTypeCounts, signInMethods } from "./profileSummary"

describe("profile summaries", () => {
  it("hides analytics when the traveler has no trips", () => {
    expect(analyticsGlance(null)).toBeNull()
    expect(analyticsGlance({ exists: false, stats: { totalTrips: 0 } })).toBeNull()
    expect(analyticsGlance({ exists: true, stats: { totalTrips: 0, countriesVisited: [] } })).toBeNull()
  })

  it("reads the existing analytics dashboard fields", () => {
    const glance = analyticsGlance({
      exists: true,
      currency: "INR",
      travelScore: 72,
      travelScoreLabel: "Explorer",
      stats: {
        totalTrips: 4,
        countriesVisited: ["India", "Japan", "France"],
        totalTravelDays: 21,
        totalSpent: 48000,
        favoriteDestination: "Goa",
        averageBudget: 12000,
      },
    })
    expect(glance.trips).toBe(4)
    expect(glance.countries).toBe(3)
    expect(glance.days).toBe(21)
    expect(glance.favorite).toBe("Goa")
    expect(glance.score).toBe(72)
  })

  it("formats membership and sign-in methods from the session user", () => {
    expect(memberSinceLabel("not-a-date")).toBe("")
    expect(memberSinceLabel("2024-03-02T00:00:00.000Z")).toMatch(/2024/)
    expect(signInMethods({ authProviders: ["local", "google"] })).toEqual(["Email and password", "Google"])
    expect(signInMethods({})).toEqual([])
  })

  it("counts saved places and premium state without inventing values", () => {
    expect(savedTypeCounts([{ type: "hotel" }, { type: "hotel" }, { type: "activity" }])).toEqual({
      hotel: 2,
      activity: 1,
    })
    expect(premiumSummary({ state: "TRIALING", entitlement: { trialEndAt: "2026-12-01" } }).trialing).toBe(true)
    expect(premiumSummary({ state: "FREE_ELIGIBLE_FOR_TRIAL" }).active).toBe(false)
  })
})
