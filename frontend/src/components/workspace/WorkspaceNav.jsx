"use client"

import { useEffect, useRef } from "react"
import { useI18n } from "../../context/I18nContext"
import { WORKSPACE_TABS } from "./workspaceConfig"

/**
 * Sticky horizontal tab navigation (desktop/tablet), docked under the 4rem site header.
 * Only one tab's content renders at a time, keeping the page short.
 */
export default function WorkspaceNav({ activeTab, onChange }) {
  const scrollRef = useRef(null)
  const { t } = useI18n()

  // Keep the active tab visible horizontally without scrolling the page vertically.
  useEffect(() => {
    const strip = scrollRef.current
    const el = strip?.querySelector('[aria-selected="true"]')
    if (!strip || !el) return
    const left = el.offsetLeft - strip.offsetLeft
    if (left < strip.scrollLeft || left + el.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: Math.max(0, left - 16) })
    }
  }, [activeTab])

  return (
    <div className="sticky top-16 z-40 border-b border-border bg-card">
      <div className="mx-auto max-w-7xl px-2 sm:px-6">
        <div ref={scrollRef} className="no-scrollbar flex items-center gap-0.5 overflow-x-auto" role="tablist" aria-label={t("workspace.sections")}>
          {WORKSPACE_TABS.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => onChange(tab.id)}
                className={`relative inline-flex min-h-12 items-center gap-2 whitespace-nowrap rounded-t-lg px-3 text-[0.9375rem] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4 ${
                  active ? "bg-primary/10 font-semibold text-primary" : "font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? "text-primary" : ""}`} aria-hidden />
                {t(tab.labelKey)}
                {active ? <span className="absolute inset-x-2 -bottom-px h-[3px] rounded-full bg-primary" aria-hidden /> : null}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
