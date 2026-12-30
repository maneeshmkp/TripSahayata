import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  buildQuickActions,
  distanceFromDevice,
  formatDuration,
  freshnessLabel,
  headlineFor,
  isRelevantDomainEvent,
  isSharedTripUpdate,
  minutesUntil,
  progressThrough,
  startsInLabel,
  travelModeLayout,
} from "./travelMode"
import {
  HASH_TO_TAB,
  MOBILE_TABS,
  WORKSPACE_TABS,
  deriveTripStatus,
  featuredDayNumber,
  tabFromHash,
  tripDayNumber,
} from "../components/workspace/workspaceConfig"

describe("travel mode helpers", () => {
  it("labels freshness without claiming estimates are live", () => {
    expect(freshnessLabel("live")).toBe("Live")
    expect(freshnessLabel("cached", 45)).toBe("Updated 45 min ago")
    expect(freshnessLabel("estimated")).toBe("Estimate")
    expect(freshnessLabel("unavailable")).toBe("Unavailable")
    expect(freshnessLabel(undefined)).toBe("Unavailable")
  })

  it("formats durations and start countdowns", () => {
    expect(formatDuration(25)).toBe("25 min")
    expect(formatDuration(125)).toBe("2 h 5 min")
    expect(formatDuration(120)).toBe("2 h")
    expect(startsInLabel(0)).toBe("Starting now")
    expect(startsInLabel(30)).toBe("Starts in 30 min")
    expect(startsInLabel(null)).toBeNull()
  })

  it("computes minutes until and progress from ISO times", () => {
    const now = Date.parse("2026-10-04T01:00:00Z")
    expect(minutesUntil("2026-10-04T01:30:00Z", now)).toBe(30)
    expect(minutesUntil("bad", now)).toBeNull()
    expect(progressThrough({ startAt: "2026-10-04T00:00:00Z", endAt: "2026-10-04T02:00:00Z" }, now)).toBe(0.5)
    expect(progressThrough({ startAt: null, endAt: null }, now)).toBeNull()
  })

  it("computes device distance only when both points are known", () => {
    expect(distanceFromDevice(null, { latitude: 1, longitude: 1 })).toBeNull()
    expect(distanceFromDevice({ latitude: 35.68, longitude: 139.76 }, { latitude: null, longitude: null })).toBeNull()
    const km = distanceFromDevice({ latitude: 35.6812, longitude: 139.7671 }, { latitude: 35.7148, longitude: 139.7967 })
    expect(km).toBeGreaterThan(3)
    expect(km).toBeLessThan(6)
  })

  it("refreshes only for events about this trip", () => {
    expect(isRelevantDomainEvent({ eventName: "BookingCreated", payload: { tripId: "t1" } }, "t1")).toBe(true)
    expect(isRelevantDomainEvent({ eventName: "BookingCreated", payload: { tripId: "t2" } }, "t1")).toBe(false)
    expect(isRelevantDomainEvent({ eventName: "ExpenseAdded", payload: {} }, "t1")).toBe(true)
    expect(isRelevantDomainEvent({ eventName: "UserLoggedIn", payload: {} }, "t1")).toBe(false)
  })

  it("builds quick actions with navigation and the weather alternatives prompt", () => {
    const actions = buildQuickActions({
      nextActivity: { directionsUrl: "https://www.google.com/maps/dir/?api=1&destination=1,2" },
      alerts: { items: [{ type: "weather", action: { prompt: "Rain today, suggest indoor plans" } }] },
    })
    const ids = actions.map((a) => a.id)
    expect(ids).toEqual(["navigate", "today", "nearby", "copilot", "bookings", "documents", "budget", "alternatives"])
    expect(actions.find((a) => a.id === "alternatives").prompt).toBe("Rain today, suggest indoor plans")
    expect(actions.find((a) => a.id === "nearby")).toMatchObject({ tab: "map", hash: "nearby" })
    expect(buildQuickActions(null).some((a) => a.id === "navigate")).toBe(false)
  })

  it("maps trip phases and severities to layouts and headlines", () => {
    expect(travelModeLayout("active")).toBe("live")
    expect(travelModeLayout("travel_day")).toBe("live")
    expect(travelModeLayout("upcoming")).toBe("pre_trip")
    expect(travelModeLayout("unscheduled")).toBe("pre_trip")
    expect(travelModeLayout("completed")).toBe("complete")
    expect(headlineFor("critical")).toBe("Urgent")
    expect(headlineFor("healthy")).toBe("On track")
  })
})

