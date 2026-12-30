"use client"

import { useEffect, useMemo, useState } from "react"
import { itineraryAPI } from "../../../services/api"
import { useNavigate } from "react-router-dom"
import { AlertTriangle, RefreshCw } from "lucide-react"
import { useCurrentLocation } from "../../../hooks/useCurrentLocation"
import { useI18n } from "../../../context/I18nContext"
import { buildQuickActions, travelModeLayout } from "../../../utils/travelMode"
import {
  AlertsList,
  CompactTimeline,
  LiveContextPanel,
  LocationCard,
  NowNextCard,
  QuickActions,
  ReadinessCard,
  RecentChanges,
  TravelModeHeader,
  TravelModeSkeleton,
  TripCompleteCard,
} from "../../travelMode/TravelModeSections"

const CLOCK_TICK_MS = 30_000

function TodayMemories({ tripId, dayId }) {
  const [items, setItems] = useState([])
  useEffect(() => {
    if (!tripId || !dayId) return undefined
    let cancelled = false
    itineraryAPI
      .listMemories(tripId, { limit: 12 })
      .then((res) => {
        if (cancelled) return
        const rows = (res.data?.data?.items || [])
          .filter((memory) => String(memory.dayId || "") === String(dayId) && memory.thumbnailUrl)
          .slice(0, 4)
        setItems(rows)
      })
      .catch(() => setItems([]))
    return () => {
      cancelled = true
    }
  }, [tripId, dayId])
  if (!items.length) return null
  return (
    <section>
      <h3 className="text-sm font-semibold text-foreground">Memories from today</h3>
      <ul className="mt-2 grid grid-cols-4 gap-2">
        {items.map((memory) => (
          <li key={memory.id}>
            <img
              src={memory.thumbnailUrl}
              alt={memory.caption || memory.placeName || "Trip memory"}
              className="aspect-square w-full rounded-xl object-cover"
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function TravelModeTab({ ctx }) {
  const { id, itinerary, isAuthenticated, setActiveTab, openAskAi, travelMode } = ctx
  const { t } = useI18n()
  const navigate = useNavigate()
  const { data: view, loading, refreshing, error, refresh } = travelMode
  const deviceLocation = useCurrentLocation()
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS)
    return () => clearInterval(timer)
  }, [])

  const quickActions = useMemo(() => buildQuickActions(view), [view])

  const goTo = (tab, hash) => {
    if (hash) navigate({ hash }, { replace: true })
    setActiveTab(tab)
  }

  const runAction = (action) => {
    if (!action) return
    if (action.kind === "tab" || action.type === "open_tab") return goTo(action.tab || action.target, action.hash)
    if (action.kind === "copilot" || action.type === "find_alternatives") return openAskAi(action.prompt || "")
    if (action.type === "navigate" && action.url) {
      window.open(action.url, "_blank", "noopener,noreferrer")
    }
  }

  if (!isAuthenticated) {
    return (
      <div className="rounded-xl border border-border/60 bg-card p-5 text-sm text-muted-foreground shadow-sm">
        {t("workspace.signInTravel")}
      </div>
    )
  }

  if (loading && !view) return <TravelModeSkeleton />

  if (!view) {
    return (
      <div className="rounded-xl border border-border/60 bg-card p-5 shadow-sm" role="alert">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          {error || t("workspace.travelError")}
        </p>
        <button
          type="button"
          onClick={refresh}
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-muted/60"
        >
          <RefreshCw className="h-4 w-4" />
          Try again
        </button>
      </div>
    )
  }

  const layout = travelModeLayout(view.tripStatus.status)
  const todayItems = view.currentDay?.items || []

  return (
    <div className="space-y-4 overflow-x-hidden pb-[env(safe-area-inset-bottom)]">
      <TravelModeHeader view={view} refreshing={refreshing} onRefresh={refresh} nowMs={nowMs} />

      {error ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
          {error} Showing the last loaded data.
        </p>
      ) : null}

      {layout === "live" ? (
        <NowNextCard view={view} nowMs={nowMs} deviceCoords={deviceLocation.coords} onAskCopilot={openAskAi} />
      ) : null}
      {layout === "pre_trip" ? <ReadinessCard view={view} onGoTo={goTo} /> : null}
      {layout === "complete" ? <TripCompleteCard view={view} onGoTo={goTo} /> : null}

      <AlertsList alerts={view.alerts} onAction={runAction} />

      {layout !== "complete" ? <LiveContextPanel view={view} onGoTo={goTo} /> : null}

      {layout === "live" ? (
        <CompactTimeline items={todayItems} nowMs={nowMs} title={view.tripStatus.dayLabel || "Today"} />
      ) : null}
      {layout === "pre_trip" ? (
        <CompactTimeline items={[view.nextActivity, ...view.upcomingActivities].filter(Boolean)} nowMs={nowMs} title="First plans" />
      ) : null}

      {layout !== "complete" ? <QuickActions actions={quickActions} onAction={runAction} /> : null}

      {layout === "live" ? <LocationCard location={deviceLocation} onRequest={deviceLocation.refreshLocation} /> : null}

      <RecentChanges changes={view.recentChanges} onGoTo={goTo} nowMs={nowMs} />
      <TodayMemories
        tripId={id}
        dayId={itinerary?.days?.find((day) => day.dayNumber === view.currentDay?.dayNumber)?._id}
      />
    </div>
  )
}
