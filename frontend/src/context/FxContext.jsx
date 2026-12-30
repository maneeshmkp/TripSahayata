import { createContext, useContext, useEffect, useMemo, useState } from "react"
import { fxAPI } from "../services/api"
import { presentMoney } from "../i18n/convert.js"
import { useDisplayPreferences } from "./DisplayPreferencesContext"
import { useI18n } from "./I18nContext"

const FxContext = createContext(null)

function labelFor(amount, currency, preferred, table, locale) {
  const view = presentMoney(amount, currency, preferred, table, locale)
  return view.approximate ? `≈ ${view.text}` : view.text
}

export function FxProvider({ children }) {
  const { preferences } = useDisplayPreferences()
  const { locale } = useI18n()
  const [table, setTable] = useState(null)

  useEffect(() => {
    let cancelled = false
    fxAPI
      .rates()
      .then((res) => {
        if (cancelled) return
        const data = res.data
        setTable(data?.available ? { base: data.base, rates: data.rates } : null)
      })
      .catch(() => {
        if (!cancelled) setTable(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const value = useMemo(
    () => ({
      table,
      formatDisplay: (amount, currency) => {
        const view = presentMoney(amount, currency, preferences.currency, table, locale)
        return { ...view, label: view.approximate ? `≈ ${view.text}` : view.text }
      },
    }),
    [table, preferences.currency, locale],
  )

  return <FxContext.Provider value={value}>{children}</FxContext.Provider>
}

export function useFx() {
  return (
    useContext(FxContext) || {
      table: null,
      formatDisplay: (amount, currency) => {
        const view = presentMoney(amount, currency, currency, null, "en-IN")
        return { ...view, label: labelFor(amount, currency, currency, null, "en-IN") }
      },
    }
  )
}
