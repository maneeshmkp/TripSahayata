import { useEffect, useState } from "react"
import { useDisplayPreferences } from "../../context/DisplayPreferencesContext"
import { useI18n } from "../../context/I18nContext"
import { isShippedLanguage, SHIPPED_LANGUAGES } from "../../i18n/languages"
import { fill } from "../../i18n/translate"

const NOTICE_KEY = "travelplan-locale-notice"

function browserTag() {
  if (typeof navigator === "undefined") return "en"
  return navigator.language || navigator.languages?.[0] || "en"
}

function browserLabel(tag) {
  const [lang, region] = String(tag || "en").split("-")
  let name = lang
  try {
    name = new Intl.DisplayNames(["en"], { type: "language" }).of(lang) || lang
  } catch {
    name = lang
  }
  return region ? `${name} (${region.toUpperCase()})` : name
}

function readDismissed() {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTICE_KEY) || "[]")
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export default function LanguageMismatchNotice() {
  const { updatePreferences } = useDisplayPreferences()
  const { t, language } = useI18n()
  const [open, setOpen] = useState(false)
  const tag = browserTag()
  const base = String(tag).toLowerCase().split("-")[0]
  const pair = `${base}:${language}`

  useEffect(() => {
    if (!isShippedLanguage(base) || base === language) {
      setOpen(false)
      return
    }
    if (!readDismissed().includes(pair)) setOpen(true)
  }, [base, language, pair])

  function remember() {
    const next = [...new Set([...readDismissed(), pair])]
    try {
      localStorage.setItem(NOTICE_KEY, JSON.stringify(next))
    } catch {
      /* storage can be unavailable */
    }
    setOpen(false)
  }

  if (!open) return null

  const appName = SHIPPED_LANGUAGES.find((item) => item.code === language)?.native || language
  const browserName = browserLabel(tag)

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex justify-center px-4">
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="locale-mismatch-title"
        className="pointer-events-auto w-full max-w-xl rounded-2xl border border-[#d7e5db] bg-white p-4 shadow-[0_16px_40px_rgba(20,60,40,0.16)] dark:border-[#2a5a42] dark:bg-[#173A29]"
      >
        <p id="locale-mismatch-title" className="text-sm leading-relaxed text-[#17352A] dark:text-[#F1F7F1]">
          {fill(t("locale.mismatch"), { browser: browserName, app: appName })}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={remember}
            className="inline-flex min-h-11 items-center rounded-full bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#067a32]"
          >
            {fill(t("locale.continue"), { language: appName })}
          </button>
          <button
            type="button"
            onClick={() => {
              remember()
              updatePreferences({ language: base })
            }}
            className="inline-flex min-h-11 items-center rounded-full border border-[#d7e5db] px-4 text-sm font-semibold text-[#17352A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#166534] dark:border-[#2a5a42] dark:text-[#F1F7F1]"
          >
            {fill(t("locale.switch"), { language: browserName })}
          </button>
        </div>
      </div>
    </div>
  )
}
