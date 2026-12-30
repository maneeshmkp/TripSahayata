export const DEFAULT_BUDGET_MIN = "500"
export const DEFAULT_BUDGET_MAX = "1200"

/** Keep what the user typed, including an empty field and leading zeros. */
export function budgetDraftFromInput(value) {
  const text = String(value ?? "")
  if (text === "" || /^\d+$/.test(text)) return text
  return null
}

export function parseBudgetDraft(value) {
  if (value == null || value === "") return null
  if (!/^\d+$/.test(String(value))) return null
  const amount = Number(value)
  return Number.isFinite(amount) ? amount : null
}

export function commitBudgetDraft(value) {
  const amount = parseBudgetDraft(value)
  if (amount == null) return value === "" ? "" : String(value ?? "")
  return String(amount)
}

export function validateBudgetPair(minDraft, maxDraft) {
  const min = parseBudgetDraft(minDraft)
  const max = parseBudgetDraft(maxDraft)
  if (min == null || max == null) {
    return { ok: false, message: "Enter a budget minimum and maximum." }
  }
  if (min > max) {
    return { ok: false, message: "Budget max must be greater than or equal to min." }
  }
  return { ok: true, min, max, message: "" }
}
