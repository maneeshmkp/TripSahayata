import { describe, expect, it } from "vitest"
import { hotelStayDuration, hotelStayLabel, hotelStayRange } from "./hotelStayDisplay"

describe("hotel stay display", () => {
  it("describes one continuous stay without repeating each day", () => {
    const stay = { hotelName: "Goa Central Hotel", location: "Goa, India", startDay: 1, endDay: 4 }
    expect(hotelStayRange(stay)).toBe("Day 1 → Day 4")
    expect(hotelStayDuration(stay)).toBe("4-day stay")
    expect(hotelStayLabel(stay)).toBe("Goa Central Hotel, Goa, India, Day 1 → Day 4, 4-day stay")
  })

  it("keeps a one-day stay singular", () => {
    const stay = { hotelName: "Hotel A", location: "", startDay: 2, endDay: 2 }
    expect(hotelStayDuration(stay)).toBe("1-day stay")
    expect(hotelStayRange(stay)).toBe("Day 2")
  })
})
