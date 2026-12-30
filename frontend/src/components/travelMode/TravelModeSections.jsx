"use client"
import { useFx } from "../../context/FxContext"

import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Cloud,
  CloudOff,
  Compass,
  FolderLock,
  History,
  Hotel,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Ticket,
  Wallet,
} from "lucide-react"
import StatusBadge from "../ui/StatusBadge"
import { useI18n } from "../../context/I18nContext"
import {
  ALERT_LABEL,
  ALERT_TONE,
  SEVERITY_TONE,
  bookingStatusLabel,
  distanceFromDevice,
  entryTypeLabel,
  formatDuration,
  freshnessLabel,
  headlineFor,
  minutesUntil,
  progressThrough,
  startsInLabel,
} from "../../utils/travelMode"

const CARD = "rounded-xl border border-border/60 bg-card p-4 shadow-sm sm:p-5"
const EYEBROW = "text-[0.8125rem] font-semibold text-secondary"

function Freshness({ dataSource, ageMinutes }) {
  const tone = dataSource === "live" ? "emerald" : dataSource === "unavailable" ? "slate" : "amber"
  return <StatusBadge tone={tone}>{freshnessLabel(dataSource, ageMinutes)}</StatusBadge>
}

export function TravelModeSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading Travel Mode">
      {[0, 1, 2].map((i) => (
        <div key={i} className={`${CARD} animate-pulse`}>
          <div className="h-3 w-24 rounded bg-muted" />
          <div className="mt-3 h-6 w-2/3 rounded bg-muted" />
          <div className="mt-2 h-4 w-1/2 rounded bg-muted" />
        </div>
      ))}
    </div>
  )
}

