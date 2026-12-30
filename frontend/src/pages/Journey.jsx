"use client"

import { useCallback, useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import {
  Calendar,
  FileText,
  Loader2,
  Map,
  Plane,
  Receipt,
  Sparkles,
  Wallet,
} from "lucide-react"
import AppPage from "../components/ui/AppPage"
import PageHeader from "../components/ui/PageHeader"
import StatPill from "../components/ui/StatPill"
import StatusBadge from "../components/ui/StatusBadge"
import TpButton from "../components/ui/TpButton"
import EmptyTravelState from "../components/ui/EmptyTravelState"
import { itineraryAPI } from "../services/api"
import { memoryViewSource } from "../utils/tripMemories"
import { bookingActionLabel, bookingStateLabel, duplicateBookingMessage, priceReconciliation, openExternalProvider, safeProviderUrl } from "../utils/bookingIntent"
import { subscribeDomainEvents } from "../services/notificationSocket"
import { useAskAi } from "../context/AskAiContext"
import { useFx } from "../context/FxContext"

const STATUS_TONE = {
  upcoming: "sky",
  active: "emerald",
  completed: "slate",
  planned: "amber",
}

const TYPE_LABEL = {
  activity: "Activity",
  meal: "Meal",
  hotel: "Hotel",
  flight: "Flight",
  train: "Train",
  bus: "Bus",
  transfer: "Transfer",
  taxi: "Taxi",
  rental_car: "Car",
  restaurant: "Restaurant",
  insurance: "Insurance",
  visa: "Visa",
  cruise: "Cruise",
  other: "Booking",
}

function formatClock(item) {
  if (item.startTime) return item.startTime
  if (!item.startAt) return ""
  const date = new Date(item.startAt)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}

function formatDayHeading(day) {
  if (day.dayNumber) {
    const label = day.label ? ` — ${day.label}` : ""
    return `Day ${day.dayNumber}${label}`
  }
  return "Other"
}

function JourneyMemoryPhoto({ memory }) {
  const source = memoryViewSource(memory)
  if (source.kind !== "image") {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center bg-muted text-xs font-semibold text-muted-foreground">
        Processing
      </div>
    )
  }
  return <img src={source.url} alt={memory.caption || memory.placeName || "Trip memory"} className="aspect-[4/3] w-full object-cover" />
}

