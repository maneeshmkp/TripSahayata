"use client"

import { Globe } from "lucide-react"
import { currencySymbol } from "../../i18n/currencies"
import { useDisplayPreferences } from "../../context/DisplayPreferencesContext"
import { useI18n } from "../../context/I18nContext"
import { findRegion } from "../../i18n/regions"

export default function PreferenceControl({ onClick, open = false, menu = false }) {
  const { preferences } = useDisplayPreferences()
  const { t, locale } = useI18n()
  const region = findRegion(preferences.region)
  const symbol = currencySymbol(preferences.currency, locale)
  const label = `${region?.name || preferences.region}, ${symbol} ${preferences.currency}`

  if (menu) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-sm font-medium text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="inline-flex items-center gap-2">
          <Globe className="h-4 w-4 text-primary" aria-hidden />
          {t("navigation.preferences")}
        </span>
        <span className="font-semibold tabular-nums">
          {symbol} {preferences.currency}
        </span>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`${t("navigation.preferences")}, ${label}`}
      className="hidden min-h-11 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-sm font-semibold text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:inline-flex"
    >
      <Globe className="h-4 w-4 text-primary" aria-hidden />
      <span>{symbol}</span>
      <span>{preferences.currency}</span>
    </button>
  )
}
