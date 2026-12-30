import { describe, expect, it } from "vitest"
import { hotelMapMarkers } from "./hotelDiscoveryView"
import {
  appendConversation,
  comparisonView,
  displayedChatText,
  historicalPriceNotice,
  hotelReplyText,
  discoveryForSession,
  hotelTurnsFrom,
  isHotelRefinementPrompt,
  reduceHotelView,
  replySuggestions,
  selectHotelShortlist,
  suggestionsByReply,
  syncedHotelSelection,
} from "./hotelDiscoveryHistory"

function stay(id, name, price, lat) {
  return {
    id,
    name,
    price,
    priceBasis: "per_night",
    currency: "INR",
    rating: 4.5,
    coordinates: { lat, lng: 74.8 },
  }
}

function hotelMessage(id, hotels, followUps, extra = {}) {
  return {
    id,
    role: "assistant",
    content: "Live hotel results",
    followUps,
    cards: [{
      type: "hotel",
      data: {
        destination: "Srinagar",
        checkIn: "2026-11-01",
        checkOut: "2026-11-03",
        guests: 2,
        source: "serpapi",
        currency: "INR",
        hotels,
        ...extra,
      },
    }],
  }
}

describe("hotel discovery history", () => {
  const first = hotelMessage("a1", [stay("sarovar", "Sarovar Portico", 5892, 34.08)], ["Cheapest decent option", "Houseboat"])
  const second = hotelMessage("a2", [stay("apple", "Apple Orchard Resort & Spa", 24459, 34.15)], ["Best rated", "Lowest price"], { preference: "cheapest_decent" })
  const thread = [
    { id: "u1", role: "user", content: "What is the current hotel price in Srinagar?" },
    first,
    { id: "u2", role: "user", content: "Cheapest decent option" },
    second,
  ]

  it("keeps each reply's suggestions after a later refinement", () => {
    const next = appendConversation(
      [thread[0], first],
      { id: "u2", role: "user", content: "Cheapest decent option" },
      second,
    )
    expect(suggestionsByReply(next)).toEqual([
      { id: "a1", followUps: ["Cheapest decent option", "Houseboat"] },
      { id: "a2", followUps: ["Best rated", "Lowest price"] },
    ])
    expect(replySuggestions(next[1])).not.toEqual(replySuggestions(next[3]))
    expect(next[1].content).toBe("Live hotel results")
  })

  it("restores the exact earlier shortlist and then the newest search", () => {
    const turns = hotelTurnsFrom(thread)
    const earlier = selectHotelShortlist(turns, "a1")
    expect(earlier.viewingEarlier).toBe(true)
    expect(earlier.card.data.hotels.map((hotel) => [hotel.name, hotel.price, hotel.coordinates.lat])).toEqual([
      ["Sarovar Portico", 5892, 34.08],
    ])
    expect(earlier.card.data).toMatchObject({
      checkIn: "2026-11-01",
      checkOut: "2026-11-03",
      guests: 2,
      source: "serpapi",
    })
    expect(historicalPriceNotice(true)).toMatch(/earlier search/i)

    const latest = selectHotelShortlist(turns, null)
    expect(latest.viewingEarlier).toBe(false)
    expect(latest.card.data.hotels[0].name).toBe("Apple Orchard Resort & Spa")
    expect(turns[0].card.data.hotels[0]).toMatchObject({ name: "Sarovar Portico", price: 5892 })
    expect(historicalPriceNotice(false)).toBe("")
  })

  it("does not replace an earlier shortlist when a new search arrives", () => {
    let view = reduceHotelView(null, { type: "new-search", latestId: "a1" })
    view = reduceHotelView(view, { type: "show", id: "a1", turns: hotelTurnsFrom([first]) })
    view = reduceHotelView(view, { type: "new-search", latestId: "a2" })
    const shown = selectHotelShortlist(hotelTurnsFrom(thread), view.pinnedId)
    expect(view.pinnedId).toBeNull()
    expect(shown.card.data.hotels[0].price).toBe(24459)
    expect(hotelTurnsFrom(thread)[0].card.data.hotels[0].price).toBe(5892)
  })

  it("syncs the map to the selected shortlist and keeps unselected stays in compare", () => {
    const broad = hotelMapMarkers([stay("sarovar", "Sarovar Portico", 5892, 34.08), stay("grand", "WelcomHeritage Grand", 8748, 34.09)])
    const narrow = hotelMapMarkers([stay("apple", "Apple Orchard Resort & Spa", 24459, 34.15)])
    expect(syncedHotelSelection(broad, "sarovar")).toBe("sarovar")
    expect(syncedHotelSelection(narrow, "sarovar")).toBeNull()
    expect(narrow.map((marker) => marker.id)).toEqual(["apple"])

    const stays = [stay("a", "A", 10, 1), stay("b", "B", 20, 2), stay("c", "C", 30, 3)]
    const compared = comparisonView(stays, ["a", "c"])
    expect(compared.listed).toHaveLength(3)
    expect(compared.compared.map((hotel) => hotel.id)).toEqual(["a", "c"])
  })

  it("summarizes a hotel reply from its saved card instead of raw provider URLs", () => {
    const raw = [
      "Live hotel results for Srinagar, 2026-11-01 to 2026-11-03, 2 adults, source serpapi.",
      "- Sarovar Portico: INR 5892, rating 4.3 https://www.google.com/travel/search?q=SarovarPorticoSrinagarVeryLongUnbrokenUrl",
      "- WelcomHeritage Grand: INR 8748, rating 4.6 https://www.google.com/travel/search?q=WelcomHeritageGrandSrinagarVeryLongUnbrokenUrl",
    ].join("\n")
    const filtered = hotelMessage("a2", [stay("apple", "Apple Orchard Resort & Spa", 24459, 34.15)], ["Best rated"], {
      preference: "cheapest_decent",
      limitation: "Lowest price among returned stays rated at least 4.",
    })
    filtered.content = raw
    const text = displayedChatText(filtered)
    expect(text).toBe(hotelReplyText(filtered))
    expect(text).toMatch(/1 stay is shown in the results/)
    expect(text).toMatch(/not a historical guide estimate/)
    expect(text).toMatch(/Lowest price among returned stays rated at least 4/)
    expect(text).toMatch(/source serpapi/)
    expect(text).not.toMatch(/https:\/\//)
    expect(text).not.toMatch(/Sarovar Portico/)

    const broad = hotelMessage("a1", [stay("sarovar", "Sarovar Portico", 5892, 34.08), stay("grand", "WelcomHeritage Grand", 8748, 34.09)], ["Houseboat"])
    broad.content = raw
    expect(displayedChatText(broad)).toMatch(/2 stays are shown in the results/)
    const active = selectHotelShortlist(hotelTurnsFrom([broad, filtered]), null)
    expect(active.card.data.hotels).toHaveLength(1)
    expect(displayedChatText(filtered).match(/1 stay/)).toBeTruthy()
    expect(broad.cards[0].data.hotels).toHaveLength(2)
  })

  it("keeps a non-hotel reply unchanged", () => {
    const clarification = { id: "c1", role: "assistant", content: "What are the check-in and check-out dates?" }
    expect(displayedChatText(clarification)).toBe("What are the check-in and check-out dates?")
    expect(hotelReplyText(clarification)).toBeNull()
  })

  it("does not keep the previous conversation's stays, selection, or map", () => {
    const previous = discoveryForSession({
      sessionId: "sri",
      messages: [
        { id: "u1", role: "user", content: "What is the current hotel price in Sri Lanka?" },
        hotelMessage("a1", [stay("colombo", "Colombo Court", 9000, 6.9)], [], { destination: "Sri Lanka", guests: 2, checkIn: "2026-11-01", checkOut: "2026-11-03" }),
      ],
    })
    expect(previous.markers.map((marker) => marker.id)).toEqual(["colombo"])
    expect(previous.selectedId).toBeNull()
    expect(previous.compareIds).toEqual([])

    const plan = discoveryForSession({
      sessionId: "plan",
      messages: [{ id: "u2", role: "user", content: "Plan a trip for Jammu Kashmir." }],
    })
    expect(plan.card).toBeNull()
    expect(plan.hotels).toEqual([])
    expect(plan.markers).toEqual([])
    expect(plan.selectedId).toBeNull()
    expect(plan.compareIds).toEqual([])
    expect(plan.searched).toBe(false)

    const goa = discoveryForSession({
      sessionId: "goa",
      messages: [
        hotelMessage("b1", [stay("goa-inn", "Goa Inn", 4000, 15.4)], [], { destination: "Goa", checkIn: "2026-12-01", checkOut: "2026-12-04", guests: 3 }),
      ],
    })
    expect(goa.hotels.map((hotel) => hotel.name)).toEqual(["Goa Inn"])
    expect(goa.markers.map((marker) => marker.id)).toEqual(["goa-inn"])
    expect(goa.destination).toBe("Goa")
    expect(goa.checkIn).toBe("2026-12-01")
    expect(goa.guests).toBe(3)
    expect(goa.selectedId).toBeNull()
    expect(goa.compareIds).toEqual([])
    expect(goa.searched).toBe(false)
  })

  it("uses only the opened conversation's stays and clears the previous selection", () => {
    const previous = discoveryForSession({
      sessionId: "sri",
      messages: [hotelMessage("a1", [stay("colombo", "Colombo Court", 9000, 6.9)], [], { destination: "Sri Lanka", guests: 2, checkIn: "2026-11-01", checkOut: "2026-11-03" })],
    })
    expect(previous.markers.map((marker) => marker.id)).toEqual(["colombo"])
    expect(previous.selectedId).toBeNull()

    const plan = discoveryForSession({
      sessionId: "plan",
      messages: [{ id: "u", role: "user", content: "Plan a trip for Jammu Kashmir" }],
    })
    expect(plan.card).toBeNull()
    expect(plan.hotels).toEqual([])
    expect(plan.markers).toEqual([])
    expect(plan.compareIds).toEqual([])
    expect(plan.searched).toBe(false)

    const goa = discoveryForSession({
      sessionId: "goa",
      messages: [hotelMessage("b1", [stay("goa-inn", "Goa Inn", 4000, 15.4)], [], { destination: "Goa", guests: 3, checkIn: "2026-12-01", checkOut: "2026-12-04" })],
    })
    expect(goa.hotels.map((hotel) => hotel.name)).toEqual(["Goa Inn"])
    expect(goa.markers.map((marker) => marker.id)).toEqual(["goa-inn"])
    expect(goa.checkIn).toBe("2026-12-01")
    expect(goa.guests).toBe(3)
    expect(goa.selectedId).toBeNull()
    expect(goa.compareIds).toEqual([])
    expect(goa.searched).toBe(false)
  })

  it("recognizes a hotel refinement chip without treating it as a new conversation", () => {
    expect(isHotelRefinementPrompt("Cheapest decent option")).toBe(true)
    expect(isHotelRefinementPrompt("Budget stay")).toBe(true)
    expect(isHotelRefinementPrompt("Value for money")).toBe(true)
    expect(isHotelRefinementPrompt("Tell me a joke about packing")).toBe(false)
  })
})
