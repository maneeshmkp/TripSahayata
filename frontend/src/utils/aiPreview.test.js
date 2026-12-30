import { describe, expect, it } from "vitest"
import { agentErrorMessage, formatTravelEstimate, previewStatusLabel } from "./aiPreview"

describe("ai preview", () => {
  it("labels review, apply, and cancel", () => {
    expect(previewStatusLabel("idle")).toMatch(/Review/)
    expect(previewStatusLabel("applying")).toMatch(/Applying/)
    expect(previewStatusLabel("applied")).toMatch(/applied/)
    expect(previewStatusLabel("cancelled")).toMatch(/cancelled/)
    expect(previewStatusLabel("error")).toMatch(/Could not/)
  })

  it("formats estimated travel without calling it live traffic", () => {
    const text = formatTravelEstimate({
      before: { distanceKm: 32, travelMinutes: 160 },
      after: { distanceKm: 21, travelMinutes: 105 },
      saved: { travelMinutes: 55 },
    })
    expect(text.before).toMatch(/32 km/)
    expect(text.after).toMatch(/21 km/)
    expect(text.saved).toBe("55 min")
    expect(text.estimate).toBe(true)
  })

  it("reads an error message", () => {
    expect(agentErrorMessage({ response: { data: { message: "Not authorized for this trip" } } })).toMatch(/Not authorized/)
    expect(agentErrorMessage({})).toMatch(/could not/i)
  })
})
