"use client"
import { useFx } from "../../../context/FxContext"
import { useI18n } from "../../../context/I18nContext"

import { Sparkles } from "lucide-react"
import ExpenseTracker from "../../expenses/ExpenseTracker"
import BudgetTripPanel from "../../budget/BudgetTripPanel"
import CollapsibleSection from "../CollapsibleSection"
import { DEFAULT_CURRENCY } from "../../../utils/budgetCalculations"

export default function FinanceTab({ ctx }) {
  const { formatDisplay } = useFx()
  const { t } = useI18n()
  const { itinerary, refreshItinerary } = ctx
  const currency = itinerary.budget?.currency || itinerary.budgetInsight?.currency || DEFAULT_CURRENCY
  const budget = itinerary.budget || {}

  return (
    <div className="space-y-6" id="finance">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="tp-h2">{t("workspace.finance")}</h2>
          <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.financeLead")}</p>
        </div>
        {budget.max != null && budget.max !== "" ? (
          <div className="text-right">
            <p className="text-xs text-muted-foreground">{t("workspace.plannedBudget")}</p>
            <p className="text-lg font-bold">{formatDisplay(budget.max, budget.currency || currency).label}</p>
          </div>
        ) : null}
      </div>

      <div id="expenses" className="tp-card p-4 sm:p-5">
        <ExpenseTracker
          itineraryId={itinerary._id}
          defaultCurrency={currency}
          totalDays={itinerary.totalDays || itinerary.days?.length || 1}
          tripTitle={itinerary.title}
        />
      </div>

      <CollapsibleSection
        title="AI Budget Optimizer"
        description="Charts, category breakdown, savings and AI recommendations."
        icon={Sparkles}
        defaultOpen={false}
      >
        <div id="budget">
          <BudgetTripPanel tripId={itinerary._id} tripTitle={itinerary.title} onItineraryRefresh={refreshItinerary} />
        </div>
      </CollapsibleSection>
    </div>
  )
}
