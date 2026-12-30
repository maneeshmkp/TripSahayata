import { describe, expect, it } from "vitest"
import { hotelPriceBasisLabel, listedHotelPrice } from "./copilotPrice"
import {
  compareHotelRows,
  conversationHasHotelWorkspace,
  copilotWorkspaceHost,
  discoveryGridColumns,
  discoveryMapLayoutKey,
  discoveryPanels,
  discoveryResizeEnabled,
  discoveryResultTitle,
  discoveryPresentation,
  readDiscoveryColumns,
  resizeDiscoveryColumns,
  writeDiscoveryColumns,
  hotelMapMarkers,
  markerForHotel,
  nextCopilotNavigation,
  workspaceLayoutWidth,
} from "./hotelDiscoveryView"
import { executeCopilotQuickAction } from "./copilotActions"

const grand = {
  id: "grand",
  name: "WelcomHeritage Grand, Srinagar",
  price: 8748,
  priceBasis: "per_night",
  currency: "INR",
  rating: 4.6,
  reviewCount: 427,
  coordinates: { lat: 34.08, lng: 74.8 },
  amenities: ["Free Wi-Fi"],
}

const unpriced = { id: "boat", name: "Dal Houseboat", price: null, pricePerNight: 0, totalPrice: 0, currency: "INR" }

