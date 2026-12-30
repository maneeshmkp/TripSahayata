import { renderToString } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it } from "vitest"
import {
  AlertsList,
  LiveContextPanel,
  LocationCard,
  NowNextCard,
  ReadinessCard,
  TravelModeHeader,
  TravelModeSkeleton,
  TravelModeStrip,
  TripCompleteCard,
} from "./TravelModeSections"
import TravelModeTab from "../workspace/tabs/TravelModeTab"

const NOW = Date.parse("2026-10-04T01:30:00Z")

function entry(overrides = {}) {
  return {
    id: "activity_a1",
    type: "activity",
    source: "itinerary",
    title: "Senso-ji",
    timeLabel: "9:00 AM",
    startAt: "2026-10-04T00:00:00.000Z",
    endAt: "2026-10-04T02:00:00.000Z",
    durationMinutes: 120,
    durationEstimated: false,
    location: { name: "Asakusa", latitude: 35.71, longitude: 139.79 },
    status: "planned",
    directionsUrl: "https://www.google.com/maps/dir/?api=1&destination=35.71,139.79",
    ...overrides,
  }
}

function view(overrides = {}) {
  return {
    trip: { id: "t1", title: "Tokyo autumn", destination: "Tokyo", startDate: "2026-10-03", totalDays: 4 },
    tripStatus: {
      status: "active",
      label: "On the trip",
      severity: "warning",
      currentDay: 2,
      totalDays: 4,
      dayLabel: "Day 2 of 4",
      dateLabel: "Sun, Oct 4",
      localTime: "10:30 AM",
      timezone: { source: "destination", offsetMinutes: 540, cached: false },
    },
    currentDay: { dayNumber: 2, items: [entry()] },
    currentActivity: entry(),
    nextActivity: entry({ id: "activity_a3", title: "Ramen lunch", timeLabel: "12:30 PM", startAt: "2026-10-04T03:30:00.000Z", durationMinutes: 60, durationEstimated: true }),
    upcomingActivities: [],
    untimedToday: [],
    travelStatus: { dataSource: "estimated", estimatedMinutes: 15, distanceKm: 1.8, leaveByLabel: "12:10 PM", note: "Straight-line estimate." },
    weather: { available: true, dataSource: "live", temperature: 18, condition: "Rain", description: "light rain", ageMinutes: 5 },
    bookings: { available: true, total: 2, confirmedCount: 1, pendingCount: 1, today: [], upcoming: [], pending: [] },
    requiredDocuments: { status: "action_needed", requiredMissing: [{ documentType: "visa", label: "Visa" }], expiring: [], total: 1 },
    budget: { available: true, currency: "USD", budget: 1000, remaining: 860, spent: 140, todaySpent: 40, overBudget: false, percentUsed: 14 },
    alerts: {
      items: [
        {
          id: "alert_weather",
          type: "weather",
          severity: "warning",
          title: "Rain may affect outdoor plans",
          message: "Rain at the destination.",
          action: { type: "find_alternatives", label: "Find indoor alternatives", prompt: "Suggest indoor alternatives" },
        },
      ],
      hiddenCount: 0,
    },
    readiness: { items: [], count: 0, summary: "Ready to go" },
    recentChanges: [],
    completion: null,
    sections: { schedule: "ok", bookings: "ok", budget: "ok", documents: "ok", weather: "ok" },
    lastUpdated: new Date(NOW).toISOString(),
    ...overrides,
  }
}

const noop = () => {}

