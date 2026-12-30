import { useI18n } from "../../context/I18nContext"

const FAQ_IDS = ["1", "2", "3", "4", "5", "6", "7"]

export default function PremiumFaq() {
  const { t } = useI18n()
  return (
    <section className="mt-12" aria-labelledby="premium-faq-heading">
      <h2 id="premium-faq-heading" className="font-heading text-2xl font-semibold text-foreground">
        {t("premium.faqTitle")}
      </h2>
      <div className="mt-4 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {FAQ_IDS.map((id) => (
          <details key={id} className="group px-4 py-1">
            <summary className="cursor-pointer list-none py-3 text-base font-semibold text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
              <span className="flex items-center justify-between gap-3">
                {t(`premium.faq.${id}.q`)}
                <span className="text-muted-foreground group-open:rotate-45" aria-hidden>
                  +
                </span>
              </span>
            </summary>
            <p className="pb-4 text-sm leading-relaxed text-muted-foreground">{t(`premium.faq.${id}.a`)}</p>
          </details>
        ))}
      </div>
    </section>
  )
}
