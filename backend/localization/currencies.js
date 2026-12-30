let codes

/** ISO 4217 currencies the runtime can format. This is the preference currency set, not the trip-entry list. */
export function isoCurrencyCodes() {
  if (!codes) codes = Intl.supportedValuesOf("currency")
  return codes
}

export function isIsoCurrency(code) {
  return isoCurrencyCodes().includes(String(code || "").toUpperCase())
}
