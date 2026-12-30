import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { itineraryRequestErrorMessage } from "./itineraryRequestError"
import {
  addScheduleActivity,
  addScheduleDay,
  buildScheduleUpdatePayload,
  editScheduleActivity,
  editScheduleDay,
  removeScheduleDay,
  scheduleClientError,
  scheduleDraftFromItinerary,
} from "./scheduleDraft"

const here = dirname(fileURLToPath(import.meta.url))
const scheduleTab = readFileSync(join(here, "../components/workspace/tabs/ScheduleTab.jsx"), "utf8")
const editor = readFileSync(join(here, "../components/workspace/schedule/ScheduleEditor.jsx"), "utf8")

function savedTrip() {
  return {
    _id: "64b0000000000000000000c1",
    numberOfNights: 1,
    days: [
      {
        _id: "64b0000000000000000000a1",
        dayNumber: 1,
        dayLabel: "",
        hotel: { name: "typed lodging", location: "typed area" },
        activities: [
          {
            _id: "64b0000000000000000000b1",
            name: "typed stop",
            description: "typed note",
            time: "10:00",
            location: "typed area",
            category: "sightseeing",
            duration: "",
            cost: 0,
            latitude: 26.9,
            longitude: 75.8,
          },
        ],
      },
      {
        _id: "64b0000000000000000000a2",
        dayNumber: 2,
        dayLabel: "Departure",
        hotel: { name: "typed lodging", location: "typed area" },
        activities: [
          {
            _id: "64b0000000000000000000b2",
            name: "typed departure",
            description: "typed note",
            time: "16:00",
            location: "typed area",
            category: "sightseeing",
            duration: "",
            cost: 0,
          },
        ],
      },
    ],
  }
}

