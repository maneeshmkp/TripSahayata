"use client"

import { useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Check, X } from "lucide-react"
import { useDisplayPreferences } from "../../context/DisplayPreferencesContext"
import { useI18n } from "../../context/I18nContext"
import { listCurrencies } from "../../i18n/currencies"
import { SHIPPED_LANGUAGES } from "../../i18n/languages"
import { findRegion } from "../../i18n/regions"
import { filterCurrencies, filterRegions, PREFERENCE_SAVE_ERROR } from "../../utils/displayPreferences"

const TABS = [
  { id: "region", labelKey: "preferences.regionTab" },
  { id: "currency", labelKey: "preferences.currencyTab" },
]

function endonym(code) {
  if (!code) return ""
  try {
    const label = new Intl.DisplayNames([code], { type: "language" }).of(code)
    if (!label) return code
    return label.charAt(0).toUpperCase() + label.slice(1)
  } catch {
    return code
  }
}

function trapTab(event, node) {
  if (event.key !== "Tab" || !node) return
  const items = [...node.querySelectorAll("button, input, [href], select, textarea")].filter((el) => !el.disabled)
  if (!items.length) return
  const first = items[0]
  const last = items[items.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function OptionRow({ selected, title, detail, onClick, selectedLabel }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#166534] dark:focus-visible:ring-[#2F9B69] ${
        selected
          ? "border-[#166534] bg-[#EAF6EA] dark:border-[#2F9B69] dark:bg-[#102D20]"
          : "border-[#d7e5db] bg-white hover:bg-[#F7FAF7] dark:border-[#2a5a42] dark:bg-[#173A29] dark:hover:bg-[#102D20]"
      }`}
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-[#17352A] dark:text-[#F1F7F1]">{title}</span>
        <span className="block truncate text-sm text-[#5F7467] dark:text-[#B7CDBE]">{detail}</span>
      </span>
      {selected ? (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#166534] dark:text-[#2F9B69]">
          <Check className="h-4 w-4" aria-hidden />
          <span className="sr-only">{selectedLabel}</span>
        </span>
      ) : null}
    </button>
  )
}

export default function PreferencesDialog({ open, onClose }) {
  const { preferences, updatePreferences, isAuthenticated } = useDisplayPreferences()
  const { t, locale } = useI18n()
  const titleId = useId()
  const panelRef = useRef(null)
  const closeRef = useRef(null)
  const returnFocusRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const [tab, setTab] = useState("region")
  const [query, setQuery] = useState("")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    returnFocusRef.current = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 0)
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      trapTab(event, panelRef.current)
    }
    document.addEventListener("keydown", onKey)
    return () => {
      window.clearTimeout(focusTimer)
      document.body.style.overflow = previousOverflow
      document.removeEventListener("keydown", onKey)
      returnFocusRef.current?.focus?.()
    }
  }, [open])

  const regions = useMemo(() => filterRegions(query, locale), [query, locale])
  const currencies = useMemo(() => filterCurrencies(listCurrencies(locale), query), [query, locale])
  const recent = preferences.recentRegions.map((code) => regions.find((item) => item.code === code) || null).filter(Boolean)

  if (!open) return null

  async function choose(patch) {
    if (saving) return
    setSaving(true)
    setError("")
    setNotice("")
    try {
      const result = await updatePreferences(patch)
      if (!result.ok) {
        setError(t("preferences.saveError"))
        return
      }
      setNotice("saved")
    } finally {
      setSaving(false)
    }
  }

  function regionDetail(item) {
    if (item.uiLanguage && item.uiLanguage !== "en") return endonym(item.uiLanguage)
    const spoken = item.spokenName || endonym(item.languages?.[0])
    if (item.languages?.[0] && !["en", "eng"].includes(item.languages[0])) {
      return `${spoken} · ${t("preferences.englishInterface")}`
    }
    return spoken || endonym("en")
  }

  function regionTitle(item) {
    return `${item.flag ? `${item.flag} ` : ""}${item.regionName}`
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/45 sm:items-center sm:p-6" onMouseDown={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-[100dvh] w-full max-w-[1040px] flex-col overflow-hidden bg-white text-[#17352A] shadow-2xl sm:h-auto sm:max-h-[85vh] sm:rounded-2xl dark:bg-[#173A29] dark:text-[#F1F7F1]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[#e3eee6] px-5 py-4 sm:px-6 dark:border-[#2a5a42]">
          <h2 id={titleId} className="font-heading text-2xl font-semibold">
            {t("preferences.title")}
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t("preferences.close")}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-[#F7FAF7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#166534] dark:hover:bg-[#102D20] dark:focus-visible:ring-[#2F9B69]"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="border-b border-[#e3eee6] px-5 sm:px-6 dark:border-[#2a5a42]" role="tablist" aria-label={t("preferences.title")}>
          <div className="flex gap-6">
            {TABS.map((item) => {
              const selected = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setTab(item.id)
                    setQuery("")
                    setError("")
                  }}
                  className={`min-h-11 border-b-2 px-1 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#166534] dark:focus-visible:ring-[#2F9B69] ${
                    selected
                      ? "border-[#166534] text-[#166534] dark:border-[#2F9B69] dark:text-[#2F9B69]"
                      : "border-transparent text-[#5F7467] dark:text-[#B7CDBE]"
                  }`}
                >
                  {t(item.labelKey)}
                </button>
              )
            })}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {tab === "region" ? (
            <div role="tabpanel">
              <h3 className="text-lg font-semibold">{t("preferences.chooseRegion")}</h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#5F7467] dark:text-[#B7CDBE]">{t("preferences.regionHelp")}</p>
              <div className="mt-4" role="radiogroup" aria-label={t("preferences.languageLabel")}>
                <p className="text-sm font-medium">{t("preferences.languageLabel")}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SHIPPED_LANGUAGES.map((item) => {
                    const selected = preferences.language === item.code
                    return (
                      <button
                        key={item.code}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => choose({ language: item.code })}
                        className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#166534] dark:focus-visible:ring-[#2F9B69] ${
                          selected
                            ? "border-[#166534] bg-[#EAF6EA] text-[#166534] dark:border-[#2F9B69] dark:bg-[#102D20] dark:text-[#2F9B69]"
                            : "border-[#d7e5db] bg-white text-[#17352A] hover:bg-[#F7FAF7] dark:border-[#2a5a42] dark:bg-[#173A29] dark:text-[#F1F7F1]"
                        }`}
                      >
                        {item.native}
                      </button>
                    )
                  })}
                </div>
              </div>
              <label className="mt-4 block text-sm font-medium" htmlFor="region-search">
                {t("preferences.searchRegions")}
              </label>
              <input
                id="region-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("preferences.searchRegions")}
                className="mt-1 w-full rounded-xl border border-[#d7e5db] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/30 dark:border-[#2a5a42] dark:bg-[#102D20] dark:text-[#F1F7F1]"
              />
              {recent.length > 0 ? (
                <div className="mt-5">
                  <h4 className="text-sm font-semibold text-[#5F7467] dark:text-[#B7CDBE]">{t("preferences.recent")}</h4>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("preferences.recent")}>
                    {recent.map((item) => (
                      <OptionRow
                        key={`recent-${item.code}`}
                        selected={preferences.region === item.code}
                        title={regionTitle(item)}
                        detail={regionDetail(item)}
                        selectedLabel={t("preferences.selected")}
                        onClick={() => choose({ region: item.code })}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
              <h4 className="mt-5 text-sm font-semibold text-[#5F7467] dark:text-[#B7CDBE]">{t("preferences.allRegions")}</h4>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("preferences.allRegions")}>
                {regions.map((item) => (
                  <OptionRow
                    key={item.code}
                    selected={preferences.region === item.code}
                    title={regionTitle(item)}
                    detail={regionDetail(item)}
                    selectedLabel={t("preferences.selected")}
                    onClick={() => choose({ region: item.code })}
                  />
                ))}
              </div>
              {regions.length === 0 ? <p className="mt-4 text-sm text-[#5F7467] dark:text-[#B7CDBE]">{t("preferences.noMatches")}</p> : null}
            </div>
          ) : (
            <div role="tabpanel">
              <h3 className="text-lg font-semibold">{t("preferences.chooseCurrency")}</h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#5F7467] dark:text-[#B7CDBE]">{t("preferences.currencyHelp")}</p>
              <label className="mt-4 block text-sm font-medium" htmlFor="currency-search">
                {t("preferences.searchCurrencies")}
              </label>
              <input
                id="currency-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("preferences.searchCurrencies")}
                className="mt-1 w-full rounded-xl border border-[#d7e5db] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#166534] focus:ring-2 focus:ring-[#166534]/30 dark:border-[#2a5a42] dark:bg-[#102D20] dark:text-[#F1F7F1]"
              />
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t("preferences.currencyTab")}>
                {currencies.map((item) => (
                  <OptionRow
                    key={item.code}
                    selected={preferences.currency === item.code}
                    title={item.name}
                    detail={`${item.symbol} ${item.code}`}
                    selectedLabel={t("preferences.selected")}
                    onClick={() => choose({ currency: item.code })}
                  />
                ))}
              </div>
              {currencies.length === 0 ? <p className="mt-4 text-sm text-[#5F7467] dark:text-[#B7CDBE]">{t("preferences.noMatches")}</p> : null}
            </div>
          )}
        </div>
        <div className="border-t border-[#e3eee6] px-5 py-4 sm:px-6 dark:border-[#2a5a42]">
          <p className="text-sm text-[#5F7467] dark:text-[#B7CDBE]">
            {t("preferences.footer")} {isAuthenticated ? t("preferences.accountSigned") : t("preferences.signInHint")}
          </p>
          <p className="mt-2 min-h-5 text-sm font-medium" aria-live="polite">
            {error ? <span className="text-red-700 dark:text-red-300">{error}</span> : null}
            {!error && notice === "saved" ? (
              <span className="inline-flex items-center gap-1 text-[#166534] dark:text-[#2F9B69]">
                <Check className="h-4 w-4" aria-hidden />
                {t("preferences.saved")}
              </span>
            ) : null}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function regionLabel(code, locale = "en") {
  const region = findRegion(code)
  if (!region) return code
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) || region.name
  } catch {
    return region.name
  }
}
