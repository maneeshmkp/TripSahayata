export const SHIPPED_LANGUAGES = [
  { code: "en", name: "English", native: "English", dir: "ltr" },
  { code: "es", name: "Spanish", native: "Español", dir: "ltr" },
  { code: "pt", name: "Portuguese", native: "Português", dir: "ltr" },
]

const UI_LANGUAGE_BY_ISO = {
  en: "en",
  eng: "en",
  es: "es",
  spa: "es",
  pt: "pt",
  por: "pt",
}

const DEFAULT_REGION = { en: "US", es: "ES", pt: "PT" }

export function isShippedLanguage(code) {
  const value = String(code || "").toLowerCase()
  return SHIPPED_LANGUAGES.some((item) => item.code === value)
}

export function languageDirection(code) {
  return SHIPPED_LANGUAGES.find((item) => item.code === String(code || "").toLowerCase())?.dir || "ltr"
}

export function uiLanguageFor(languageCodes = []) {
  for (const code of languageCodes) {
    const ui = UI_LANGUAGE_BY_ISO[String(code || "").toLowerCase()]
    if (ui && isShippedLanguage(ui)) return ui
  }
  return "en"
}

/** First shipped language from navigator.languages. Unknown tags stay English. */
export function languageFromNavigator(languages = []) {
  const list = Array.isArray(languages) ? languages : [languages]
  for (const tag of list) {
    const base = String(tag || "").toLowerCase().split("-")[0]
    if (isShippedLanguage(base)) return base
  }
  return "en"
}

/** BCP-47 tag used for dates, numbers, currency, and documentElement.lang. */
export function localeTag(language, region) {
  const lang = isShippedLanguage(language) ? String(language).toLowerCase() : "en"
  const regionCode = /^[A-Za-z]{2}$/.test(String(region || ""))
    ? String(region).toUpperCase()
    : DEFAULT_REGION[lang]
  return `${lang}-${regionCode}`
}

/** Provider language codes we can actually request. */
export function providerLanguage(language) {
  return language === "es" || language === "pt" ? language : "en"
}
