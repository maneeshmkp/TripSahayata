let codes

export function isoCurrencyCodes() {
  if (!codes) codes = Intl.supportedValuesOf("currency")
  return codes
}

export function isIsoCurrency(code) {
  return isoCurrencyCodes().includes(String(code || "").toUpperCase())
}

export function currencySymbol(code, locale = "en") {
  const upper = String(code || "").toUpperCase()
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: upper,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0)
    return parts.find((part) => part.type === "currency")?.value || upper
  } catch {
    return upper
  }
}

export function listCurrencies(locale = "en") {
  const names = new Intl.DisplayNames([locale], { type: "currency" })
  return isoCurrencyCodes()
    .map((code) => {
      let name = code
      try {
        name = names.of(code) || code
      } catch {
        name = code
      }
      return { code, name, symbol: currencySymbol(code, locale) }
    })
    .sort((a, b) => a.name.localeCompare(b.name, locale))
}