describe("travel mode workspace wiring", () => {
  it("exposes Travel Mode as a workspace tab with deep links", () => {
    expect(WORKSPACE_TABS.some((t) => t.id === "travel")).toBe(true)
    expect(MOBILE_TABS).toContain("travel")
    expect(MOBILE_TABS.length).toBeLessThanOrEqual(4)
    expect(tabFromHash("#travel-mode")).toBe("travel")
    expect(HASH_TO_TAB.nearby).toBe("map")
  })

  it("counts trip days from the UTC start date like the server", () => {
    const trip = { startDate: "2026-10-03T00:00:00.000Z", totalDays: 4 }
    expect(tripDayNumber(trip, "2026-10-03")).toBe(1)
    expect(tripDayNumber(trip, "2026-10-04")).toBe(2)
    expect(tripDayNumber(trip, "2026-10-02")).toBe(0)
    expect(deriveTripStatus(trip, "2026-10-02").key).toBe("upcoming")
    expect(deriveTripStatus(trip, "2026-10-06").key).toBe("active")
    expect(deriveTripStatus(trip, "2026-10-07").key).toBe("completed")
    expect(deriveTripStatus({}, "2026-10-07").key).toBe("planned")
  })

  it("prefers Travel Mode's destination day for the featured day", () => {
    const trip = { startDate: "2026-10-03T00:00:00.000Z", totalDays: 4 }
    expect(featuredDayNumber(trip, { tripStatus: { currentDay: 3 } }, "2026-10-04")).toBe(3)
    expect(featuredDayNumber(trip, null, "2026-10-04")).toBe(2)
    expect(featuredDayNumber(trip, null, "2026-09-01")).toBe(1)
    expect(featuredDayNumber(trip, null, "2026-12-01")).toBe(4)
  })

  it("recognises only shared itinerary updates for this trip", () => {
    const msg = (eventName, tripId, shared = true) => ({ eventName, payload: { tripId, shared } })
    expect(isSharedTripUpdate(msg("TripUpdated", "t1"), "t1")).toBe(true)
    expect(isSharedTripUpdate(msg("TripDeleted", "t1"), "t1")).toBe(true)
    expect(isSharedTripUpdate(msg("TripUpdated", "t2"), "t1")).toBe(false)
    expect(isSharedTripUpdate(msg("TripUpdated", "t1", false), "t1")).toBe(false)
    expect(isSharedTripUpdate(msg("BookingCreated", "t1"), "t1")).toBe(false)
  })

  it("subscribes to the trip room once per workspace and polls only on the Travel tab", () => {
    const page = readFileSync(new URL("../pages/ItineraryDetail.jsx", import.meta.url), "utf8")
    const tab = readFileSync(new URL("../components/workspace/tabs/TravelModeTab.jsx", import.meta.url), "utf8")
    expect(page).toMatch(/subscribeTripRoom\(id\)/)
    expect(page).toMatch(/poll: activeTab === "travel"/)
    expect(tab).not.toMatch(/useTravelMode\(/)
  })

  it("never sends device coordinates to the API", () => {
    const hook = readFileSync(new URL("../hooks/useTravelMode.js", import.meta.url), "utf8")
    const api = readFileSync(new URL("../services/api.js", import.meta.url), "utf8")
    expect(hook).not.toMatch(/latitude|longitude|coords/)
    expect(api).toMatch(/getTravelMode: \(id, tz\)/)
  })
})
