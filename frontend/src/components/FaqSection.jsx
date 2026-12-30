"use client"

import { useState } from "react"
import { Plus, Minus } from "lucide-react"
import { useI18n } from "../context/I18nContext"

const FAQ_ITEMS = [1, 2, 3, 4, 5, 6, 7]

function FaqSection() {
  const { t } = useI18n()
  const [open, setOpen] = useState(0)

  const toggle = (i) => {
    setOpen((prev) => (prev === i ? -1 : i))
  }

  return (
    <section className="bg-muted/20 py-20 md:py-28">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-10 text-center md:mb-12">
          <h2 className="type-section-title text-3xl sm:text-4xl">
            {t("home.faqTitle")}
          </h2>
          <p className="type-lead mx-auto mt-3 max-w-3xl lg:text-xl">
            {t("home.faqLead")}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card px-2 py-2 shadow-sm sm:px-4 md:px-8 lg:px-12">
          {FAQ_ITEMS.map((item) => {
            const isOpen = open === item - 1
            return (
              <div key={item} className="px-3 sm:px-4 md:px-2">
                <button
                  type="button"
                  onClick={() => toggle(item - 1)}
                  className="flex w-full items-start justify-between gap-6 py-5 text-left transition hover:bg-muted/30 sm:gap-8 sm:py-6 md:py-6"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${item}`}
                  id={`faq-trigger-${item}`}
                >
                  <span className="font-body text-base font-semibold leading-snug text-foreground sm:text-lg md:text-xl">
                    {t(`home.faq.${item}.q`)}
                  </span>
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground">
                    {isOpen ? <Minus className="h-5 w-5" strokeWidth={2} aria-hidden /> : <Plus className="h-5 w-5" strokeWidth={2} aria-hidden />}
                  </span>
                </button>
                <div
                  id={`faq-panel-${item}`}
                  role="region"
                  aria-labelledby={`faq-trigger-${item}`}
                  className={`grid min-h-0 transition-[grid-template-rows] duration-300 ease-out ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
                >
                  <div className="min-h-0 overflow-hidden">
                    <p className="type-body pb-6 pr-2 md:max-w-4xl">
                      {t(`home.faq.${item}.a`)}
                    </p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

export default FaqSection
