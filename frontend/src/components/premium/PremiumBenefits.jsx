import { Map, Ticket, Plane, FileText, Wallet, Sparkles, LayoutDashboard } from "lucide-react"
import { PREMIUM_BENEFITS, PREMIUM_GREEN as G } from "./premiumCopy"
import { useI18n } from "../../context/I18nContext"

const ICONS = {
  plan: Map,
  book: Ticket,
  flight: Plane,
  docs: FileText,
  expense: Wallet,
  ai: Sparkles,
  workspace: LayoutDashboard,
}

export default function PremiumBenefits() {
  const { t } = useI18n()
  return (
    <section className="mb-12" aria-labelledby="premium-benefits-heading">
      <h2 id="premium-benefits-heading" className="text-center font-heading text-2xl font-semibold text-foreground">
        {t("premium.includes")}
      </h2>
      <p className="mx-auto mt-2 mb-6 max-w-xl text-center text-sm leading-relaxed text-muted-foreground">
        {t("premium.includesLead")}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PREMIUM_BENEFITS.map((b) => {
          const Icon = ICONS[b.id] || Sparkles
          return (
            <li key={b.id} className="rounded-2xl border border-border bg-card px-4 py-4 shadow-sm">
              <div
                className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full"
                style={{ backgroundColor: G.soft, color: G.main }}
              >
                <Icon className="h-4 w-4" aria-hidden />
              </div>
              <h3 className="font-semibold text-foreground">{t(`premium.benefit.${b.id}.title`)}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t(`premium.benefit.${b.id}.description`)}</p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
