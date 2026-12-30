import { describe, expect, it } from "vitest"
import { planBody, planMessage, saveBody, shown } from "./discoveryPlan.js"

const hotel = {
  id: "h1",
  sourceId: "h1",
  source: "serpapi",
  type: "hotel",
  name: "Riverside",
  price: null,
  rating: null,
}

describe("discovery plan helpers", () => {
  it("labels missing provider fields", () => {
    expect(shown(null)).toBe("Not provided")
    expect(shown(4.2)).toBe("4.2")
  })

  it("builds a save payload without inventing a price", () => {
    expect(saveBody(hotel).price).toBeNull()
    expect(saveBody(hotel).sourceId).toBe("h1")
  })

  it("builds an add-to-trip body for a chosen day", () => {
    const body = planBody(hotel, { dayNumber: 2, time: "15:00" })
    expect(body.dayNumber).toBe(2)
    expect(body.allowDuplicate).toBe(false)
    expect(body.item.name).toBe("Riverside")
  })

  it("explains a duplicate add and a successful plan", () => {
    expect(planMessage({ duplicate: true })).toMatch(/already planned/)
    expect(planMessage({ duplicate: false, expenseCountUnchanged: true })).toMatch(/not a booking/)
  })
})
