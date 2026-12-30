import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { composeUserJourneys, withJourneyCovers } from "../services/trips/userJourneys.js"

describe("composeUserJourneys", () => {
  it("features the trip the traveler photographed and still lists a newer planned trip", () => {
    const kashmirDay = "69d88837b2d31519357a4ad2"
    const cards = composeUserJourneys(
      [
        {
          _id: "odisha",
          title: "Odisha Temple Cultural Escape",
          destination: "Odisha Temple",
          ownerId: "user-1",
          createdAt: "2026-07-03T13:50:46.202Z",
          days: [{ _id: "odisha-day", dayNumber: 1, dayLabel: "Arrival", hotel: { name: "Temple Hotel" }, activities: [{ name: "Temple", skipped: false }] }],
        },
        {
          _id: "kashmir",
          title: "Jammu Kashmir & Vaishno Devi Spiritual + Scenic Trip",
          destination: "Jammu, Katra, Srinagar, Kashmir, India",
          ownerId: null,
          createdAt: "2026-04-10T05:18:49.275Z",
          days: [
            { _id: kashmirDay, dayNumber: 1, dayLabel: "Jammu Arrival → Katra", hotel: { name: "Katra stay" }, activities: [] },
            { _id: "day-3", dayNumber: 3, dayLabel: "Srinagar", hotel: { name: "" }, activities: [] },
          ],
        },
      ],
      [{ tripId: "kashmir", dayId: kashmirDay, count: 5 }],
    )
    assert.equal(cards[0].id, "kashmir")
    assert.equal(cards[0].memoryCount, 5)
    assert.equal(cards[0].days[0].memoryCount, 5)
    assert.equal(cards[0].days[1].memoryCount, 0)
    assert.equal(cards[1].id, "odisha")
    assert.equal(cards[1].owned, true)
  })

  it("gives each trip its own destination cover", () => {
    const [jammu, goa] = withJourneyCovers([
      { id: "jammu", destination: "Jammu, Katra, Srinagar, Kashmir, India", title: "Jammu Kashmir & Vaishno Devi", coverImage: null },
      { id: "goa", destination: "Goa, India", title: "Goa Budget Escape", coverImage: null },
    ])
    assert.equal(jammu.coverImage.associated, true)
    assert.equal(goa.coverImage.associated, true)
    assert.notEqual(jammu.coverImage.url, goa.coverImage.url)
    assert.match(goa.coverImage.url, /1512343879784/)
  })
})