describe("hotel discovery view", () => {
  it("formats a nightly price and leaves a missing price empty", () => {
    expect(listedHotelPrice(grand)).toBe(8748)
    expect(hotelPriceBasisLabel(grand)).toBe("per night")
    expect(listedHotelPrice(unpriced)).toBeNull()
    expect(hotelPriceBasisLabel(unpriced)).toBe("")
  })

  it("plots only valid coordinates and connects a card to its marker", () => {
    const markers = hotelMapMarkers([grand, unpriced, { id: "bad", name: "Bad", coordinates: { lat: 999, lng: 10 } }])
    expect(markers).toEqual([{ id: "grand", lat: 34.08, lng: 74.8, title: grand.name }])
    expect(markerForHotel(markers, "grand")?.title).toBe(grand.name)
    expect(markerForHotel(markers, "boat")).toBeNull()
  })

  it("compares selected stays without unsupported fields", () => {
    const table = compareHotelRows([grand, { id: "inn", name: "Zostel Srinagar", price: 1635, priceBasis: "per_night", currency: "INR", rating: 4.6 }])
    expect(table.rows.map((row) => row.label)).toEqual(["Price", "Rating", "Reviews", "Amenities"])
    expect(table.rows.find((row) => row.label === "Reviews").values[1]).toBeNull()
  })

  it("names a nightly sort without calling it the cheapest stay available", () => {
    expect(discoveryResultTitle("cheapest_available", "Sri Lanka")).toBe("Lowest nightly price among returned stays")
    expect(discoveryResultTitle("lowest_price")).toBe("Lowest nightly price among returned stays")
    expect(discoveryResultTitle("", "Colombo")).toBe("Stays in Colombo")
    expect(discoveryGridColumns("columns")).toContain("minmax(0, 1fr)")
  })

  it("resizes chat and map without crossing the column limits", () => {
    const start = { chat: 360, map: 320, viewport: 1280 }
    const widerChat = resizeDiscoveryColumns({ ...start, divider: "chat", delta: 80 })
    expect(widerChat.chat).toBe(440)
    expect(widerChat.map).toBe(320)
    expect(widerChat.results).toBe(520)

    const widerMap = resizeDiscoveryColumns({ ...start, divider: "map", delta: -120 })
    expect(widerMap.map).toBe(440)
    expect(widerMap.chat).toBe(360)
    expect(widerMap.results).toBe(480)

    const chatMax = resizeDiscoveryColumns({ ...start, divider: "chat", delta: 900 })
    expect(chatMax.chat).toBeLessThanOrEqual(560)
    expect(chatMax.results).toBeGreaterThanOrEqual(320)

    const mapMax = resizeDiscoveryColumns({ ...start, divider: "map", delta: -900 })
    expect(mapMax.map).toBeLessThanOrEqual(720)
    expect(mapMax.results).toBeGreaterThanOrEqual(320)
    expect(discoveryMapLayoutKey(start)).not.toBe(discoveryMapLayoutKey(widerMap))
    expect(discoveryResizeEnabled("columns")).toBe(true)
    expect(discoveryResizeEnabled("tabs")).toBe(false)
    expect(discoveryResizeEnabled("split")).toBe(false)

    const storage = { value: "", getItem: () => storage.value, setItem: (_key, next) => { storage.value = next } }
    writeDiscoveryColumns(storage, widerChat)
    expect(readDiscoveryColumns(storage).chat).toBe(440)
  })

  it("uses columns on a desktop width, a split on a tablet, and tabs on a phone", () => {
    expect(discoveryPanels(1280).mode).toBe("columns")
    expect(discoveryPanels(1280).panels).toEqual(["chat", "results", "map"])
    expect(discoveryPanels(900).mode).toBe("split")
    expect(discoveryPanels(390).mode).toBe("tabs")
    expect(discoveryPanels(390).panels).toEqual(["chat", "results", "map"])
  })

  it("reopens a hotel conversation from Profile or Settings as the full workspace", () => {
    const hotelThread = [{ id: "a1", role: "assistant", cards: [{ type: "hotel", data: { destination: "Srinagar", hotels: [grand] } }] }]
    const welcome = [{ id: "welcome", role: "assistant", content: "Hi" }]
    expect(conversationHasHotelWorkspace(hotelThread)).toBe(true)
    expect(conversationHasHotelWorkspace(welcome)).toBe(false)
    const onProfile = { pathname: "/profile", viewportWide: true, profileDock: true }
    expect(copilotWorkspaceHost({ ...onProfile, open: false, workspaceMode: "dock", messages: hotelThread })).toEqual({
      host: "profile-dock",
      fullPage: false,
      layout: "embedded",
    })
    const opened = nextCopilotNavigation({ type: "open-saved", sessionId: "sess-1", messages: hotelThread })
    expect(opened).toMatchObject({ open: true, workspaceMode: "full", fullPage: true, searched: false, sessionId: "sess-1" })
    expect(copilotWorkspaceHost({ ...onProfile, open: opened.open, workspaceMode: opened.workspaceMode, messages: opened.messages })).toEqual({
      host: "full-page",
      fullPage: true,
      layout: "workspace",
    })
    const closed = nextCopilotNavigation({ type: "close" }, opened)
    expect(closed.messages).toBe(opened.messages)
    expect(closed).toMatchObject({ open: false, workspaceMode: "dock", fullPage: false, sessionId: "sess-1" })
    expect(copilotWorkspaceHost({ ...onProfile, ...closed })).toMatchObject({ host: "profile-dock", fullPage: false, layout: "embedded" })
    const fresh = nextCopilotNavigation({ type: "new-chat" }, opened)
    expect(fresh).toMatchObject({ workspaceMode: "dock", fullPage: false, searched: false, sessionId: null })
    expect(conversationHasHotelWorkspace(fresh.messages)).toBe(false)
    const refreshed = nextCopilotNavigation({ type: "refresh", presentation: "full", sessionId: "sess-1", messages: hotelThread })
    expect(refreshed).toMatchObject({ fullPage: true, searched: false, workspaceMode: "full" })
    expect(nextCopilotNavigation({ type: "refresh", presentation: "dock", sessionId: "sess-1", messages: hotelThread }).fullPage).toBe(false)
    expect(discoveryPresentation({ workspaceMode: "dock", viewportWidth: 1440 }).mode).toBe("embedded")
    expect(discoveryPresentation({ workspaceMode: "full", viewportWidth: 1440 }).mode).toBe("columns")
    expect(discoveryPresentation({ workspaceMode: "full", viewportWidth: 390 }).mode).toBe("tabs")
    expect(workspaceLayoutWidth(400, 1440)).toBe(400)
    expect(discoveryPanels(400).mode).not.toBe("columns")
  })

  it("sends a hotel preference button as a follow-up message", async () => {
    const result = await executeCopilotQuickAction({ id: "hotel_pref", label: "Cheapest decent option" })
    expect(result).toEqual({ handled: false, message: "Cheapest decent option" })
  })
})
