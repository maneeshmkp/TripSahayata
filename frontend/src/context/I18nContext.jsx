import { createContext, useContext, useEffect, useMemo } from "react"
import { useDisplayPreferences } from "./DisplayPreferencesContext"
import { isShippedLanguage, languageDirection, localeTag } from "../i18n/languages.js"
import { formatDate, formatDateTime, formatNumber, translate } from "../i18n/translate.js"

const I18nContext = createContext(null)

export function I18nProvider({ children }) {
  const { preferences } = useDisplayPreferences()
  const language = isShippedLanguage(preferences.language) ? preferences.language : "en"
  const locale = localeTag(language, preferences.region)
  const dir = languageDirection(language)

  useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = dir
  }, [locale, dir])

  const value = useMemo(
    () => ({
      language,
      locale,
      dir,
      t: (key) => translate(language, key),
      formatDate: (value, options) => formatDate(value, locale, options),
      formatDateTime: (value) => formatDateTime(value, locale),
      formatNumber: (value) => formatNumber(value, locale),
    }),
    [language, locale, dir],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return (
    useContext(I18nContext) || {
      language: "en",
      locale: "en-IN",
      dir: "ltr",
      t: (key) => translate("en", key),
      formatDate: (value, options) => formatDate(value, "en-IN", options),
      formatDateTime: (value) => formatDateTime(value, "en-IN"),
      formatNumber: (value) => formatNumber(value, "en-IN"),
    }
  )
}
