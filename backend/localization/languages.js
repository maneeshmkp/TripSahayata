/** UI languages that have a complete catalog. Others stay visible as regional languages but do not switch the interface. */
export const SHIPPED_LANGUAGES = [
  { code: "en", name: "English", native: "English", dir: "ltr" },
  { code: "es", name: "Spanish", native: "Español", dir: "ltr" },
  { code: "pt", name: "Portuguese", native: "Português", dir: "ltr" },
]

/** ISO 639-3 codes from the country dataset to the UI language codes we ship. */
const UI_LANGUAGE_BY_ISO = {
  en: "en",
  eng: "en",
  es: "es",
  spa: "es",
  pt: "pt",
  por: "pt",
}

export function isShippedLanguage(code) {
  const value = String(code || "").toLowerCase()
  return SHIPPED_LANGUAGES.some((item) => item.code === value)
}

export function languageDirection(code) {
  return SHIPPED_LANGUAGES.find((item) => item.code === String(code || "").toLowerCase())?.dir || "ltr"
}

/** First shipped interface language for a region's spoken languages, otherwise English. */
export function uiLanguageFor(languageCodes = []) {
  for (const code of languageCodes) {
    const ui = UI_LANGUAGE_BY_ISO[String(code || "").toLowerCase()]
    if (ui && isShippedLanguage(ui)) return ui
  }
  return "en"
}

export function replyLanguageInstruction(language) {
  if (language === "pt") {
    return "Reply in European Portuguese (Portugal, pt-PT). Do not use Brazilian Portuguese. Do not translate proper nouns such as place names, airlines, hotels, or brands."
  }
  if (language === "es") {
    return "Reply in Spanish. Do not translate proper nouns such as place names, airlines, hotels, or brands."
  }
  return "Reply in English. Do not translate proper nouns such as place names, airlines, hotels, or brands."
}
