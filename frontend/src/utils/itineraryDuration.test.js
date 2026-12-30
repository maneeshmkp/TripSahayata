import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { buildItineraryCreatePayload } from "./createItinerarySubmit"
import {
  addItineraryDay,
  applyItineraryLengthChange,
  blankItineraryDays,
  dayHeading,
  draftFromGenerated,
  removeItineraryDay,
  syncTemplateDescription,
  tripLength,
} from "./itineraryDuration"

const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../pages/AiPersonalizedItinerary.jsx"), "utf8")

describe("itinerary duration", () => {
  it("turns nights into nights + 1 days", () => {
    expect(tripLength(1)).toEqual({ nights: 1, days: 2 })
    expect(tripLength(2)).toEqual({ nights: 2, days: 3 })
    expect(tripLength(3)).toEqual({ nights: 3, days: 4 })
    expect(tripLength(5)).toEqual({ nights: 5, days: 6 })
    expect(tripLength(2.5)).toBeNull()
  })

  it("keeps the generated day count for save and edit", () => {
    const days = [{ dayNumber: 1 }, { dayNumber: 2 }, { dayNumber: 3 }]
    const draft = draftFromGenerated({ numberOfNights: 2, days, destination: "Kanpur" })
    expect(draft.matches).toBe(true)
    expect(draft.totalDays).toBe(3)
    expect(draft.days).toHaveLength(3)
    expect(draft.days).toBe(days)
  })

  it("keeps the itinerary page on a balanced light layout", () => {
    expect(page).toContain("lg:grid-cols-2")
    expect(page).toContain("items-start")
    expect(page).not.toContain("from-[#0b3b24]")
    expect(page).toContain("Template outline, not an AI-generated")
    expect(page).toContain("Budget estimate")
  })

  it("pads a template prefill to nights plus one blank days", () => {
    const days = blankItineraryDays(tripLength(2).days)
    expect(days).toHaveLength(3)
    expect(days.map((day) => day.dayNumber)).toEqual([1, 2, 3])
    expect(days.every((day) => day.activities[0].name === "")).toBe(true)
    expect(days[2].dayLabel).toBe("Departure")
    expect(days[2].activities[0].duration).toBe("")
    expect(JSON.stringify(days)).not.toMatch(/Explore|booked|Hotel/)
    const createPage = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../pages/CreateItinerary.jsx"), "utf8")
    expect(createPage).toContain("blankItineraryDays(selectedLength.days)")
    expect(createPage).toContain("applyItineraryLengthChange")
    expect(createPage).toContain("buildItineraryCreatePayload(formData, finalHighlights)")
    expect(createPage).not.toContain("Activity cost estimate (live)")
    const discoverPage = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../pages/Discovery.jsx"), "utf8")
    expect(discoverPage).toContain("discoveryStateFromSearch")
    expect(discoverPage).toContain("setSearchParams")
  })

  it("keeps nights plus one and the departure day when the length changes", () => {
    const jaipur = { numberOfNights: 2, days: blankItineraryDays(3) }
    const longer = addItineraryDay(jaipur)
    expect(longer.numberOfNights).toBe(3)
    expect(longer.days).toHaveLength(4)
    expect(longer.days.at(-1).dayLabel).toBe("Departure")
    expect(longer.days[2].activities[0].name).toBe("")
    const back = removeItineraryDay(longer, 2)
    expect(back.numberOfNights).toBe(2)
    expect(back.days).toHaveLength(3)
    expect(back.days.at(-1).dayLabel).toBe("Departure")
    const manali = { numberOfNights: 4, days: blankItineraryDays(5) }
    const shortest = [0, 1, 2].reduce((form) => removeItineraryDay(form, 0), manali)
    expect(shortest.numberOfNights).toBe(1)
    expect(shortest.days).toHaveLength(2)
    expect(removeItineraryDay(shortest, 0)).toEqual({ numberOfNights: 1, days: shortest.days })
  })

  it("keeps an untouched template description aligned with the day count", () => {
    const kashmir = {
      numberOfNights: 3,
      description: "Template outline for Kashmir scenic escape. Not an AI-generated itinerary. 4 days (3 nights).",
      days: blankItineraryDays(4),
    }
    const shortened = [0, 0].reduce(
      (form) => applyItineraryLengthChange(form, removeItineraryDay(form, 0)),
      kashmir,
    )
    expect(shortened.numberOfNights).toBe(1)
    expect(shortened.days).toHaveLength(2)
    expect(shortened.days.at(-1).dayLabel).toBe("Departure")
    expect(shortened.description).toBe(
      "Template outline for Kashmir scenic escape. Not an AI-generated itinerary. 2 days (1 nights).",
    )
    expect(shortened.days.every((day) => day.activities[0].name === "" && day.hotel.name === "")).toBe(true)

    const edited = applyItineraryLengthChange(
      { ...shortened, description: "My own notes. Still mentions 4 days (3 nights)." },
      addItineraryDay(shortened),
    )
    expect(edited.description).toBe("My own notes. Still mentions 4 days (3 nights).")
    expect(syncTemplateDescription("A custom description", 2, 3)).toBe("A custom description")
  })

  it("builds the create payload from the latest day list", () => {
    const jaipur = {
      title: "3-day Jaipur getaway template",
      destination: "Jaipur",
      numberOfNights: 2,
      description: "Template outline for 3-day Jaipur getaway. Not an AI-generated itinerary. 3 days (2 nights).",
      budget: { min: "", max: "", currency: "INR" },
      highlights: ["Old city", "Amber Fort area", "Departure day"],
      tags: [],
      days: blankItineraryDays(3),
    }
    const longer = applyItineraryLengthChange(jaipur, addItineraryDay(jaipur))
    const visible = applyItineraryLengthChange(longer, removeItineraryDay(longer, 2))
    const payload = buildItineraryCreatePayload(visible, visible.highlights)

    expect(longer.days).toHaveLength(4)
    expect(payload.numberOfNights).toBe(2)
    expect(payload.totalDays).toBe(3)
    expect(payload.days).toHaveLength(3)
    expect(payload.days.map((day) => day.dayLabel)).toEqual(["", "", "Departure"])
    expect(payload.days.every((day) => day.activities[0].name === "")).toBe(true)
    expect(payload.description).toBe(visible.description)
    expect(payload.days).not.toEqual(longer.days)
  })

  it("does not repeat a day number that is already in the label", () => {
    expect(dayHeading({ dayNumber: 2, dayLabel: "Day 2 — food & street eats" }).label).toBe("food & street eats")
  })
})
