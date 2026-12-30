import { describe, expect, it } from "vitest"
import { copilotSearchMessage, executeCopilotQuickAction, followUpMessage } from "./copilotActions"

describe("copilot suggestions", () => {
  it("sends hotel and flight buttons through the chat search", async () => {
    expect(copilotSearchMessage({ id: "show_hotels", label: "Show hotels in Srinagar" })).toBe("Show hotels in Srinagar")
    expect(copilotSearchMessage({ id: "show_flights", label: "Show flights to Srinagar" })).toBe("Show flights to Srinagar")
    expect(copilotSearchMessage({ id: "show_hotels", label: "Show hotels", payload: { destination: "Srinagar" } })).toBe("Show hotels in Srinagar")

    const hotels = await executeCopilotQuickAction({ id: "show_hotels", label: "Show hotels in Srinagar" }, { itineraryId: "trip-1", navigate: () => { throw new Error("should stay in chat") } })
    const flights = await executeCopilotQuickAction({ id: "show_flights", label: "Show flights to Srinagar" })
    expect(hotels).toEqual({ handled: false, message: "Show hotels in Srinagar" })
    expect(flights).toEqual({ handled: false, message: "Show flights to Srinagar" })
  })

  it("submits the suggested follow-up text unchanged", () => {
    expect(followUpMessage("What are the best hotels in Srinagar?")).toBe("What are the best hotels in Srinagar?")
    expect(followUpMessage({ prompt: "Can you search for flights to Srinagar?" })).toBe("Can you search for flights to Srinagar?")
  })
})