export default function Journey() {
  const { formatDisplay } = useFx()
  const { id } = useParams()
  const { openAskAiWithTrip } = useAskAi()
  const [journey, setJourney] = useState(null)
  const [bookingItemId, setBookingItemId] = useState("")
  const [bookingNotice, setBookingNotice] = useState("")
  const [bookingError, setBookingError] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [journeyChoices, setJourneyChoices] = useState([])

  const load = useCallback(async () => {
    if (!id) return
    setError("")
    try {
      const res = await itineraryAPI.getJourney(id)
      setJourney(res.data?.data || null)
    } catch (err) {
      const status = err?.response?.status
      const message = err?.response?.data?.message
      if (status === 404) setError("This trip could not be found.")
      else if (status === 403) setError("You do not have access to this trip.")
      else setError(message || "The journey could not be loaded.")
      setJourney(null)
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  useEffect(() => {
    return subscribeDomainEvents((message) => {
      const payload = message?.payload || {}
      const eventTrip = String(payload.tripId || "")
      const eventName = String(message?.eventName || "")
      const sameTrip = !eventTrip || eventTrip === String(id)
      const relevant =
        eventTrip === String(id) ||
        (/Trip|Booking|Expense|Document|Flight/i.test(eventName) && sameTrip)
      if (relevant) load()
    })
  }, [id, load])

  async function createBookingRecord(item) {
    if (!item?.planRef || !id) return
    setBookingItemId(item.id)
    setBookingError("")
    setBookingNotice("")
    try {
      const res = await itineraryAPI.bookFromPlan(id, item.planRef)
      setBookingNotice(duplicateBookingMessage(res.data?.data))
      await load()
    } catch (err) {
      setBookingError(err?.response?.data?.message || "The booking record could not be created.")
    } finally {
      setBookingItemId("")
    }
  }

  useEffect(() => {
    let cancelled = false
    itineraryAPI
      .listJourneys()
      .then((res) => {
        if (!cancelled) setJourneyChoices(res.data?.data || [])
      })
      .catch(() => {
        if (!cancelled) setJourneyChoices([])
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const trip = journey?.trip
  const expenses = journey?.expenses
  const days = journey?.days || []
  const hasItems = days.some((day) => (day.items || []).length > 0 || (day.memories || []).length > 0)

  return (
    <AppPage>
      <PageHeader
        eyebrow="Journey"
        title={trip?.title || (loading ? "Loading journey" : "Trip journey")}
        description={
          trip
            ? [trip.destination, trip.startDate ? new Date(trip.startDate).toLocaleDateString() : null]
                .filter(Boolean)
                .join(" · ")
            : "One timeline for this trip."
        }
        actions={
          trip ? (
            <>
              <StatusBadge tone={STATUS_TONE[trip.status] || "slate"}>{trip.status}</StatusBadge>
              <TpButton to={`/itineraries/${id}`} variant="secondary">
                View itinerary
              </TpButton>
            </>
          ) : null
        }
      />

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading journey
        </div>
      ) : null}

      {error ? (
        <EmptyTravelState title="Journey unavailable" description={error} />
      ) : null}

      {journeyChoices.filter((choice) => choice.id !== id).length ? (
        <section className="mb-8">
          <h2 className="text-sm font-semibold text-foreground">Other trips</h2>
          <ul className="mt-3 divide-y divide-border rounded-2xl border border-border bg-card">
            {journeyChoices
              .filter((choice) => choice.id !== id)
              .map((choice) => (
                <li key={choice.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">
                      {(choice.destination || choice.title || "Trip").split(",")[0]}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {(choice.days || []).length} {(choice.days || []).length === 1 ? "day" : "days"}
                      {" · "}
                      {choice.memoryCount || 0} {choice.memoryCount === 1 ? "memory" : "memories"}
                    </p>
                  </div>
                  <div className="flex gap-3 text-sm font-semibold">
                    <Link to={`/itineraries/${choice.id}#story`} className="text-primary hover:underline">
                      Story
                    </Link>
                    <Link to={`/itineraries/${choice.id}/journey`} className="text-primary hover:underline">
                      Memories
                    </Link>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ) : null}

      {journey && !error ? (
        <div className="space-y-8">
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatPill label="Activities" value={journey.summary?.plannedActivities ?? 0} />
            <StatPill label="Bookings" value={journey.summary?.bookings ?? 0} />
            <StatPill
              label="Spent"
              value={formatDisplay(expenses?.total || 0, expenses?.currency).label}
            />
            <StatPill
              label="Remaining"
              value={formatDisplay(expenses?.remaining || 0, expenses?.currency).label}
              hint={expenses?.budget ? `Budget ${formatDisplay(expenses.budget, expenses.currency).label}` : undefined}
            />
          </section>

          <section>
            <h2 className="mb-4 text-lg font-semibold">Timeline</h2>
            {bookingNotice ? <p className="mb-3 text-sm text-muted-foreground">{bookingNotice}</p> : null}
            {bookingError ? <p className="mb-3 text-sm text-rose-700">{bookingError}</p> : null}
            {!hasItems ? (
              <EmptyTravelState
                title="Nothing scheduled yet"
                description="Add activities or bookings and they will show up here in order."
              />
            ) : (
              <ol className="space-y-6">
                {days.map((day) => (
                  <li key={`${day.dayNumber || "x"}-${day.date || "none"}`}>
                    <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                      {formatDayHeading(day)}
                      {day.date ? ` · ${new Date(day.date).toLocaleDateString()}` : ""}
                    </h3>
                    <ul className="space-y-2">
                      {(day.items || []).map((item) => {
                        const clock = formatClock(item)
                        const prices = priceReconciliation(item)
                        const providerUrl = safeProviderUrl(item.providerUrl)
                        const inner = (
                          <div className="flex gap-4 rounded-2xl border border-border bg-card px-4 py-3">
                            <p className="w-16 shrink-0 text-sm font-semibold tabular-nums text-foreground">
                              {clock || "—"}
                            </p>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                {TYPE_LABEL[item.type] || item.type}
                              </p>
                              <p className="truncate font-medium text-foreground">{item.title}</p>
                              {item.location?.name ? (
                                <p className="truncate text-sm text-muted-foreground">{item.location.name}</p>
                              ) : null}
                              {item.visitStatus === "visited" ? (
                                <p className="text-sm font-semibold text-foreground">
                                  Visited{item.memoryCount ? ` · ${item.memoryCount} ${item.memoryCount === 1 ? "memory" : "memories"}` : ""}
                                </p>
                              ) : item.visitStatus === "skipped" ? (
                                <p className="text-sm text-muted-foreground">Not visited</p>
                              ) : item.memoryCount ? (
                                <p className="text-sm text-muted-foreground">{item.memoryCount} {item.memoryCount === 1 ? "memory" : "memories"}</p>
                              ) : null}
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <StatusBadge tone={item.status === "cancelled" ? "rose" : item.source === "booking" ? "sky" : "amber"}>
                                  {bookingStateLabel(item)}
                                </StatusBadge>
                                {prices.planned != null ? (
                                  <span className="text-xs text-muted-foreground">
                                    Planned {formatDisplay(prices.planned, item.currency).label}
                                  </span>
                                ) : null}
                                {prices.booked != null ? (
                                  <span className="text-xs text-muted-foreground">
                                    Booked {formatDisplay(prices.booked, item.currency).label}
                                  </span>
                                ) : null}
                                {prices.difference != null ? (
                                  <span className="text-xs text-muted-foreground">
                                    Difference {prices.difference > 0 ? "+" : prices.difference < 0 ? "−" : ""}
                                    {formatDisplay(Math.abs(prices.difference), item.currency).label}
                                  </span>
                                ) : null}
                              </div>
                              {item.bookable && item.planRef ? (
                                <div className="mt-3 flex flex-wrap gap-2">
                                  <TpButton
                                    variant="secondary"
                                    disabled={bookingItemId === item.id}
                                    onClick={() => createBookingRecord(item)}
                                  >
                                    {bookingItemId === item.id ? "Saving record…" : "Create booking record"}
                                  </TpButton>
                                </div>
                              ) : null}
                              {providerUrl ? (
                                <a
                                  href={providerUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-2 inline-block text-sm font-semibold"
                                  onClick={(event) => {
                                    event.preventDefault()
                                    openExternalProvider(providerUrl, {
                                      provider: item.provider || item.providerKey || "external",
                                      kind: item.bookingType || "search",
                                      destination: item.destinationCode || item.locationName,
                                    })
                                  }}
                                >
                                  {bookingActionLabel(item)}
                                </a>
                              ) : null}
                              {item.issuedByTravelPlan === false ? (
                                <p className="mt-2 text-xs text-muted-foreground">
                                  TravelPlan did not reserve this. This is a booking record only.
                                </p>
                              ) : null}
                            </div>
                          </div>
                        )
                        return (
                          <li key={item.id}>
                            {item.bookingId ? (
                              <Link to={`/bookings/${item.bookingId}`} className="block hover:opacity-90">
                                {inner}
                              </Link>
                            ) : (
                              inner
                            )}
                          </li>
                        )
                      })}
                    </ul>
                    {day.memories?.length ? (
                      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {day.memories.map((memory) => (
                          <li key={memory.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                            <JourneyMemoryPhoto memory={memory} />
                            <div className="space-y-1 p-3">
                              <p className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">Memory</p>
                              {memory.placeName ? <p className="truncate text-sm font-semibold">{memory.placeName}</p> : null}
                              {memory.caption ? <p className="line-clamp-2 text-sm text-muted-foreground">{memory.caption}</p> : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
            {journey.unassignedMemories?.length ? (
              <div className="mt-6">
                <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Memories</h3>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {journey.unassignedMemories.map((memory) => (
                    <li key={memory.id} className="overflow-hidden rounded-2xl border border-border bg-card">
                      <JourneyMemoryPhoto memory={memory} />
                      {memory.caption ? <p className="line-clamp-2 p-3 text-sm text-muted-foreground">{memory.caption}</p> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          {journey.alerts?.length ? (
            <section>
              <h2 className="mb-3 text-lg font-semibold">Alerts</h2>
              <ul className="space-y-2">
                {journey.alerts.map((alert) => (
                  <li key={alert.id} className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
                    <p className="font-medium">{alert.title}</p>
                    <p className="text-muted-foreground">{alert.message}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section>
            <h2 className="mb-3 text-lg font-semibold">Quick access</h2>
            <div className="flex flex-wrap gap-2">
              <TpButton to={`/itineraries/${id}#expenses`} variant="secondary">
                <Receipt className="h-4 w-4" />
                Add expense
              </TpButton>
              <TpButton to="/documents" variant="secondary">
                <FileText className="h-4 w-4" />
                Documents
              </TpButton>
              <TpButton to="/calendar-settings" variant="secondary">
                <Calendar className="h-4 w-4" />
                Calendar
              </TpButton>
              <TpButton to="/bookings" variant="secondary">
                <Plane className="h-4 w-4" />
                Bookings
              </TpButton>
              <TpButton to={`/itineraries/${id}#map`} variant="secondary">
                <Map className="h-4 w-4" />
                Map
              </TpButton>
              <TpButton
                variant="primary"
                onClick={() =>
                  openAskAiWithTrip("Help me with this trip.", { itineraryId: id })
                }
              >
                <Sparkles className="h-4 w-4" />
                Ask AI
              </TpButton>
            </div>
            {journey.documents?.length ? (
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {journey.documents.map((doc) => (
                  <li key={doc.id}>
                    <Link
                      to="/documents"
                      className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm hover:bg-muted/40"
                    >
                      <Wallet className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{doc.title}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                        {doc.documentTypeLabel || doc.documentType}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      ) : null}
    </AppPage>
  )
}
