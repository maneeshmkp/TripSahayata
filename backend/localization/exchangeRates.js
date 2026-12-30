import { cacheGet, cacheSet } from "../services/cacheService.js"
import { isIsoCurrency } from "./currencies.js"

const CACHE_KEY = "travelplan:fx:EUR"
const TTL_SECONDS = 6 * 60 * 60
const memory = { table: null, expires: 0 }

/**
 * European Central Bank rates via Frankfurter, quoted as units of each currency per 1 EUR.
 * Returns null when the provider cannot be reached. Never invents a rate.
 */
export async function getEurRateTable(fetchImpl = globalThis.fetch) {
  if (memory.table && memory.expires > Date.now()) return memory.table
  const cached = await cacheGet(CACHE_KEY)
  if (cached?.rates) {
    memory.table = cached
    memory.expires = Date.now() + TTL_SECONDS * 1000
    return cached
  }
  try {
    const response = await fetchImpl("https://api.frankfurter.app/latest?from=EUR")
    if (!response?.ok) return null
    const body = await response.json()
    if (!body?.rates || typeof body.rates !== "object") return null
    const table = {
      base: "EUR",
      rates: { ...body.rates, EUR: 1 },
      fetchedAt: body.date || new Date().toISOString(),
      source: "frankfurter",
    }
    memory.table = table
    memory.expires = Date.now() + TTL_SECONDS * 1000
    await cacheSet(CACHE_KEY, table, TTL_SECONDS)
    return table
  } catch {
    return null
  }
}

export function resetRateMemory() {
  memory.table = null
  memory.expires = 0
}

/**
 * Convert for display only. `table.rates` are units of currency per 1 EUR.
 * Missing rates leave the original currency untouched.
 */
export function convertAmount(amount, fromCurrency, toCurrency, table) {
  const value = Number(amount)
  const from = String(fromCurrency || "").toUpperCase()
  const to = String(toCurrency || "").toUpperCase()
  if (!Number.isFinite(value) || !isIsoCurrency(from)) {
    return { amount: value, currency: from || to, converted: false }
  }
  if (!isIsoCurrency(to) || from === to) {
    return { amount: value, currency: from, converted: false }
  }
  const fromRate = from === table?.base ? 1 : table?.rates?.[from]
  const toRate = to === table?.base ? 1 : table?.rates?.[to]
  if (!(Number(fromRate) > 0) || !(Number(toRate) > 0)) {
    return { amount: value, currency: from, converted: false }
  }
  const digits = to === "JPY" || to === "KRW" ? 0 : 2
  const factor = 10 ** digits
  return {
    amount: Math.round((value / Number(fromRate)) * Number(toRate) * factor) / factor,
    currency: to,
    converted: true,
  }
}
