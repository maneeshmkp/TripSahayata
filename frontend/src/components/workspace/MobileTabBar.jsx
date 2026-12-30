"use client"

import { useEffect, useState } from "react"
import { MoreHorizontal, X } from "lucide-react"
import { useI18n } from "../../context/I18nContext"
import { WORKSPACE_TABS, MOBILE_TABS } from "./workspaceConfig"

const ITEM =
  "relative flex min-h-14 flex-col items-center justify-center gap-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"

function Indicator() {
  return <span className="absolute left-1/2 top-0 h-0.5 w-8 -translate-x-1/2 rounded-full bg-primary" aria-hidden />
}

/**
 * Bottom navigation for the trip workspace on phones and tablets. Primary tabs
 * are pinned; the rest live behind a "More" sheet.
 */
export default function MobileTabBar({ activeTab, onChange }) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const { t } = useI18n()
  const primary = WORKSPACE_TABS.filter((t) => MOBILE_TABS.includes(t.id))
  const overflow = WORKSPACE_TABS.filter((t) => !MOBILE_TABS.includes(t.id))
  const overflowActive = overflow.find((t) => t.id === activeTab)

  useEffect(() => {
    if (!sheetOpen) return undefined
    const onKey = (e) => {
      if (e.key === "Escape") setSheetOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [sheetOpen])

  return (
    <>
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_3px_rgba(11,59,36,0.05)]"
        aria-label="Trip sections"
      >
        <div className="grid grid-cols-5">
          {primary.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChange(tab.id)}
                aria-current={active ? "page" : undefined}
                className={`${ITEM} ${active ? "font-semibold text-primary" : "font-medium text-muted-foreground"}`}
              >
                {active ? <Indicator /> : null}
                <Icon className="h-5 w-5" aria-hidden />
                {t(tab.shortLabelKey || tab.labelKey)}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            className={`${ITEM} ${overflowActive ? "font-semibold text-primary" : "font-medium text-muted-foreground"}`}
          >
            {overflowActive ? <Indicator /> : null}
            {overflowActive ? <overflowActive.icon className="h-5 w-5" aria-hidden /> : <MoreHorizontal className="h-5 w-5" aria-hidden />}
            <span className="max-w-full truncate px-1">{overflowActive ? t(overflowActive.shortLabelKey || overflowActive.labelKey) : t("workspace.more")}</span>
          </button>
        </div>
      </nav>

      {sheetOpen ? (
        <div className="lg:hidden fixed inset-0 z-50 flex items-end" onClick={() => setSheetOpen(false)}>
          <div className="absolute inset-0 bg-navy/40" aria-hidden />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("workspace.moreSections")}
            className="relative w-full rounded-t-2xl border-t border-border bg-card p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-foreground">{t("workspace.moreSections")}</h2>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label={t("workspace.close")}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {overflow.map((tab) => {
                const Icon = tab.icon
                const active = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      onChange(tab.id)
                      setSheetOpen(false)
                    }}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-[4.5rem] flex-col items-center justify-center gap-1.5 rounded-xl border p-3 text-sm font-medium ${
                      active ? "border-primary bg-primary/5 text-primary" : "border-border text-foreground hover:bg-muted"
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden />
                    {t(tab.labelKey)}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
