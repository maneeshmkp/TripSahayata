import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  DEFAULT_BUDGET_MAX,
  DEFAULT_BUDGET_MIN,
  budgetDraftFromInput,
  commitBudgetDraft,
  validateBudgetPair,
} from "./budgetDraft"

const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../pages/AiPersonalizedItinerary.jsx"), "utf8")

describe("ai itinerary budget fields", () => {
  it("keeps 0, an empty field, 100, and 0100 while typing", () => {
    expect(budgetDraftFromInput("0")).toBe("0")
    expect(budgetDraftFromInput("")).toBe("")
    expect(budgetDraftFromInput("100")).toBe("100")
    expect(budgetDraftFromInput("01")).toBe("01")
    expect(budgetDraftFromInput("0100")).toBe("0100")
    expect(budgetDraftFromInput("0500")).toBe("0500")
  })

  it("does not replace an empty or intermediate value with the default", () => {
    expect(budgetDraftFromInput("")).not.toBe(DEFAULT_BUDGET_MIN)
    expect(budgetDraftFromInput("0")).not.toBe(DEFAULT_BUDGET_MIN)
    expect(commitBudgetDraft("")).toBe("")
    expect(commitBudgetDraft("0100")).toBe("100")
    expect(DEFAULT_BUDGET_MIN).toBe("500")
    expect(DEFAULT_BUDGET_MAX).toBe("1200")
  })

  it("reports when the minimum is above the maximum without changing the typed values", () => {
    const minDraft = "100"
    const maxDraft = "0"
    const result = validateBudgetPair(minDraft, maxDraft)
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/max must be greater than or equal to min/i)
    expect(minDraft).toBe("100")
    expect(maxDraft).toBe("0")
    expect(validateBudgetPair("0", "100")).toEqual({ ok: true, min: 0, max: 100, message: "" })
    expect(validateBudgetPair("0100", "500").min).toBe(100)
  })

  it("does not coerce the budget inputs on each keystroke", () => {
    expect(page).not.toMatch(/setBudgetMin\(Number\(/)
    expect(page).not.toMatch(/setBudgetMax\(Number\(/)
    expect(page).toContain("budgetDraftFromInput")
    expect(page).toContain("validateBudgetPair")
  })
})