describe("Travel Mode sections", () => {
  it("renders a loading skeleton", () => {
    const html = renderToString(<TravelModeSkeleton />)
    expect(html).toContain('aria-busy="true"')
  })

  it("renders NOW and NEXT with estimated durations visibly labelled", () => {
    const html = renderToString(<NowNextCard view={view()} nowMs={NOW} deviceCoords={null} onAskCopilot={noop} />)
    expect(html).toContain("Senso-ji")
    expect(html).toContain("Ramen lunch")
    expect(html).toContain("1 h (estimated)")
    expect(html).toContain("Estimate, not live traffic")
    expect(html).toContain("What should I do now?")
    expect(html).toContain('rel="noopener noreferrer"')
  })

  it("shows an empty state when nothing is timed", () => {
    const html = renderToString(
      <NowNextCard view={view({ currentActivity: null, nextActivity: null, travelStatus: null })} nowMs={NOW} onAskCopilot={noop} />,
    )
    expect(html).toContain("Nothing scheduled right now.")
    expect(html).toContain("No more timed plans on this trip.")
  })

  it("renders alerts with their action", () => {
    const html = renderToString(<AlertsList alerts={view().alerts} onAction={noop} />)
    expect(html).toContain("Rain may affect outdoor plans")
    expect(html).toContain("Find indoor alternatives")
    expect(renderToString(<AlertsList alerts={{ items: [] }} onAction={noop} />)).toBe("")
  })

  it("shows unavailable tiles when weather, bookings, or spending fail", () => {
    const html = renderToString(
      <LiveContextPanel
        view={view({
          weather: { available: false, dataSource: "unavailable", message: "Weather temporarily unavailable" },
          bookings: { available: false, total: 0, confirmedCount: 0, pendingCount: 0 },
          budget: { available: false, currency: "USD", budget: 1000, remaining: null, spent: null, todaySpent: null },
          requiredDocuments: { status: "unavailable", requiredMissing: [], expiring: [], total: 0 },
        })}
        onGoTo={noop}
      />,
    )
    expect(html).toContain("Weather temporarily unavailable")
    expect(html).toContain("Bookings unavailable right now")
    expect(html).toContain("Spending unavailable right now")
    expect(html).toContain("Unavailable")
    expect(html).not.toContain("NaN")
  })

  it("explains cached and assumed time zones", () => {
    const cached = view()
    cached.tripStatus.timezone = { source: "destination", cached: true }
    expect(renderToString(<TravelModeHeader view={cached} nowMs={NOW} onRefresh={noop} />)).toContain("last known destination time zone")
    const assumed = view()
    assumed.tripStatus.timezone = { source: "assumed" }
    expect(renderToString(<TravelModeHeader view={assumed} nowMs={NOW} onRefresh={noop} />)).toContain("shown in UTC")
  })

  it("asks before using location and says it is not saved", () => {
    const html = renderToString(<LocationCard location={{ coords: null, isSupported: true, loading: false }} onRequest={noop} />)
    expect(html).toContain("Use my location")
    expect(html).toContain("not saved")
  })

  it("does not claim readiness when checks failed to load", () => {
    const html = renderToString(
      <ReadinessCard view={view({ tripStatus: { ...view().tripStatus, status: "upcoming" }, sections: { documents: "unavailable" } })} onGoTo={noop} />,
    )
    expect(html).toContain("Some checks couldn&#x27;t load")
    expect(html).not.toContain("look ready")
  })

  it("renders the completed-trip summary", () => {
    const html = renderToString(
      <TripCompleteCard
        view={view({ completion: { daysTravelled: 4, plannedItems: 5, skippedItems: 1, bookings: 2, spent: 140, currency: "USD" } })}
        onGoTo={noop}
      />,
    )
    expect(html).toContain("Welcome back from")
    expect(html.replace(/<!-- -->/g, "")).toContain("4 of 5")
  })

  it("shows the Overview strip only while the trip is live", () => {
    expect(renderToString(<TravelModeStrip data={view()} onOpen={noop} />)).toContain("Now: Senso-ji")
    expect(renderToString(<TravelModeStrip data={view({ currentActivity: null })} onOpen={noop} />)).toContain(
      "Next: Ramen lunch at 12:30 PM",
    )
    expect(renderToString(<TravelModeStrip data={view({ tripStatus: { ...view().tripStatus, status: "upcoming" } })} onOpen={noop} />)).toBe("")
    expect(renderToString(<TravelModeStrip data={null} onOpen={noop} />)).toBe("")
  })
})

describe("Travel Mode tab", () => {
  function renderTab(travelMode, extra = {}) {
    const ctx = { id: "t1", isAuthenticated: true, setActiveTab: noop, openAskAi: noop, travelMode, ...extra }
    return renderToString(
      <MemoryRouter>
        <TravelModeTab ctx={ctx} />
      </MemoryRouter>,
    )
  }

  it("shows the skeleton while loading", () => {
    expect(renderTab({ data: null, loading: true, refreshing: false, error: "", refresh: noop })).toContain("Loading Travel Mode")
  })

  it("shows an error with retry when nothing loaded", () => {
    const html = renderTab({ data: null, loading: false, refreshing: false, error: "This trip could not be found.", refresh: noop })
    expect(html).toContain("This trip could not be found.")
    expect(html).toContain("Try again")
  })

  it("keeps stale data visible after a failed refresh", () => {
    const html = renderTab({ data: view(), loading: false, refreshing: false, error: "Travel Mode could not be loaded.", refresh: noop })
    expect(html).toContain("Showing the last loaded data")
    expect(html).toContain("Senso-ji")
  })

  it("asks signed-out users to log in", () => {
    expect(renderTab({ data: null, loading: false, error: "", refresh: noop }, { isAuthenticated: false })).toContain("Log in to use Travel Mode")
  })
})
