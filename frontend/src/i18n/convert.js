import { isIsoCurrency } from "./currencies.js"
import { formatStoredMoney } from "../utils/formatCurrency.js"

/** `rates` are units of each currency per 1 EUR. Missing pairs stay in the original currency. */
export function convertAmount(amount, fromCurrency, toCurrency, table) {
  const value = Number(amount)
  const from = String(fromCurrency || "").toUpperCase()
  const to = String(toCurrency || "").toUpperCase()
  if (!Number.isFinite(value) || !isIsoCurrency(from)) {
    return { amount: value, currency: from || to, converted: false }
  }
  if (!isIsoCurrency(to) || from === to) return { amount: value, currency: from, converted: false }
  const fromRate = from === table?.base ? 1 : table?.rates?.[from]
  const toRate = to === table?.base ? 1 : table?.rates?.[to]
  if (!(Number(fromRate) > 0) || !(Number(toRate) > 0)) {
    return { amount: value, currency: from, converted: false }
  }
  const digits = new Intl.NumberFormat("en", { style: "currency", currency: to }).resolvedOptions().maximumFractionDigits
  const factor = 10 ** digits
  return {
    amount: Math.round((value / Number(fromRate)) * Number(toRate) * factor) / factor,
    currency: to,
    converted: true,
  }
}

export function presentMoney(amount, storedCurrency, preferredCurrency, table, locale) {
  const converted = convertAmount(amount, storedCurrency, preferredCurrency, table)
  const text = formatStoredMoney(converted.amount, converted.currency || storedCurrency)
  if (!converted.converted) return { text, approximate: false, currency: converted.currency }
  try {
    const formatted = new Intl.NumberFormat(locale || undefined, {
      style: "currency",
      currency: converted.currency,
    }).format(converted.amount)
    return { text: formatted, approximate: true, currency: converted.currency }
  } catch {
    return { text, approximate: true, currency: converted.currency }
  }
}
