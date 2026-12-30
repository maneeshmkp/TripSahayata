import { useFx } from "../../context/FxContext"
import { useI18n } from "../../context/I18nContext"
import { getBudgetTextColor } from "./expenseUtils"

export default function ExpenseSummary({ budget, currency }) {
  const { formatDisplay } = useFx()
  const { t } = useI18n()
  if (!budget) return null

  const { planned, actual, remaining, percentUsed } = budget
  const percentClass = getBudgetTextColor(percentUsed)

  const cards = [
    { label: t("expenses.planned"), value: formatDisplay(planned, currency).label, tone: "default" },
    { label: t("expenses.spent"), value: formatDisplay(actual, currency).label, tone: "default" },
    {
      label: t("expenses.remaining"),
      value: formatDisplay(remaining, currency).label,
      tone: remaining < 0 ? "danger" : "success",
    },
    {
      label: t("expenses.used"),
      value: percentUsed != null ? `${Math.round(percentUsed)}%` : "—",
      tone: "percent",
      percentClass,
    },
  ]

  const toneStyles = {
    default: "border-border/50 bg-card",
    success: "border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20",
    danger: "border-red-200/80 bg-red-50/50 dark:border-red-900/50 dark:bg-red-950/20",
    percent: "border-border/50 bg-card",
  }

  return (
    <div className="grid grid-cols-2 gap-2.5">
      {cards.map((card) => (
        <div
          key={card.label}
          className={`rounded-xl border p-3 shadow-sm ${toneStyles[card.tone]}`}
        >
          <p className="text-xs font-semibold text-muted-foreground">
            {card.label}
          </p>
          <p
            className={`mt-1 text-lg font-semibold tabular-nums leading-tight ${
              card.percentClass || (card.tone === "danger" ? "text-red-700 dark:text-red-300" : card.tone === "success" ? "text-emerald-700 dark:text-emerald-300" : "text-foreground")
            }`}
          >
            {card.value}
          </p>
        </div>
      ))}
    </div>
  )
}
