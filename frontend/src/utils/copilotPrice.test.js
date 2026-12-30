import { describe, expect, it } from "vitest"
import { listedHotelPrice } from "./copilotPrice"
import { formatStoredMoney } from "./formatCurrency"

const priced = {
  name: "WelcomHeritage Grand, Srinagar",
  rating: 4.6,
  currency: "INR",
  pricePerNight: 8748,
  totalPrice: 17496,
  bookingLink: "https://www.google.com/travel/hotels/welcomheritage",
  source: "serpapi",
}

const unpriced = {
  name: "Dal Houseboat",
  rating: 4.2,
  currency: "INR",
  price: null,
  pricePerNight: 0,
  totalPrice: 0,
  bookingLink: "https://www.google.com/travel/hotels/houseboat",
}

describe("copilot hotel card prices", () => {
  it("uses the SerpAPI nightly price and formats INR", () => {
    expect(listedHotelPrice(priced)).toBe(8748)
    expect(formatStoredMoney(listedHotelPrice(priced), priced.currency)).toMatch(/8,748|8748/)
    expect(formatStoredMoney(listedHotelPrice(priced), priced.currency)).toMatch(/₹|INR/)
  })

  it("does not invent a price when the provider omitted one", () => {
    expect(listedHotelPrice(unpriced)).toBeNull()
    expect(listedHotelPrice({ name: "No rate" })).toBeNull()
  })
})
