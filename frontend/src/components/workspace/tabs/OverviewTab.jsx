"use client"
import { useFx } from "../../../context/FxContext"
import { useI18n } from "../../../context/I18nContext"

import { Link } from "react-router-dom"
import {
  CalendarClock,
  Cloud,
  Wallet,
  Plane,
  ShieldCheck,
  Sparkles,
  Receipt,
  Ticket,
  Bell,
  ArrowRight,
  Settings2,
  Loader2,
  Copy,
  Tag,
  FolderLock,
} from "lucide-react"
import WeatherBadge from "../../WeatherBadge"
import CollaboratePanel from "../../CollaboratePanel"
import ItineraryQuickEdit from "../../ItineraryQuickEdit"
import DownloadOfflineButton from "../../offline/DownloadOfflineButton"
import CollapsibleSection from "../CollapsibleSection"
import Card, { CardHeader } from "../../ui/Card"
import StatusBadge from "../../ui/StatusBadge"
import { DEFAULT_CURRENCY } from "../../../utils/budgetCalculations"
import { formatTempRange } from "../../../utils/weatherLogic"
import { categoryIcon, deriveTripStatus, featuredDayNumber } from "../workspaceConfig"
import { countVisitedPlaces } from "../../../utils/tripMemories"
import { itineraryAPI } from "../../../services/api"
import { useEffect, useState } from "react"
import { TravelModeStrip } from "../../travelMode/TravelModeSections"

const STATUS_TONES = { upcoming: "info", active: "success", completed: "neutral", planned: "warning" }

function GoLink({ onClick, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mr-2 inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-primary hover:bg-primary/5"
    >
      {label}
      <ArrowRight className="h-4 w-4" aria-hidden />
    </button>
  )
}

function Row({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="text-[0.9375rem] text-muted-foreground">{label}</dt>
      <dd className="text-[0.9375rem] font-semibold tabular-nums text-foreground">{value}</dd>
    </div>
  )
}

function Shortcut({ icon: Icon, label, hint, onClick, to }) {
  const inner = (
    <>
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-[0.9375rem] font-semibold text-foreground">{label}</span>
        <span className="block truncate text-[0.8125rem] text-muted-foreground">{hint}</span>
      </span>
    </>
  )
  const cls = "tp-card tp-card-interactive flex min-h-[4.25rem] items-center gap-3 p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  return to ? (
    <Link to={to} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  )
}

