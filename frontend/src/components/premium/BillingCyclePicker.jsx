import { Ticket } from "lucide-react"
import { isRecommendedPlan } from "../../utils/premiumPlanUi"
import {
  PREMIUM_GREEN as G,
  cycleTitle,
  formatInrFromPaise,
  monthlyPaise,
  sortPlansForBilling,
} from "./premiumCopy"

export default function BillingCyclePicker({ plans, selectedCode, onSelect, disabled }) {
  const list = sortPlansForBilling(plans)

  return (
    <div className="space-y-3" role="radiogroup" aria-label="Billing cycle">
      {list.map((plan) => {
        const selected = selectedCode === plan.code
        const popular = isRecommendedPlan(plan) || plan.recommended
        const save = plan.saveVsQuarterlyYearPaise
        return (
          <button
            key={plan.code}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onSelect?.(plan.code)}
            className={`w-full rounded-xl border-2 bg-card px-4 py-4 text-left text-foreground transition focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-70 ${
              selected ? "border-primary bg-primary/5" : "border-border"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">{cycleTitle(plan)}</span>
                  {popular ? (
                    <span
                      className="text-xs font-bold text-[#062810] px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: G.fill }}
                    >
                      Best Value
                    </span>
                  ) : null}
                  {save ? (
                    <span
                      className="text-xs font-bold px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: G.soft, color: G.text }}
                    >
                      Save {formatInrFromPaise(save)}
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-xl font-bold text-foreground">
                  {formatInrFromPaise(monthlyPaise(plan))}
                  <span className="text-sm font-medium text-muted-foreground"> / month</span>
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatInrFromPaise(plan.amount)} billed {plan.billingLabel || "once"}
                </p>
                {selected && popular ? (
                  <div className="mt-3 flex gap-2 rounded-lg border border-primary/15 bg-primary/10 px-3 py-2 text-sm text-foreground">
                    <Ticket className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                    <span>
                      Best value: full year of Premium for {formatInrFromPaise(plan.amount)}. No
                      automatic renewal.
                    </span>
                  </div>
                ) : null}
              </div>
              <span
                className="mt-1 h-5 w-5 shrink-0 rounded-full border-2 flex items-center justify-center"
                style={{ borderColor: selected ? G.main : "#cbd5e1" }}
                aria-hidden
              >
                {selected ? (
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: G.fill }} />
                ) : null}
              </span>
            </div>
          </button>
        )
      })}
    </div>
  )
}