describe("schedule draft editing", () => {
  it("keeps a cancelled draft off the saved itinerary", () => {
    const saved = savedTrip()
    const draft = scheduleDraftFromItinerary(saved)
    const edited = editScheduleActivity(
      editScheduleDay(draft, 0, "hotel.name", "typed lodging updated"),
      0,
      0,
      "name",
      "typed stop updated",
    )
    expect(saved.days[0].hotel.name).toBe("typed lodging")
    expect(saved.days[0].activities[0].name).toBe("typed stop")
    expect(edited.days[0].hotel.name).toBe("typed lodging updated")
    expect(buildScheduleUpdatePayload(edited).days[0].activities[0].name).toBe("typed stop updated")
  })

  it("adds and removes a day while nights stay one less than the day count", () => {
    const draft = scheduleDraftFromItinerary(savedTrip())
    const longer = addScheduleDay(draft)
    expect(longer.numberOfNights).toBe(2)
    expect(longer.days).toHaveLength(3)
    expect(longer.days.map((day) => day.dayLabel)).toEqual(["", "", "Departure"])
    expect(longer.days[0].activities[0].name).toBe("typed stop")
    const back = removeScheduleDay(longer, 1)
    expect(back.numberOfNights).toBe(1)
    expect(back.days.map((day) => day.dayLabel)).toEqual(["", "Departure"])
    expect(removeScheduleDay(back, 0)).toBe(back)
  })

  it("sends the latest draft to the schedule endpoint shape and omits an id for a new activity", () => {
    const withActivity = addScheduleActivity(scheduleDraftFromItinerary(savedTrip()), 0)
    const edited = editScheduleActivity(withActivity, 0, 1, "name", "typed new stop")
    const payload = buildScheduleUpdatePayload(edited)
    expect(payload.numberOfNights).toBe(1)
    expect(payload.days[0].activities[1]._id).toBeUndefined()
    expect(payload.days[0].activities[1].name).toBe("typed new stop")
    expect(payload.days.at(-1)._id).toBe("64b0000000000000000000a2")
  })

  it("keeps the draft and explains a validation or conflict failure", () => {
    const draft = editScheduleDay(scheduleDraftFromItinerary(savedTrip()), 0, "hotel.name", "")
    expect(scheduleClientError(draft)).toBe("Day 1: Hotel name is required.")
    expect(draft.days[0].activities[0].name).toBe("typed stop")
    const conflict = itineraryRequestErrorMessage(
      {
        message: "Request failed with status code 409",
        response: {
          status: 409,
          data: {
            error: "An activity linked to a memory, story, or booking cannot be removed.",
            details: [{ path: "activities", msg: "typed stop is linked to a memory and cannot be removed." }],
          },
        },
      },
      "Could not save the schedule.",
    )
    expect(conflict).toBe("typed stop is linked to a memory and cannot be removed.")
    const network = itineraryRequestErrorMessage(
      { message: "getaddrinfo ENOTFOUND db.example" },
      "Could not save the schedule.",
    )
    expect(network).toBe("Network error. Please check your connection.")
  })

  it("does not give an unrated lodging a provider rating, and leaves a provider rating on the saved trip", () => {
    const saved = savedTrip()
    saved.days[0].hotel.discovery = { source: "serpapi", sourceId: "provider-stay" }
    saved.days[0].hotel.rating = 4.6
    delete saved.days[1].hotel.rating

    const draft = scheduleDraftFromItinerary(saved)
    const added = addScheduleDay(draft)
    expect(added.days[1].hotel).toEqual({ name: "", location: "" })
    expect(added.days[1].hotel.rating).toBeUndefined()
    expect(added.days[1].hotel.discovery).toBeUndefined()

    const payload = buildScheduleUpdatePayload(editScheduleDay(draft, 0, "hotel.location", "typed new area"))
    expect(payload.days[0].hotel).toEqual({ name: "typed lodging", location: "typed new area" })
    expect(payload.days[1].hotel.rating).toBeUndefined()
    expect(saved.days[0].hotel.rating).toBe(4.6)
    expect(saved.days[0].hotel.discovery.sourceId).toBe("provider-stay")

    const showsProviderStars = (hotel) => Boolean(hotel?.discovery?.sourceId && hotel?.rating)
    expect(showsProviderStars({ rating: 4 })).toBe(false)
    expect(showsProviderStars({ rating: 4.6, discovery: { sourceId: "provider-stay" } })).toBe(true)
    expect(showsProviderStars(saved.days[1].hotel)).toBe(false)
    expect(scheduleTab).toContain("ratingAttribution(day.hotel?.discovery?.source, day.hotel?.rating)")
    expect(scheduleTab).toContain("Rating not from a stay provider")
  })

  it("discards a draft by reading the saved itinerary again", () => {
    const saved = savedTrip()
    const opened = scheduleDraftFromItinerary(saved)
    const edited = editScheduleDay(addScheduleDay(opened), 0, "hotel.name", "typed lodging changed")
    const cancelled = scheduleDraftFromItinerary(saved)
    expect(edited.days[0].hotel.name).toBe("typed lodging changed")
    expect(edited.days).toHaveLength(3)
    expect(cancelled).toEqual(opened)
    expect(saved.days).toHaveLength(2)
    expect(saved.days[0].hotel.name).toBe("typed lodging")
    expect(saved.days.at(-1).dayLabel).toBe("Departure")
    expect(editor).toContain("useState(() => scheduleDraftFromItinerary(itinerary))")
    expect(editor).toContain("onClick={onCancel}")
    expect(editor).not.toContain("setItinerary")
  })

  it("shows edit controls only for someone who can edit, and saves through the schedule endpoint", () => {
    expect(scheduleTab).toContain("canEdit && !editingSchedule")
    expect(scheduleTab).toContain("Edit schedule")
    expect(scheduleTab).toContain("setItinerary(data)")
    expect(scheduleTab).not.toContain("itineraryAPI.create")
    expect(editor).toContain("itineraryAPI.updateSchedule(itinerary._id, buildScheduleUpdatePayload(draft))")
    expect(editor).toContain('itineraryRequestErrorMessage(error, "Could not save the schedule.")')
    expect(editor).toContain("onClick={onCancel}")
    expect(editor).not.toContain("itineraryAPI.create")
  })
})
