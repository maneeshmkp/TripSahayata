"use client"
import { useFx } from "../../context/FxContext"

import { Cloud, Bell, CalendarClock, Wallet, MessageCircle, Loader2, ArrowRight } from "lucide-react"
import WeatherBadge from "../WeatherBadge"
import { DEFAULT_CURRENCY } from "../../utils/budgetCalculations"
import { formatTempRange } from "../../utils/weatherLogic"

function PanelSection({ icon: Icon, title, action, children }) {
  return (
    <section className="px-4 py-4">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Icon className="h-4 w-4 text-primary" aria-hidden />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function PanelLink({ label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mr-2 inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[0.8125rem] font-semibold text-primary hover:bg-primary/5"
    >
      {label}
      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
}

/**
 * Trip Context Panel — a single sticky rail with glanceable context only.
 * Full modules live inside their tabs.
 */
export default function TripRightSidebar({
  itinerary,
  currency,
  forecastByDay,
  weatherLoading,
  todayActivities = [],
  travelModeData = null,
  onAskAi,
  onGoTo,
}) {
  const { formatDisplay } = useFx()
  const firstWeather = forecastByDay?.size ? Array.from(forecastByDay.entries())[0][1] : null
  const tripStatus = travelModeData?.tripStatus?.status
  const live = tripStatus === "active" || tripStatus === "travel_day"
  const planTitle = live ? `Today · ${travelModeData.tripStatus.dayLabel}` : tripStatus === "upcoming" ? "Day 1 plan" : "Today's plan"
  const alertCount = travelModeData?.alerts?.items?.length || 0
  const hasBudget = itinerary.budget?.max != null && itinerary.budget?.max !== ""

  return (
    <aside className="hidden w-72 shrink-0 xl:block" aria-label="Trip context">
      <div className="sticky top-32 space-y-3">
        <div className="tp-card divide-y divide-border overflow-hidden">
          <PanelSection icon={CalendarClock} title={planTitle} action={<PanelLink label="Schedule" onClick={() => onGoTo?.("schedule")} />}>
            {todayActivities.length ? (
              <ul className="space-y-1">
                {todayActivities.slice(0, 4).map((a, i) => (
                  <li
                    key={a._id || i}
                    title={a.name}
                    className={`flex gap-2 text-sm ${a.skipped ? "text-muted-foreground line-through" : "text-foreground"}`}
                  >
                    <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{a.time || "—"}</span>
                    <span className="min-w-0 truncate">{a.name}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing planned for this day.</p>
            )}
          </PanelSection>

          <PanelSection icon={Cloud} title="Weather">
            {weatherLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Checking the forecast…
              </p>
            ) : firstWeather ? (
              <ul className="space-y-1.5">
                {Array.from(forecastByDay.entries())
                  .slice(0, 4)
                  .map(([dayNum, w]) => (
                    <li key={dayNum} className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-muted-foreground">Day {dayNum}</span>
                      <WeatherBadge condition={w.condition} label={w.label} temp={formatTempRange(w)} />
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No forecast yet.</p>
            )}
          </PanelSection>

          <PanelSection icon={Wallet} title="Budget" action={<PanelLink label="Finance" onClick={() => onGoTo?.("finance")} />}>
            <p className="text-xl font-semibold tabular-nums text-foreground">
              {hasBudget ? formatDisplay(itinerary.budget.max, itinerary.budget.currency || currency || DEFAULT_CURRENCY).label : "Not set"}
            </p>
            {hasBudget ? <p className="text-[0.8125rem] text-muted-foreground">Planned total</p> : null}
          </PanelSection>

          <section className="px-4 py-3">
            <button
              type="button"
              onClick={() => onGoTo?.("travel")}
              className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              <Bell className="h-4 w-4 text-primary" aria-hidden />
              Alerts
              {alertCount ? (
                <span className="ml-auto rounded-full bg-warning-soft px-2 text-xs font-semibold text-warning">
                  {alertCount}
                  <span className="sr-only"> active alerts</span>
                </span>
              ) : (
                <span className="ml-auto text-[0.8125rem] text-muted-foreground">None</span>
              )}
            </button>
          </section>
        </div>

        <button
          type="button"
          onClick={onAskAi}
          className="tp-ai-surface flex min-h-12 w-full items-center gap-2 px-4 text-sm font-semibold text-primary hover:border-primary/40"
        >
          <MessageCircle className="h-4 w-4" aria-hidden />
          Ask Copilot about this trip
          <ArrowRight className="ml-auto h-4 w-4" aria-hidden />
        </button>
      </div>
    </aside>
  )
}