export function TravelModeHeader({ view, refreshing, onRefresh, nowMs }) {
  const { t } = useI18n()
  const status = view.tripStatus
  const updatedMinutes = -minutesUntil(view.lastUpdated, nowMs)
  const subtitle = [status.dayLabel, status.dateLabel, status.localTime ? `${status.localTime} local` : null]
    .filter(Boolean)
    .join(" · ")
  return (
    <header className={`${CARD} relative overflow-hidden`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`${EYEBROW} text-primary`}>{t("navigation.travelMode")}</span>
        <StatusBadge tone={SEVERITY_TONE[status.severity] || "sky"}>{headlineFor(status.severity)}</StatusBadge>
        <StatusBadge tone="slate">{status.label}</StatusBadge>
      </div>
      <h2 className="mt-2 break-words font-heading text-2xl font-semibold leading-tight text-foreground sm:text-3xl">
        {view.trip.destination || view.trip.title}
      </h2>
      {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
      {status.timezone?.source === "destination" && status.timezone.cached ? (
        <p className="mt-1 text-xs text-muted-foreground">Using the last known destination time zone while weather is offline.</p>
      ) : null}
      {status.timezone?.source === "device" ? (
        <p className="mt-1 text-xs text-muted-foreground">Times use your device time zone until the destination zone is known.</p>
      ) : null}
      {status.timezone?.source === "assumed" ? (
        <p className="mt-1 text-xs text-muted-foreground">Times are shown in UTC. Destination time zone unavailable.</p>
      ) : null}
      <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
        <span>{updatedMinutes <= 1 ? "Updated just now" : `Updated ${formatDuration(updatedMinutes)} ago`}</span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 font-medium text-primary hover:bg-primary/5 disabled:opacity-60"
          aria-label="Refresh Travel Mode"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>
    </header>
  )
}

function EntryMeta({ entry }) {
  const bits = [
    entryTypeLabel(entry.type),
    entry.durationMinutes
      ? `${formatDuration(entry.durationMinutes)}${entry.durationEstimated ? " (estimated)" : ""}`
      : null,
  ].filter(Boolean)
  return <p className="text-xs text-muted-foreground">{bits.join(" · ")}</p>
}

function BookingChip({ entry }) {
  if (entry.source !== "booking") return null
  const tone = entry.status === "pending" ? "amber" : entry.status === "confirmed" || entry.status === "completed" ? "emerald" : "slate"
  return <StatusBadge tone={tone}>{bookingStatusLabel(entry)}</StatusBadge>
}

export function NowNextCard({ view, nowMs, deviceCoords, onAskCopilot }) {
  const current = view.currentActivity
  const next = view.nextActivity
  const travel = view.travelStatus
  const progress = current ? progressThrough(current, nowMs) : null
  const startsIn = next ? startsInLabel(minutesUntil(next.startAt, nowMs)) : null
  const deviceKm = next ? distanceFromDevice(deviceCoords, next.location) : null

  return (
    <section className={`${CARD} space-y-4`} aria-label="Now and next">
      <div>
        <p className={EYEBROW}>Now</p>
        {current ? (
          <div className="mt-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 break-words font-heading text-xl font-semibold text-foreground">{current.title}</h3>
              <BookingChip entry={current} />
            </div>
            <p className="text-base text-foreground">
              {current.timeLabel}
              {current.location?.name ? <span className="text-muted-foreground">{` · ${current.location.name}`}</span> : null}
            </p>
            <EntryMeta entry={current} />
            {progress != null ? (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            ) : null}
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-foreground">Nothing scheduled right now.</p>
        )}
      </div>

      <div className="border-t border-border/60 pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className={EYEBROW}>Next</p>
          {startsIn ? <span className="text-sm font-semibold text-primary">{startsIn}</span> : null}
        </div>
        {next ? (
          <div className="mt-1.5 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 break-words font-heading text-lg font-semibold text-foreground">{next.title}</h3>
              <BookingChip entry={next} />
            </div>
            <p className="text-base text-foreground">
              {next.timeLabel}
              {next.location?.name ? <span className="text-muted-foreground">{` · ${next.location.name}`}</span> : null}
            </p>
            <EntryMeta entry={next} />
            {travel ? (
              <p className="text-xs text-muted-foreground">
                {travel.dataSource === "estimated"
                  ? `About ${formatDuration(travel.estimatedMinutes)} away${travel.leaveByLabel ? ` · leave by ${travel.leaveByLabel}` : ""}. Estimate, not live traffic.`
                  : travel.note}
              </p>
            ) : null}
            {deviceKm != null ? (
              <p className="text-xs text-muted-foreground">{deviceKm} km from you in a straight line.</p>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-2">
              {next.directionsUrl ? (
                <a
                  href={next.directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  <Navigation className="h-4 w-4" />
                  Navigate
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => onAskCopilot("What should I do now?")}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted/60"
              >
                <Sparkles className="h-4 w-4 text-primary" />
                What should I do now?
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-muted-foreground">No more timed plans on this trip.</p>
        )}
      </div>

      {view.untimedToday?.length ? (
        <div className="border-t border-border/60 pt-3">
          <p className={EYEBROW}>Also today · no time set</p>
          <ul className="mt-1.5 space-y-1 text-sm text-foreground">
            {view.untimedToday.slice(0, 4).map((entry) => (
              <li key={entry.id} className="truncate">
                {entry.title}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

export function AlertsList({ alerts, onAction }) {
  if (!alerts?.items?.length) return null
  return (
    <section className={CARD} aria-label="Trip alerts">
      <p className={`${EYEBROW} flex items-center gap-1.5`}>
        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
        Alerts
      </p>
      <ul className="mt-3 space-y-3">
        {alerts.items.map((alert) => (
          <li key={alert.id} className="flex flex-col gap-2 rounded-lg border border-border/60 p-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={ALERT_TONE[alert.severity] || "sky"}>{ALERT_LABEL[alert.severity] || alert.severity}</StatusBadge>
                <span className="text-sm font-semibold text-foreground">{alert.title}</span>
              </div>
              <p className="mt-1 break-words text-sm text-muted-foreground">{alert.message}</p>
            </div>
            {alert.action ? (
              <button
                type="button"
                onClick={() => onAction(alert.action)}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 self-start rounded-lg px-3 text-sm font-semibold text-primary hover:bg-primary/5"
              >
                {alert.action.label}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {alerts.hiddenCount ? (
        <p className="mt-2 text-xs text-muted-foreground">{alerts.hiddenCount} lower-priority alerts hidden.</p>
      ) : null}
    </section>
  )
}

function ContextTile({ icon: Icon, title, children, onClick, badge }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[7rem] flex-col rounded-xl border border-border/60 bg-card p-3 text-left shadow-sm transition hover:border-primary/40 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className={`${EYEBROW} flex items-center gap-1.5`}>
          <Icon className="h-3.5 w-3.5 text-primary" />
          {title}
        </span>
        {badge}
      </span>
      <span className="mt-2 block min-w-0 text-sm text-foreground">{children}</span>
    </button>
  )
}

export function LiveContextPanel({ view, onGoTo }) {
  const { formatDisplay } = useFx()
  const { weather, budget, requiredDocuments: docs, bookings, travelStatus: travel, nextActivity: next } = view
  return (
    <section aria-label="Live trip context" className="grid grid-cols-2 gap-3 md:grid-cols-3">
      <ContextTile
        icon={weather.available ? Cloud : CloudOff}
        title="Weather"
        onClick={() => onGoTo("overview")}
        badge={<Freshness dataSource={weather.dataSource} ageMinutes={weather.ageMinutes} />}
      >
        {weather.available ? (
          <>
            <span className="block text-lg font-bold">{weather.temperature != null ? `${weather.temperature}°C` : "—"}</span>
            <span className="block truncate capitalize text-muted-foreground">{weather.description || weather.condition}</span>
          </>
        ) : (
          <span className="text-muted-foreground">Weather temporarily unavailable</span>
        )}
      </ContextTile>

      <ContextTile icon={CalendarClock} title="Next" onClick={() => onGoTo("schedule")}>
        {next ? (
          <>
            <span className="block truncate font-semibold">{next.title}</span>
            <span className="block text-muted-foreground">{next.timeLabel}</span>
          </>
        ) : (
          <span className="text-muted-foreground">Nothing timed</span>
        )}
      </ContextTile>

      <ContextTile
        icon={Compass}
        title="Travel"
        onClick={() => onGoTo("map")}
        badge={travel ? <Freshness dataSource={travel.dataSource} /> : null}
      >
        {travel?.dataSource === "estimated" ? (
          <>
            <span className="block font-semibold">~{formatDuration(travel.estimatedMinutes)}</span>
            <span className="block text-muted-foreground">{travel.distanceKm} km straight line</span>
          </>
        ) : (
          <span className="text-muted-foreground">Open Maps for directions</span>
        )}
      </ContextTile>

      <ContextTile icon={Wallet} title="Budget" onClick={() => onGoTo("finance")}>
        {budget.available === false ? (
          <span className="text-muted-foreground">Spending unavailable right now</span>
        ) : budget.budget > 0 ? (
          <>
            <span className={`block font-bold ${budget.overBudget ? "text-rose-600" : ""}`}>
              {formatDisplay(budget.remaining, budget.currency).label} left
            </span>
            <span className="block text-muted-foreground">Today {formatDisplay(budget.todaySpent, budget.currency).label}</span>
          </>
        ) : (
          <span className="text-muted-foreground">Spent {formatDisplay(budget.spent, budget.currency).label}</span>
        )}
      </ContextTile>

      <ContextTile
        icon={FolderLock}
        title="Documents"
        onClick={() => onGoTo("documents")}
        badge={
          docs.status === "ready" ? (
            <StatusBadge tone="emerald">Ready</StatusBadge>
          ) : docs.status === "action_needed" ? (
            <StatusBadge tone="amber">Action</StatusBadge>
          ) : null
        }
      >
        {docs.status === "unavailable" ? (
          <span className="text-muted-foreground">Unavailable</span>
        ) : docs.requiredMissing.length ? (
          <span>{docs.requiredMissing.map((d) => d.label).join(", ")} missing</span>
        ) : docs.expiring.length ? (
          <span>{docs.expiring.length} expiring</span>
        ) : (
          <span className="text-muted-foreground">{docs.total} saved</span>
        )}
      </ContextTile>

      <ContextTile
        icon={Ticket}
        title="Bookings"
        onClick={() => onGoTo("bookings")}
        badge={bookings.pendingCount ? <StatusBadge tone="amber">{bookings.pendingCount} pending</StatusBadge> : null}
      >
        {bookings.available === false ? (
          <span className="text-muted-foreground">Bookings unavailable right now</span>
        ) : (
          <>
            <span className="block font-semibold">{bookings.confirmedCount} confirmed</span>
            <span className="block text-muted-foreground">{bookings.total} active</span>
          </>
        )}
      </ContextTile>
    </section>
  )
}

export function LocationCard({ location, onRequest }) {
  const granted = Boolean(location.coords)
  return (
    <section className={`${CARD} flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between`} aria-label="Your location">
      <div className="min-w-0">
        <p className={`${EYEBROW} flex items-center gap-1.5`}>
          <MapPin className="h-3.5 w-3.5 text-primary" />
          Location
        </p>
        <p className="mt-1 text-sm text-foreground">
          {granted ? "Using your device location for distances on this screen." : "Using the trip destination."}
        </p>
        <p className="text-xs text-muted-foreground">Your precise location stays on this device and is not saved.</p>
        {location.error ? <p className="mt-1 text-xs text-amber-700">{location.error}</p> : null}
      </div>
      {!granted && location.isSupported ? (
        <button
          type="button"
          onClick={onRequest}
          disabled={location.loading}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold hover:bg-muted/60 disabled:opacity-60"
        >
          <LocateFixed className="h-4 w-4 text-primary" />
          {location.loading ? "Locating…" : "Use my location"}
        </button>
      ) : null}
    </section>
  )
}

export function CompactTimeline({ items, nowMs, title = "Today" }) {
  if (!items?.length) return null
  return (
    <section className={CARD} aria-label={`${title} timeline`}>
      <p className={EYEBROW}>{title}</p>
      <ol className="mt-3 space-y-2">
        {items.map((entry) => {
          const ended = entry.endAt && Date.parse(entry.endAt) <= nowMs
          const live = entry.startAt && entry.endAt && Date.parse(entry.startAt) <= nowMs && !ended
          const skipped = entry.status === "skipped"
          return (
            <li key={entry.id} className="flex items-start gap-3">
              <span className="w-16 shrink-0 pt-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                {entry.timeLabel || "—"}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`flex items-center gap-1.5 text-sm ${skipped ? "text-muted-foreground line-through" : ended ? "text-muted-foreground" : "text-foreground"} ${live ? "font-semibold" : ""}`}
                >
                  {entry.isStay ? <Hotel className="h-3.5 w-3.5 shrink-0" /> : null}
                  <span className="truncate" title={entry.title}>
                    {entry.title}
                  </span>
                </span>
                {entry.location?.name ? <span className="block truncate text-xs text-muted-foreground">{entry.location.name}</span> : null}
              </span>
              {live ? <StatusBadge tone="emerald">Now</StatusBadge> : skipped ? <StatusBadge tone="slate">Skipped</StatusBadge> : <BookingChip entry={entry} />}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

const QUICK_ICONS = {
  navigate: Navigation,
  today: CalendarClock,
  nearby: Search,
  copilot: Sparkles,
  bookings: Ticket,
  documents: FolderLock,
  budget: Wallet,
  alternatives: Cloud,
}

export function QuickActions({ actions, onAction }) {
  return (
    <section aria-label="Quick actions" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {actions.map((action) => {
        const Icon = QUICK_ICONS[action.id] || ArrowRight
        const cls =
          "flex min-h-14 items-center gap-2 rounded-xl border border-border/60 bg-card px-3 text-left text-sm font-semibold text-foreground shadow-sm hover:border-primary/40 hover:bg-primary/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        if (action.kind === "link") {
          return (
            <a key={action.id} href={action.href} target="_blank" rel="noopener noreferrer" className={cls}>
              <Icon className="h-4 w-4 shrink-0 text-primary" />
              {action.label}
            </a>
          )
        }
        return (
          <button key={action.id} type="button" className={cls} onClick={() => onAction(action)}>
            <Icon className="h-4 w-4 shrink-0 text-primary" />
            {action.label}
          </button>
        )
      })}
    </section>
  )
}

export function ReadinessCard({ view, onGoTo }) {
  const { readiness, tripStatus } = view
  return (
    <section className={CARD} aria-label="Pre-trip readiness">
      <p className={EYEBROW}>Before you go</p>
      <h3 className="mt-1 font-heading text-xl font-semibold text-foreground">{readiness.summary}</h3>
      {tripStatus.status === "upcoming" && tripStatus.daysUntilStart != null ? (
        <p className="text-sm text-muted-foreground">
          Departs in {tripStatus.daysUntilStart} day{tripStatus.daysUntilStart === 1 ? "" : "s"}
          {view.trip.startDate ? ` · ${view.trip.startDate}` : ""}
        </p>
      ) : null}
      {readiness.items.length ? (
        <ul className="mt-3 space-y-2">
          {readiness.items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onGoTo(item.action?.target || "overview")}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-border/60 px-3 text-left text-sm hover:bg-muted/40"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <StatusBadge tone={ALERT_TONE[item.severity] || "sky"}>{ALERT_LABEL[item.severity] || item.severity}</StatusBadge>
                  <span className="min-w-0 break-words">{item.label}</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-primary" />
              </button>
            </li>
          ))}
        </ul>
      ) : view.sections?.documents === "unavailable" || view.sections?.bookings === "unavailable" ? (
        <p className="mt-3 text-sm text-muted-foreground">Some checks couldn't load. Refresh to try again.</p>
      ) : (
        <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" />
          Documents, bookings, and stays look ready.
        </p>
      )}
    </section>
  )
}

export function TripCompleteCard({ view, onGoTo }) {
  const { formatDisplay } = useFx()
  const c = view.completion
  return (
    <section className={`${CARD} space-y-3`} aria-label="Trip complete">
      <p className={`${EYEBROW} text-emerald-700`}>Trip complete</p>
      <h3 className="font-heading text-2xl font-semibold text-foreground">Welcome back from {view.trip.destination}</h3>
      {c ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Days</dt>
            <dd className="font-semibold">{c.daysTravelled}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Plans</dt>
            <dd className="font-semibold">
              {c.plannedItems - c.skippedItems} of {c.plannedItems}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Bookings</dt>
            <dd className="font-semibold">{c.bookings}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Spent</dt>
            <dd className="font-semibold">{formatDisplay(c.spent, c.currency).label}</dd>
          </div>
        </dl>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onGoTo("insights")}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <BarChart3 className="h-4 w-4" />
          View insights
        </button>
        <button
          type="button"
          onClick={() => onGoTo("insights", "reviews")}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold hover:bg-muted/60"
        >
          <Star className="h-4 w-4 text-primary" />
          Write a review
        </button>
        <button
          type="button"
          onClick={() => onGoTo("finance")}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold hover:bg-muted/60"
        >
          <Wallet className="h-4 w-4 text-primary" />
          Final spend
        </button>
      </div>
    </section>
  )
}

/** One-line Travel Mode summary for other tabs while the trip is live. Renders nothing otherwise. */
export function TravelModeStrip({ data, onOpen }) {
  const { t } = useI18n()
  const status = data?.tripStatus?.status
  if (status !== "active" && status !== "travel_day") return null
  const focus = data.currentActivity
    ? `Now: ${data.currentActivity.title}`
    : data.nextActivity
      ? `Next: ${data.nextActivity.title} at ${data.nextActivity.timeLabel}`
      : null
  const alertCount = data.alerts?.items?.length || 0
  const summary = [data.tripStatus.dayLabel, focus]
    .filter(Boolean)
    .join(" · ")
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2 text-left text-sm hover:bg-primary/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className={`${EYEBROW} text-primary`}>{t("navigation.travelMode")}</span>
      <span className="min-w-0 flex-1 break-words font-medium text-foreground">{summary}</span>
      {alertCount ? (
        <StatusBadge tone={SEVERITY_TONE[data.tripStatus.severity] || "amber"}>
          {alertCount} alert{alertCount > 1 ? "s" : ""}
        </StatusBadge>
      ) : null}
      <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
    </button>
  )
}

export function RecentChanges({ changes, onGoTo, nowMs }) {
  if (!changes?.length) return null
  return (
    <section className={CARD} aria-label="Recent changes">
      <p className={`${EYEBROW} flex items-center gap-1.5`}>
        <History className="h-3.5 w-3.5 text-primary" />
        Recent changes
      </p>
      <ul className="mt-2 divide-y divide-border/60">
        {changes.map((change, index) => {
          const ago = -minutesUntil(change.at, nowMs)
          return (
            <li key={`${change.kind}-${index}`}>
              <button
                type="button"
                onClick={() => onGoTo(change.target)}
                className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm hover:text-primary"
              >
                <span className="truncate">{change.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {ago < 1 ? "just now" : ago < 60 * 24 ? `${formatDuration(ago)} ago` : new Date(change.at).toLocaleDateString()}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
