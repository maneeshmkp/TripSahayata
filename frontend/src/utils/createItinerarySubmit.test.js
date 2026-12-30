import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { buildItineraryCreatePayload } from "./createItinerarySubmit"
import { addItineraryDay, applyItineraryLengthChange, blankItineraryDays, removeItineraryDay } from "./itineraryDuration"

const createPage = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../pages/CreateItinerary.jsx"), "utf8")

function templateForm({ title, destination, nights, description, highlights }) {
  return {
    title,
    destination,
    numberOfNights: nights,
    description,
    budget: { min: "", max: "", currency: "INR" },
    highlights,
    tags: [],
    days: blankItineraryDays(nights + 1),
  }
}

function changeLength(form, change) {
  return applyItineraryLengthChange(form, change(form))
}

function payloadOf(form) {
  return buildItineraryCreatePayload(form, form.highlights)
}

function expectAligned(payload, nights, description) {
  expect(payload.numberOfNights).toBe(nights)
  expect(payload.totalDays).toBe(payload.days.length)
  expect(payload.days).toHaveLength(nights + 1)
  expect(payload.days.at(-1).dayNumber).toBe(nights + 1)
  expect(payload.days.at(-1).dayLabel).toBe("Departure")
  expect(payload.description).toBe(description)
  expect(payload.days.every((day) => day.hotel.name === "" && day.activities[0].name === "")).toBe(true)
}

describe("create itinerary payload", () => {
  const jaipurDescription = "Template outline for 3-day Jaipur getaway. Not an AI-generated itinerary. 3 days (2 nights)."
  const jaipur = templateForm({
    title: "3-day Jaipur getaway template",
    destination: "Jaipur",
    nights: 2,
    description: jaipurDescription,
    highlights: ["Old city", "Amber Fort area", "Departure day"],
  })

  it("sends the Jaipur template at 2 nights and 3 days", () => {
    const payload = payloadOf(jaipur)
    expectAligned(payload, 2, jaipurDescription)
    expect(payload.days.map((day) => day.dayLabel)).toEqual(["", "", "Departure"])
    expect(payload.destination).toBe("Jaipur")
    expect(payload.title).toBe("3-day Jaipur getaway template")
  })

  it("sends the day list and description after Add Day, then the restored list after Remove Day", () => {
    const longer = changeLength(jaipur, addItineraryDay)
    const added = payloadOf(longer)
    expectAligned(
      added,
      3,
      "Template outline for 3-day Jaipur getaway. Not an AI-generated itinerary. 4 days (3 nights).",
    )
    expect(added.days.map((day) => day.dayLabel)).toEqual(["", "", "", "Departure"])

    const visible = changeLength(longer, (form) => removeItineraryDay(form, 2))
    const restored = payloadOf(visible)
    expectAligned(restored, 2, jaipurDescription)
    expect(restored.days.map((day) => day.dayLabel)).toEqual(["", "", "Departure"])
    expect(restored.days).not.toEqual(added.days)
    expect(restored.totalDays).toBe(visible.days.length)
    expect(restored.numberOfNights).toBe(visible.numberOfNights)
  })

  it("sends the Kashmir minimum of 1 night and 2 days", () => {
    const kashmir = templateForm({
      title: "Kashmir scenic escape template",
      destination: "Srinagar",
      nights: 3,
      description: "Template outline for Kashmir scenic escape. Not an AI-generated itinerary. 4 days (3 nights).",
      highlights: ["Dal Lake area", "A day around Srinagar", "Departure"],
    })
    const shortest = [0, 0].reduce((form) => changeLength(form, (current) => removeItineraryDay(current, 0)), kashmir)
    const payload = payloadOf(shortest)
    expectAligned(
      payload,
      1,
      "Template outline for Kashmir scenic escape. Not an AI-generated itinerary. 2 days (1 nights).",
    )
    expect(payload.days.map((day) => day.dayLabel)).toEqual(["", "Departure"])
    expect(payload.title).toBe("Kashmir scenic escape template")
  })

  it("keeps a user-edited description while the day list changes", () => {
    const edited = { ...jaipur, description: "My notes for Jaipur. Still says 3 days (2 nights)." }
    const longer = changeLength(edited, addItineraryDay)
    const payload = payloadOf(longer)
    expect(payload.description).toBe("My notes for Jaipur. Still says 3 days (2 nights).")
    expect(payload.numberOfNights).toBe(3)
    expect(payload.totalDays).toBe(4)
    expect(payload.days.at(-1).dayLabel).toBe("Departure")
  })

  it("does not give a manual lodging record a rating, and keeps a provider rating", () => {
    const blank = blankItineraryDays(3)
    expect(blank.every((day) => day.hotel.rating === undefined)).toBe(true)
    const manual = payloadOf(jaipur)
    expect(manual.days.every((day) => day.hotel.rating === undefined)).toBe(true)

    const withProvider = {
      ...jaipur,
      days: jaipur.days.map((day, index) =>
        index === 0
          ? {
              ...day,
              hotel: {
                ...day.hotel,
                rating: 4.6,
                discovery: { source: "serpapi", sourceId: "provider-stay" },
              },
            }
          : { ...day, hotel: { ...day.hotel, rating: 4 } },
      ),
    }
    const payload = payloadOf(withProvider)
    expect(payload.days[0].hotel.rating).toBe(4.6)
    expect(payload.days[0].hotel.discovery.sourceId).toBe("provider-stay")
    expect(payload.days[1].hotel.rating).toBeUndefined()
    expect(createPage).not.toContain("rating: 4")
    expect(createPage).not.toContain("?? 4")
  })

  it("builds the submit body from the current formData argument", () => {
    expect(createPage).toContain("buildItineraryCreatePayload(formData, finalHighlights)")
    expect(createPage).toContain("applyItineraryLengthChange(prev, addItineraryDay(prev))")
    expect(createPage).toContain("applyItineraryLengthChange(prev, removeItineraryDay(prev, dayIndex))")
  })
})
