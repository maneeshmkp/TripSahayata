import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { buildItineraryCreatePayload } from "./createItinerarySubmit"
import { itineraryRequestErrorMessage } from "./itineraryRequestError"
import { addItineraryDay, applyItineraryLengthChange, blankItineraryDays, removeItineraryDay } from "./itineraryDuration"

const here = dirname(fileURLToPath(import.meta.url))
const createPage = readFileSync(join(here, "../pages/CreateItinerary.jsx"), "utf8")
const quickEdit = readFileSync(join(here, "../components/ItineraryQuickEdit.jsx"), "utf8")
const detailPage = readFileSync(join(here, "../pages/ItineraryDetail.jsx"), "utf8")
const scheduleTab = readFileSync(join(here, "../components/workspace/tabs/ScheduleTab.jsx"), "utf8")
const controller = readFileSync(join(here, "../../../backend/controllers/itineraryController.js"), "utf8")
const itineraryModel = readFileSync(join(here, "../../../backend/models/Itinerary.js"), "utf8")

const jaipurDescription = "Template outline for 3-day Jaipur getaway. Not an AI-generated itinerary. 3 days (2 nights)."

function templateForm() {
  return {
    title: "3-day Jaipur getaway template",
    destination: "Jaipur",
    numberOfNights: 2,
    description: jaipurDescription,
    budget: { min: "", max: "", currency: "INR" },
    bestTimeToVisit: "",
    highlights: ["Old city", "Amber Fort area", "Departure day"],
    tags: [],
    days: blankItineraryDays(3),
  }
}

/** Same field writes as CreateItinerary.handleDayChange, without mutating the previous day. */
function editDayField(form, dayIndex, field, value) {
  const days = form.days.map((day, index) => {
    if (index !== dayIndex) return day
    if (field.includes(".")) {
      const [parent, child] = field.split(".")
      return { ...day, [parent]: { ...day[parent], [child]: value } }
    }
    return { ...day, [field]: value }
  })
  return { ...form, days }
}

/** Same field writes as CreateItinerary.handleActivityChange. */
function editActivityField(form, dayIndex, activityIndex, field, value) {
  const days = form.days.map((day, index) => {
    if (index !== dayIndex) return day
    const activities = day.activities.map((activity, activityAt) => {
      if (activityAt !== activityIndex) return activity
      const nextValue = field === "cost" || field === "latitude" || field === "longitude" ? (value === "" ? "" : value) : value
      return { ...activity, [field]: nextValue }
    })
    return { ...day, activities }
  })
  return { ...form, days }
}

function changeLength(form, change) {
  return applyItineraryLengthChange(form, change(form))
}

function clientCreateBlock(form) {
  if (!String(form.title || "").trim()) return "Please enter a title for your itinerary"
  if (!String(form.destination || "").trim()) return "Please enter a destination"
  for (const day of form.days) {
    if (!String(day.hotel?.name || "").trim() || !String(day.hotel?.location || "").trim()) {
      return `Please complete hotel information for Day ${day.dayNumber}`
    }
    if (!day.activities?.length || !String(day.activities[0].name || "").trim()) {
      return `Please add at least one activity for Day ${day.dayNumber}`
    }
  }
  return ""
}

function createFailureMessage(error) {
  return itineraryRequestErrorMessage(error, "Failed to create itinerary. Please try again.")
}

function quickEditFailureMessage(error) {
  return itineraryRequestErrorMessage(error, "Could not save changes")
}

function updateAllowlist(body) {
  const match = controller.match(/const allowed = \[([\s\S]*?)\]/)
  const keys = [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1])
  const payload = {}
  for (const key of keys) {
    if (body[key] !== undefined) payload[key] = body[key]
  }
  if (payload.numberOfNights != null) payload.totalDays = Number(payload.numberOfNights) + 1
  return payload
}

function quickEditSeed(itinerary) {
  return {
    title: itinerary?.title || "",
    description: itinerary?.description || "",
    bestTimeToVisit: itinerary?.bestTimeToVisit || "",
  }
}

