import { describe, expect, it } from "vitest"
import {
  alternativeLoadingLabel,
  candidateFacts,
  candidateListLayout,
  candidatePreviewLabel,
  candidateSelectControl,
  clarificationPrompt,
  formatReportedPrice,
  isExpiredContextMessage,
} from "./alternativeDisplay"

describe("alternative display", () => {
  it("asks for alternatives with a real loading label", () => {
    expect(alternativeLoadingLabel("Find me a cheaper hotel")).toBe("Checking available alternatives...")
    expect(alternativeLoadingLabel("Is there a less expensive place to stay?")).toBe("Checking available alternatives...")
    expect(alternativeLoadingLabel("What is the weather")).toBe("Understanding your request...")
  })

  it("turns a clarification choice into a known request", () => {
    expect(clarificationPrompt("hotel")).toBe("Find me a cheaper hotel")
    expect(clarificationPrompt("activity")).toBe("Find a cheaper activity")
    expect(clarificationPrompt("delete")).toBe("")
  })

  it("shows a provider price only when one exists", () => {
    expect(formatReportedPrice(9500, "INR")).toBe("INR 9500")
    expect(formatReportedPrice(null, "INR")).toBeNull()
  })

  it("numbers a candidate and exposes a keyboard-accessible select control", () => {
    const control = candidateSelectControl(2, "Hotel B")
    expect(control.type).toBe("button")
    expect(control.ariaLabel).toBe("Select option 2, Hotel B")
    expect(control.activatesOn).toEqual(["Enter", " "])
    expect(candidatePreviewLabel(2, "Hotel B")).toBe("Preview replacement for option 2, Hotel B")
    expect(candidateListLayout).toContain("flex-col")
    expect(candidateListLayout).not.toContain("grid-cols-3")
  })

  it("recognizes an expired option message", () => {
    expect(isExpiredContextMessage("I can't use that earlier option anymore. Let me search again.")).toBe(true)
    expect(alternativeLoadingLabel("the second one")).toBe("Looking at that option...")
  })

  it("keeps rating and distance empty when the provider omitted them", () => {
    expect(candidateFacts({ name: "Hotel", price: 100, currency: "USD" })).toEqual({
      price: "USD 100",
      rating: null,
      distance: null,
    })
  })
})
