import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { mapSerpApiHotelProperty } from "../services/serpApiAvailabilityService.js"
import { quotedHotelPrice } from "../services/copilot/copilotTravelActions.js"
import { runCopilotChat } from "../services/copilot/copilotService.js"

const PRICED = {
  name: "WelcomHeritage Grand, Srinagar",
  overall_rating: 4.6,
  rate_per_night: { lowest: "₹8,748", extracted_lowest: 8748 },
  total_rate: { lowest: "₹17,496", extracted_lowest: 17496 },
  link: "https://www.google.com/travel/hotels/welcomheritage",
  amenities: ["Free Wi-Fi", "Breakfast"],
}

const UNPRICED = {
  name: "Dal Houseboat",
  overall_rating: 4.2,
  link: "https://www.google.com/travel/hotels/houseboat",
}

describe("SerpAPI hotel prices", () => {
  it("keeps a returned nightly price and leaves a missing price empty", () => {
    const priced = mapSerpApiHotelProperty(PRICED, {
      checkIn: "2026-11-01",
      nights: 2,
      currency: "INR",
      destination: "Srinagar",
    })
    const missing = mapSerpApiHotelProperty(UNPRICED, {
      checkIn: "2026-11-01",
      nights: 2,
      currency: "INR",
      destination: "Srinagar",
    })

    assert.equal(priced.name, "WelcomHeritage Grand, Srinagar")
    assert.equal(priced.rating, 4.6)
    assert.equal(priced.currency, "INR")
    assert.equal(priced.price, 8748)
    assert.equal(priced.pricePerNight, 8748)
    assert.equal(priced.totalPrice, 17496)
    assert.equal(priced.bookingLink, "https://www.google.com/travel/hotels/welcomheritage")
    assert.equal(priced.source, "serpapi")

    assert.equal(missing.name, "Dal Houseboat")
    assert.equal(missing.rating, 4.2)
    assert.equal(missing.price, null)
    assert.equal(missing.bookingLink, "https://www.google.com/travel/hotels/houseboat")
    assert.equal(quotedHotelPrice(missing), null)
  })

  it("puts the provider price on the hotel card and does not invent one", async () => {
    const result = await runCopilotChat({
      messages: [{ role: "user", content: "Show hotels in Srinagar from 2026-11-01 to 2026-11-03, 2 guests" }],
      llm: async () => {
        throw new Error("model should not run")
      },
      travel: (input) => import("../services/copilot/copilotTravelActions.js").then(({ answerTravelQuestion }) => answerTravelQuestion({
        ...input,
        searchHotels: async () => ({
          ok: true,
          source: "serpapi",
          hotels: [
            mapSerpApiHotelProperty(PRICED, { checkIn: "2026-11-01", nights: 2, currency: "INR", destination: "Srinagar" }),
            mapSerpApiHotelProperty(UNPRICED, { checkIn: "2026-11-01", nights: 2, currency: "INR", destination: "Srinagar" }),
          ],
        }),
      })),
    })

    const hotels = result.cards[0].data.hotels
    assert.equal(hotels[0].price, 8748)
    assert.equal(hotels[0].rating, 4.6)
    assert.match(result.reply, /INR 8748/)
    assert.equal(hotels[1].price, null)
    assert.match(result.reply, /Dal Houseboat: price not returned/)
    assert.equal(result.cards[0].data.source, "serpapi")
  })
})