export default function OverviewTab({ ctx }) {
  const { formatDisplay } = useFx()
  const { t } = useI18n()
  const {
    id,
    itinerary,
    setItinerary,
    isAuthenticated,
    canEdit,
    setActiveTab,
    forecastByDay,
    availabilityFlights,
    openAskAi,
    showSuccess,
    showError,
    publicShareUrl,
    handleCopyPublicLink,
    copyLinkLoading,
    handleRefreshCoverImage,
    coverRefreshLoading,
    travelMode,
  } = ctx

  const currency = itinerary.budget?.currency || itinerary.budgetInsight?.currency || DEFAULT_CURRENCY
  const status = deriveTripStatus(itinerary)
  const todayNumber = featuredDayNumber(itinerary, travelMode?.data)
  const todayDay = itinerary.days?.find((d) => d.dayNumber === todayNumber) || itinerary.days?.[0]
  const todayWeather = forecastByDay?.get(todayDay?.dayNumber)
  const upcomingFlight = Array.isArray(availabilityFlights) && availabilityFlights.length ? availabilityFlights[0] : null
  const budget = itinerary.budget || {}
  const insightCurrency = itinerary.budgetInsight?.currency || currency
  const planned =
    budget.max != null && budget.max !== ""
      ? formatDisplay(budget.max, budget.currency || currency).label
      : budget.min
        ? formatDisplay(budget.min, budget.currency || currency).label
        : null
  const activities = todayDay?.activities || []
  const places = countVisitedPlaces(itinerary)
  const [memoryTotal, setMemoryTotal] = useState(null)
  useEffect(() => {
    if (!id || !isAuthenticated) return undefined
    let active = true
    itineraryAPI
      .listMemories(id, { limit: 1 })
      .then((res) => {
        if (active) setMemoryTotal(res.data?.data?.total ?? 0)
      })
      .catch(() => {
        if (active) setMemoryTotal(null)
      })
    return () => {
      active = false
    }
  }, [id, isAuthenticated])
  const dayHeading = status.key === "active" ? `Today · Day ${todayDay?.dayNumber || 1}` : `Day ${todayDay?.dayNumber || 1} plan`

  return (
    <div className="space-y-6">
      <div>
        <h2 className="tp-h2">{t("workspace.overview")}</h2>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("workspace.overviewLead")}</p>
      </div>

      <Card>
        <p className="text-sm font-semibold text-foreground">
          {status.label}
          {places.visited ? ` · ${places.visited} ${places.visited === 1 ? "place" : "places"} visited` : ` · ${places.planned} ${places.planned === 1 ? "place" : "places"} planned`}
          {memoryTotal != null ? ` · ${memoryTotal} ${memoryTotal === 1 ? "memory" : "memories"}` : ""}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810]" onClick={() => setActiveTab("schedule")}>
            View journey
          </button>
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={() => setActiveTab("memories")}>
            View memories
          </button>
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-semibold" onClick={() => setActiveTab("story")}>
            Read story
          </button>
        </div>
      </Card>

      <TravelModeStrip data={travelMode?.data} onOpen={() => setActiveTab("travel")} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader
            icon={CalendarClock}
            title={dayHeading}
            description={activities.length ? `${activities.length} ${activities.length === 1 ? "stop" : "stops"} planned` : null}
            action={<GoLink label={t("workspace.schedule")} onClick={() => setActiveTab("schedule")} />}
          />
          {activities.length ? (
            <ol className="divide-y divide-border">
              {activities.slice(0, 5).map((a) => (
                <li key={a._id} className="flex min-h-11 items-center gap-3 py-2">
                  <span className="text-lg leading-none" aria-hidden>
                    {categoryIcon(a.category)}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-[0.9375rem] ${a.skipped ? "text-muted-foreground line-through" : "text-foreground"}`}
                  >
                    {a.name}
                    {a.skipped ? <span className="sr-only"> (skipped)</span> : null}
                  </span>
                  {a.time ? <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{a.time}</span> : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-[0.9375rem] text-muted-foreground">
              Nothing planned for this day yet.{" "}
              <button type="button" onClick={() => setActiveTab("schedule")} className="font-semibold text-primary hover:underline">
                Add activities
              </button>
            </p>
          )}
          {activities.length > 5 ? (
            <p className="mt-2 text-sm text-muted-foreground">+{activities.length - 5} more in the schedule</p>
          ) : null}
        </Card>

        <Card>
          <CardHeader icon={Cloud} title={t("workspace.weather")} />
          {todayWeather ? (
            <div className="space-y-3">
              <WeatherBadge condition={todayWeather.condition} label={todayWeather.label} temp={formatTempRange(todayWeather)} />
              <ul className="grid grid-cols-3 gap-2">
                {Array.from(forecastByDay?.entries() || [])
                  .slice(0, 3)
                  .map(([dayNum, w]) => (
                    <li key={dayNum} className="rounded-xl bg-muted/60 p-2 text-center">
                      <p className="text-xs text-muted-foreground">Day {dayNum}</p>
                      <p className="truncate text-sm font-medium text-foreground">{w.condition}</p>
                    </li>
                  ))}
              </ul>
            </div>
          ) : (
            <p className="text-[0.9375rem] text-muted-foreground">The forecast appears closer to your travel dates.</p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader icon={Wallet} title={t("workspace.budget")} action={<GoLink label={t("workspace.finance")} onClick={() => setActiveTab("finance")} />} />
          <dl className="divide-y divide-border">
            <Row label="Planned" value={planned || <span className="font-medium text-muted-foreground">Not set</span>} />
            {itinerary.budgetInsight?.totalBudget ? (
              <Row label="Activities est." value={formatDisplay(itinerary.budgetInsight.totalBudget, insightCurrency).label} />
            ) : null}
            {itinerary.budgetInsight?.costPerDay ? (
              <Row label="Avg per day" value={formatDisplay(itinerary.budgetInsight.costPerDay, insightCurrency).label} />
            ) : null}
          </dl>
        </Card>

        <Card>
          <CardHeader icon={Plane} title={t("workspace.nextFlight")} action={<GoLink label={t("workspace.transport")} onClick={() => setActiveTab("transport")} />} />
          {upcomingFlight ? (
            <div>
              <p className="text-[0.9375rem] font-semibold text-foreground">
                {upcomingFlight.airline || upcomingFlight.name || "Flight option"}
              </p>
              <p className="text-[0.9375rem] text-muted-foreground">
                {upcomingFlight.from || itinerary.destination}
                {upcomingFlight.to ? ` → ${upcomingFlight.to}` : ""}
              </p>
              {upcomingFlight.price != null ? (
                <p className="mt-2 text-lg font-semibold tabular-nums">{formatDisplay(upcomingFlight.price, upcomingFlight.currency || currency).label}</p>
              ) : null}
            </div>
          ) : (
            <p className="text-[0.9375rem] text-muted-foreground">No flights on this trip yet.</p>
          )}
        </Card>

        <Card className="sm:col-span-2 lg:col-span-1">
          <CardHeader icon={ShieldCheck} title={t("workspace.tripHealth")} action={<GoLink label={t("workspace.ai")} onClick={() => setActiveTab("ai")} />} />
          <StatusBadge tone={STATUS_TONES[status.key] || "warning"}>{status.label}</StatusBadge>
          <p className="mt-2 text-[0.9375rem] text-muted-foreground">
            Run a risk check across weather, budget, documents, bookings and schedule conflicts.
          </p>
        </Card>
      </div>

      <section aria-labelledby="overview-shortcuts">
        <h3 id="overview-shortcuts" className="sr-only">
          Shortcuts
        </h3>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <Shortcut icon={Ticket} label={t("workspace.bookings")} hint={t("workspace.bookingsLead")} onClick={() => setActiveTab("bookings")} />
          <Shortcut icon={Receipt} label={t("navigation.expenses")} hint={t("workspace.financeLead")} onClick={() => setActiveTab("finance")} />
          <Shortcut icon={FolderLock} label={t("workspace.documents")} hint={t("documents.description")} onClick={() => setActiveTab("documents")} />
          <Shortcut icon={Bell} label={t("workspace.alerts")} hint={t("navigation.notifications")} to="/notifications" />
        </div>
      </section>

      <section className="tp-ai-surface p-4 sm:p-5" aria-labelledby="overview-ai">
        <h3 id="overview-ai" className="mb-3 flex items-center gap-2 text-base font-semibold text-foreground">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden />
          {t("workspace.askAi")}
        </h3>
        <div className="flex flex-wrap gap-2">
          {["What should I do today?", "Is my trip safe?", "How can I save money?", "Optimize my schedule"].map((q) => (
            <button key={q} type="button" onClick={() => openAskAi(q)} className="tp-ai-chip">
              {q}
            </button>
          ))}
        </div>
      </section>

      <CollapsibleSection
        title="Trip tools"
        description="Edit details, invite collaborators, and export or share."
        icon={Settings2}
        defaultOpen={false}
        allowFullscreen={false}
      >
        <div className="space-y-4">
          <ItineraryQuickEdit
            itinerary={itinerary}
            canEdit={canEdit}
            onSaved={(data) => setItinerary(data)}
            showSuccess={showSuccess}
            showError={showError}
          />
          <CollaboratePanel
            itineraryId={id}
            collaboration={itinerary?.collaboration}
            isAuthenticated={isAuthenticated}
            onUpdated={(collab) => setItinerary((prev) => (prev ? { ...prev, collaboration: collab } : prev))}
            showSuccess={showSuccess}
            showError={showError}
          />
          <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
            <DownloadOfflineButton tripId={itinerary._id} className="w-full justify-center py-2.5 text-sm" />
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={publicShareUrl}
                className="min-h-11 min-w-0 flex-1 truncate rounded-lg border border-border bg-card px-3 text-sm text-muted-foreground"
                aria-label="Public itinerary link"
              />
              <button
                type="button"
                onClick={handleCopyPublicLink}
                disabled={copyLinkLoading || !publicShareUrl}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted disabled:opacity-60"
              >
                {copyLinkLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                <span className="hidden sm:inline">Copy</span>
                <span className="sr-only sm:hidden">Copy link</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleRefreshCoverImage}
              disabled={coverRefreshLoading}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted disabled:opacity-60"
            >
              {coverRefreshLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Tag className="h-4 w-4" aria-hidden />}
              Refresh cover image
            </button>
          </div>
        </div>
      </CollapsibleSection>
    </div>
  )
}
