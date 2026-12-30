import { formatMoney } from "./budgetCalculations.js"

/** Format an amount in a known currency. Does not convert between currencies. */
export function formatCurrency(amount, currency) {
  return formatMoney(amount, currency)
}

/**
 * Format a stored or provider amount in its own currency.
 * Any ISO 4217 code is formatted with Intl. Nothing is converted or rewritten to INR.
 */
export function formatStoredMoney(amount, currency) {
  if (amount == null || amount === "") return ""
  const code = String(currency || "").trim().toUpperCase()
  const value = Number(amount)
  if (!/^[A-Z]{3}$/.test(code) || !Number.isFinite(value)) return `${currency || ""} ${amount}`.trim()
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: code }).format(value)
  } catch {
    return `${code} ${value}`
  }
}
