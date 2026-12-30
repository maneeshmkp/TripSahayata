"use client"
import { useFx } from "../../context/FxContext"

import {
  ArrowLeft,
  MapPin,
  Calendar,
  Clock,
  Heart,
  Share2,
  Download,
  Loader2,
  Route,
  MessageCircle,
  Star,
} from "lucide-react"
import DestinationHeroImage from "../DestinationHeroImage"
import WeatherBadge from "../WeatherBadge"
import StatusBadge from "../ui/StatusBadge"
import { tpButtonClass } from "../ui/buttonStyles"
import { DEFAULT_CURRENCY } from "../../utils/budgetCalculations"
import { formatTempRange } from "../../utils/weatherLogic"
import { deriveTripStatus } from "./workspaceConfig"

const STATUS_TONES = {
  upcoming: "info",
  active: "success",
  completed: "neutral",
  planned: "warning",
}

function HeroStat({ label, value }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted/60 px-3 py-2.5">
      <p className="text-[0.8125rem] text-muted-foreground">{label}</p>
      <div className="mt-0.5 truncate text-[0.9375rem] font-semibold text-foreground">{value}</div>
    </div>
  )
}

export default function TripHero({
  itinerary,
  onBack,
  currency,
  firstDayWeather,
  saved,
  saveLoading,
  onSave,
  onShare,
  onExportPdf,
  pdfLoading,
  onOptimize,
  optimizeLoading,
  onAskAi,
  canEdit,
}) {
  const { formatDisplay } = useFx()
  const status = deriveTripStatus(itinerary)
  const budget = itinerary.budget || {}
  const money = (value, cur) => formatDisplay(value, cur || currency || DEFAULT_CURRENCY).label

  return (
    <div className="relative">
      <div className="relative overflow-hidden sm:rounded-b-3xl">
        <DestinationHeroImage
          itinerary={itinerary}
          destination={itinerary.destination}
          title={itinerary.title}
          tags={itinerary.tags}
          coverImage={itinerary.coverImage}
          heightClass="h-52 sm:h-64 lg:h-72"
          roundedClass="rounded-none sm:rounded-b-3xl"
          priority
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[rgba(7,26,18,0.88)] via-[rgba(11,59,36,0.42)] to-[rgba(11,59,36,0.08)] sm:rounded-b-3xl"
          aria-hidden
        />

        <div className="absolute inset-x-0 top-0 p-4 sm:p-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[rgba(7,26,18,0.55)] px-4 text-sm font-medium text-white hover:bg-[rgba(7,26,18,0.75)] focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back
          </button>
        </div>

        <div className="absolute inset-x-0 bottom-0 p-4 pb-10 sm:p-6 sm:pb-12">
          <div className="mx-auto max-w-7xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <StatusBadge tone={STATUS_TONES[status.key] || "warning"} className="border-transparent">
                {status.label}
              </StatusBadge>
              {itinerary.isRecommended ? (
                <StatusBadge tone="accent" icon={Star} className="border-transparent bg-white/95 text-accent">
                  Recommended
                </StatusBadge>
              ) : null}
            </div>
            <h1 className="font-heading text-[1.75rem] font-semibold leading-tight text-white sm:text-[2.5rem]">
              {itinerary.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.9375rem] text-white/90">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4" aria-hidden />
                {itinerary.destination}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4" aria-hidden />
                {itinerary.numberOfNights} nights · {itinerary.totalDays} days
              </span>
              {itinerary.bestTimeToVisit ? (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4" aria-hidden />
                  Best in {itinerary.bestTimeToVisit}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-auto -mt-6 max-w-7xl px-4 sm:px-6">
        <div className="tp-card p-4 sm:p-5">
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <HeroStat label="Duration" value={`${itinerary.totalDays} days`} />
            <HeroStat label="Travelers" value={itinerary.travelers ? `${itinerary.travelers}` : "Just you"} />
            <HeroStat
              label="Weather"
              value={
                firstDayWeather ? (
                  <WeatherBadge
                    condition={firstDayWeather.condition}
                    label={firstDayWeather.label}
                    temp={formatTempRange(firstDayWeather)}
                  />
                ) : (
                  <span className="font-medium text-muted-foreground">Not yet</span>
                )
              }
            />
            <HeroStat
              label="Budget"
              value={
                budget.max != null && budget.max !== ""
                  ? money(budget.max, budget.currency)
                  : budget.min
                    ? money(budget.min, budget.currency)
                    : <span className="font-medium text-muted-foreground">Not set</span>
              }
            />
            <HeroStat
              label="Activities est."
              value={
                itinerary.budgetInsight?.totalBudget
                  ? money(itinerary.budgetInsight.totalBudget, itinerary.budgetInsight.currency)
                  : <span className="font-medium text-muted-foreground">—</span>
              }
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={saveLoading}
              aria-pressed={Boolean(saved)}
              className={tpButtonClass({
                variant: saved ? "danger" : "secondary",
                size: "md",
              })}
            >
              {saveLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Heart className={`h-4 w-4 ${saved ? "fill-current" : ""}`} aria-hidden />
              )}
              {saved ? "Saved" : "Save"}
            </button>

            <button type="button" onClick={onShare} className={tpButtonClass({ variant: "secondary" })}>
              <Share2 className="h-4 w-4" aria-hidden />
              Share
            </button>

            <button type="button" onClick={onExportPdf} disabled={pdfLoading} className={tpButtonClass({ variant: "secondary" })}>
              {pdfLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
              <span className="hidden sm:inline">Export</span> PDF
            </button>

            {canEdit ? (
              <button
                type="button"
                onClick={onOptimize}
                disabled={optimizeLoading}
                className={tpButtonClass({ variant: "secondary", className: "border-primary/30 text-primary" })}
              >
                {optimizeLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Route className="h-4 w-4" aria-hidden />}
                Optimize route
              </button>
            ) : null}

            <button type="button" onClick={onAskAi} className={tpButtonClass({ className: "w-full sm:ml-auto sm:w-auto" })}>
              <MessageCircle className="h-4 w-4" aria-hidden />
              Ask AI about this trip
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
