import { describe, expect, it } from "vitest"
import { filterRecentSessions, recentEmptyLabel, recentThumbnailSrc, RECENT_FILTERS } from "./recentConversations"

const sessions = [
  { id: "old", title: "Show hotels in Srinagar", lastActiveAt: "2026-10-01T00:00:00.000Z", activity: { plan: false, compare: false, subject: "hotel" }, thumbnail: { src: "https://images.example.com/srinagar.jpg", alt: "Photo of Dal House" } },
  { id: "plan", title: "Plan a trip for Jammu Kashmir.", lastActiveAt: "2026-10-10T00:00:00.000Z", activity: { plan: true, compare: true, subject: "plan" }, thumbnail: { src: "https://images.example.com/kashmir.jpg", alt: "Kashmir mountains" } },
  { id: "compare", title: "Compare these hotels.", lastActiveAt: "2026-10-12T00:00:00.000Z", activity: { plan: false, compare: true, subject: "compare" }, thumbnail: { src: "https://images.example.com/compared.jpg", alt: "Photo of Colombo Court" } },
  { id: "legacy", title: "Weather in Goa", lastActiveAt: "2026-09-01T00:00:00.000Z", thumbnail: { src: "", alt: "Travel conversation" } },
]

describe("recent conversation filters", () => {
  it("keeps the TripSahayata filter labels and shows every chat under All activity", () => {
    expect(RECENT_FILTERS.map((filter) => filter.label)).toEqual(["All activity", "Plan a trip", "Compare stays"])
    expect(filterRecentSessions(sessions, "all").map((session) => session.id)).toEqual(["compare", "plan", "old", "legacy"])
  })

  it("filters planning and comparisons without mixing in a plain hotel search", () => {
    expect(filterRecentSessions(sessions, "plan").map((session) => session.id)).toEqual(["plan"])
    expect(filterRecentSessions(sessions, "compare").map((session) => session.id)).toEqual(["compare", "plan"])
    expect(filterRecentSessions(sessions, "compare").some((session) => session.id === "old")).toBe(false)
  })

  it("keeps older chats and uses only an https thumbnail from that conversation", () => {
    expect(filterRecentSessions(sessions, "all").some((session) => session.id === "legacy")).toBe(true)
    expect(recentThumbnailSrc(sessions[0])).toBe("https://images.example.com/srinagar.jpg")
    expect(recentThumbnailSrc(sessions[2])).not.toBe(recentThumbnailSrc(sessions[0]))
    expect(recentThumbnailSrc({ thumbnail: { src: "/secret/local.jpg" } })).toBe("")
    expect(recentThumbnailSrc({ thumbnail: { src: "" } })).toBe("")
    expect(recentEmptyLabel("compare")).toBe("No stay comparisons yet")
  })
})
