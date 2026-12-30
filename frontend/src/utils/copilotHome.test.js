import { describe, expect, it } from "vitest"
import { copilotContextLabel, copilotPrompts, copilotWelcomeNote, firstName } from "./copilotHome"

describe("copilot home", () => {
  it("uses trip questions only when a trip is open", () => {
    expect(copilotPrompts(false)[0]).toMatch(/Goa/)
    expect(copilotPrompts(true)).toContain("What hotel is planned?")
    expect(copilotPrompts(true)).not.toContain("Plan a 5-day trip to Goa")
  })

  it("labels trip context from the itinerary snapshot", () => {
    expect(copilotContextLabel({ title: "Goa Budget Escape", destination: "Goa, India" })).toBe("Goa Budget Escape · Goa, India")
    expect(copilotContextLabel(null)).toBe("")
    expect(firstName("Maneesh Kumar")).toBe("Maneesh")
    expect(firstName("")).toBe("there")
  })

  it("builds prompts from saved preferences and keeps trip questions fixed", () => {
    const profile = { travelStyle: "Budget", companions: "Family", interests: ["Food", "Culture"] }
    expect(copilotPrompts(false, profile)).toContain("Find food-focused trips for me")
    expect(copilotPrompts(false, profile)).toContain("Find budget-friendly destinations")
    expect(copilotPrompts(false, profile)).toContain("Plan a family trip")
    expect(copilotPrompts(true, profile)).toContain("What hotel is planned?")
    expect(copilotPrompts(true, profile)).not.toContain("Find food-focused trips for me")
    expect(copilotWelcomeNote(profile, false)).toMatch(/travel profile/)
    expect(copilotWelcomeNote({}, false)).toMatch(/Add your travel preferences/)
    expect(copilotWelcomeNote(profile, true)).toMatch(/this trip/)
  })
})