describe("manual itinerary edits", () => {
  it("keeps a typed lodging line and stop on the day that was edited", () => {
    const edited = editActivityField(
      editDayField(editDayField(templateForm(), 0, "hotel.name", "typed lodging"), 0, "hotel.location", "typed area"),
      0,
      0,
      "name",
      "typed stop",
    )
    expect(edited.days[0].hotel).toMatchObject({ name: "typed lodging", location: "typed area" })
    expect(edited.days[0].activities[0].name).toBe("typed stop")
    expect(edited.days[1].hotel.name).toBe("")
    expect(edited.days[1].activities[0].name).toBe("")
    expect(edited.numberOfNights).toBe(2)
    expect(edited.days.at(-1).dayLabel).toBe("Departure")
  })

  it("keeps those edits, the departure day, and the template description through Add Day and Remove Day", () => {
    const edited = editActivityField(
      editDayField(editDayField(templateForm(), 0, "hotel.name", "typed lodging"), 0, "hotel.location", "typed area"),
      0,
      0,
      "name",
      "typed stop",
    )
    const longer = changeLength(edited, addItineraryDay)
    expect(longer.numberOfNights).toBe(3)
    expect(longer.days).toHaveLength(4)
    expect(longer.days.at(-1).dayLabel).toBe("Departure")
    expect(longer.days[0].hotel.name).toBe("typed lodging")
    expect(longer.days[0].activities[0].name).toBe("typed stop")
    expect(longer.days[2].hotel.name).toBe("")
    expect(longer.description).toBe(
      "Template outline for 3-day Jaipur getaway. Not an AI-generated itinerary. 4 days (3 nights).",
    )

    const restored = changeLength(longer, (form) => removeItineraryDay(form, 2))
    expect(restored.numberOfNights).toBe(2)
    expect(restored.days.map((day) => day.dayLabel)).toEqual(["", "", "Departure"])
    expect(restored.days[0].hotel).toMatchObject({ name: "typed lodging", location: "typed area" })
    expect(restored.days[0].activities[0].name).toBe("typed stop")
    expect(restored.description).toBe(jaipurDescription)

    const payload = buildItineraryCreatePayload(restored, restored.highlights)
    expect(payload.days[0].hotel.name).toBe("typed lodging")
    expect(payload.days[0].activities[0].name).toBe("typed stop")
    expect(payload.days[0].activities[0].cost).toBe(0)
    expect(payload.totalDays).toBe(3)
    expect(payload.numberOfNights).toBe(2)
    expect(payload.description).toBe(jaipurDescription)
    expect(payload.days).toHaveLength(restored.days.length)
  })

  it("leaves a user-written description in place when a day field changes", () => {
    const notes = "My notes for Jaipur. Still says 3 days (2 nights)."
    const edited = editDayField({ ...templateForm(), description: notes }, 0, "hotel.name", "typed lodging")
    const longer = changeLength(edited, addItineraryDay)
    expect(longer.description).toBe(notes)
    expect(buildItineraryCreatePayload(longer, longer.highlights).description).toBe(notes)
  })

  it("blocks create until lodging and a stop are filled, and a failed request leaves the form as it was", () => {
    const blank = templateForm()
    expect(clientCreateBlock(blank)).toBe("Please complete hotel information for Day 1")
    const withLodging = editDayField(editDayField(blank, 0, "hotel.name", "typed lodging"), 0, "hotel.location", "typed area")
    expect(clientCreateBlock(withLodging)).toBe("Please add at least one activity for Day 1")

    const ready = editActivityField(withLodging, 0, 0, "name", "typed stop")
    const blockedDays = ready.days.map((day, index) =>
      index === 0 ? day : { ...day, hotel: { ...day.hotel, name: "typed lodging", location: "typed area" }, activities: [{ ...day.activities[0], name: "typed stop" }] },
    )
    const complete = { ...ready, days: blockedDays }
    expect(clientCreateBlock(complete)).toBe("")

    const failure = {
      message: "Request failed with status code 400",
      response: { status: 400, data: { error: "Validation failed", details: [{ msg: "Hotel name is required", path: "days[0].hotel.name" }] } },
    }
    expect(createFailureMessage(failure)).toBe("Day 1: Hotel name is required")
    expect(createFailureMessage({ response: { status: 400, data: {} } })).toBe("Failed to create itinerary. Please try again.")
    expect(complete.days[0].hotel.name).toBe("typed lodging")
    expect(complete.days[0].activities[0].name).toBe("typed stop")

    expect(createPage).toContain('showError(`Please complete hotel information for Day ${day.dayNumber}`)')
    expect(createPage).toContain('showError(`Please add at least one activity for Day ${day.dayNumber}`)')
    expect(createPage).toContain('itineraryRequestErrorMessage(error, "Failed to create itinerary. Please try again.")')
    const createCatch = createPage.slice(createPage.indexOf("} catch (error) {"), createPage.indexOf("const handleAiEnrichDescriptions"))
    expect(createCatch).toContain("showError(itineraryRequestErrorMessage(")
    expect(createCatch).not.toContain("setFormData")
    expect(createPage).not.toContain("itineraryAPI.update")
  })

  it("limits a saved-trip quick edit to title, description, and best time", () => {
    const body = {
      title: "typed title",
      description: "typed description",
      bestTimeToVisit: "typed season",
      days: [{ dayLabel: "Departure" }],
      numberOfNights: 9,
    }
    const saved = updateAllowlist(body)
    expect(saved).toEqual({
      title: "typed title",
      description: "typed description",
      bestTimeToVisit: "typed season",
      numberOfNights: 9,
      totalDays: 10,
    })
    expect(saved.days).toBeUndefined()
    expect(quickEdit).toContain("title: title.trim()")
    expect(quickEdit).toContain("description: description.trim()")
    expect(quickEdit).toContain("bestTimeToVisit: bestTimeToVisit.trim()")
    expect(quickEdit).not.toContain("days:")
    const quickCatch = quickEdit.slice(quickEdit.indexOf("} catch (err) {"), quickEdit.indexOf("} finally {"))
    expect(quickCatch).toContain('showError?.(itineraryRequestErrorMessage(err, "Could not save changes"))')
    expect(quickCatch).not.toContain("setTitle")
    expect(quickCatch).not.toContain("setDescription")
    expect(
      quickEditFailureMessage({
        message: "Request failed with status code 400",
        response: { status: 400, data: { error: "Itinerary not found" } },
      }),
    ).toBe("Itinerary not found")
    expect(quickEditFailureMessage({})).toBe("Network error. Please check your connection.")
  })

  it("reopens a fetched itinerary into the quick-edit fields and the saved day list", () => {
    const fetched = {
      _id: "mock-itinerary",
      title: "3-day Jaipur getaway template",
      destination: "Jaipur",
      numberOfNights: 2,
      totalDays: 3,
      description: jaipurDescription,
      bestTimeToVisit: "",
      days: [
        {
          dayNumber: 1,
          dayLabel: "",
          hotel: { name: "typed lodging", location: "typed area" },
          activities: [{ name: "typed stop", description: "", location: "", category: "sightseeing", cost: 0 }],
        },
        {
          dayNumber: 2,
          dayLabel: "",
          hotel: { name: "", location: "" },
          activities: [{ name: "", description: "", location: "", category: "sightseeing", cost: 0 }],
        },
        {
          dayNumber: 3,
          dayLabel: "Departure",
          hotel: { name: "typed lodging", location: "typed area" },
          activities: [{ name: "typed stop", description: "", location: "", category: "sightseeing", cost: 0 }],
        },
      ],
    }
    expect(quickEditSeed(fetched)).toEqual({
      title: fetched.title,
      description: fetched.description,
      bestTimeToVisit: "",
    })
    expect(fetched.days.map((day) => day.dayLabel)).toEqual(["", "", "Departure"])
    expect(fetched.days[0].hotel.name).toBe("typed lodging")
    expect(fetched.days[0].activities[0].name).toBe("typed stop")
    expect(fetched.totalDays).toBe(fetched.days.length)
    expect(detailPage).toContain("setItinerary(response.data.data)")
    expect(quickEdit).toContain('setTitle(itinerary.title || "")')
    expect(quickEdit).toContain('setDescription(itinerary.description || "")')
    expect(scheduleTab).toContain("{day.hotel?.name}")
    expect(scheduleTab).toContain("{activity.name}")
    expect(scheduleTab).not.toContain("hotel.name")
    expect(itineraryModel).toContain("this.totalDays = this.numberOfNights + 1")
    expect(controller).toContain("const activity = await Activity.create")
    expect(controller).toContain("const day = await Day.create")
    expect(controller).toContain("const itinerary = await Itinerary.create")
  })
})
