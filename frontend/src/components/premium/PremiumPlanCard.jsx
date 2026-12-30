import { CheckCircle2 } from "lucide-react"
import { useDisplayPreferences } from "../../context/DisplayPreferencesContext"
import { useI18n } from "../../context/I18nContext"
import { isRecommendedPlan } from "../../utils/premiumPlanUi"
import { fill } from "../../i18n/translate.js"
import {
  PREMIUM_GREEN as G,
  formatInrFromPaise,
  monthlyPaise,
  planShortName,
} from "./premiumCopy"

export default function PremiumPlanCard({
  plan,
  selected = false,
  disabled = false,
  ctaLabel,
  onChoose,
}) {
  const { preferences } = useDisplayPreferences()
  const { t } = useI18n()
  const key = plan?.planKey || String(plan?.code || "").replace(/^premium_/, "")
  const shortName =
    key === "annual"
      ? t("premium.plan.annual")
      : key === "half_yearly"
        ? t("premium.plan.halfYearly")
        : key === "quarterly"
          ? t("premium.plan.quarterly")
          : planShortName(plan)
  const popular = isRecommendedPlan(plan) || plan?.recommended
  const save = plan?.saveVsQuarterlyYearPaise
  const half = key === "half_yearly"

  return (
    <article
      className={`relative flex h-full flex-col rounded-2xl border bg-card p-6 shadow-sm ${
        popular ? "border-primary bg-primary/5" : half ? "border-[#16805a]/35" : "border-border"
      }`}
      aria-current={selected ? "true" : undefined}
    >
      {popular ? (
        <p
          className="mb-3 inline-flex w-fit rounded-full px-2.5 py-1 text-xs font-semibold text-white"
          style={{ backgroundColor: G.fill, color: G.onFill }}
        >
          {t("premium.mostPopular")}
        </p>
      ) : (
        <p className="mb-3 text-sm text-transparent select-none" aria-hidden>
          .
        </p>
      )}

      <h3 className="text-lg font-semibold text-foreground">{shortName}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{fill(t("premium.months"), { count: plan.durationMonths })}</p>

      <p className="mt-5 text-4xl font-bold tracking-tight text-foreground">{formatInrFromPaise(plan.amount)}</p>
      {preferences.currency !== "INR" ? (
        <p className="mt-1 text-sm font-medium text-[#166534] dark:text-[#2F9B69]">{t("preferences.paymentCurrency")}</p>
      ) : null}
      <p className="mt-1 text-sm text-muted-foreground">≈ {formatInrFromPaise(monthlyPaise(plan))} {t("premium.perMonth")}</p>
      {save ? (
        <p className="mt-2 text-sm font-semibold" style={{ color: G.main }}>
          {fill(t("premium.saveVs"), { amount: formatInrFromPaise(save) })}
        </p>
      ) : (
        <p className="mt-2 text-sm text-transparent select-none" aria-hidden>
          Save
        </p>
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => onChoose?.(plan)}
        aria-pressed={selected}
        className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-full px-4 text-sm font-semibold transition disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        style={
          popular || selected
            ? { backgroundColor: G.fill, color: G.onFill }
            : { backgroundColor: "transparent", border: `2px solid ${G.main}`, color: G.main }
        }
      >
        {ctaLabel || fill(t("premium.chooseNamed"), { name: shortName })}
      </button>

      <ul className="mt-5 space-y-2 border-t border-border pt-4">
        {["itineraries", "bookings", "flights", "documents", "expenses", "ai"].map((id) => (
          <li key={id} className="flex gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: G.main }} aria-hidden />
            {t(`premium.feature.${id}`)}
          </li>
        ))}
      </ul>
    </article>
  )
}
