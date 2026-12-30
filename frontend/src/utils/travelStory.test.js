import { describe, expect, it } from "vitest"
import { editorialStops, journeyCardsForGrid, memoriesForDay, ownedTrips, photographedJourneys, photosForStoryDay, plannedJourneys, storyFromItinerary, storyFromJourney, storyLeadMemory, storyPreviewMode, verifiedStoryImage } from "./travelStory"

const userId = "user-1"

function trip(overrides = {}) {
  return {
    _id: "trip-1",
    ownerId: userId,
    title: "Barcelona week",
    destination: "Barcelona, Spain",
    startDate: "2026-10-12T00:00:00.000Z",
    coverImage: {
      url: "https://images.example/barcelona.jpg",
      alt: "Sagrada Familia in Barcelona",
      associated: true,
    },
    days: [
      {
        dayNumber: 1,
        dayLabel: "Arrival",
        hotel: { name: "Hotel Neri" },
        activities: [
          { name: "Gothic Quarter", skipped: false },
          { name: "Skipped museum", skipped: true },
        ],
      },
      {
        dayNumber: 2,
        hotel: { name: "" },
        activities: [{ name: "Park Güell" }],
      },
      {
        dayNumber: 3,
        dayLabel: "Departure",
        hotel: { name: "Hotel Neri" },
        activities: [],
      },
    ],
    ...overrides,
  }
}

describe("verifiedStoryImage", () => {
  it("keeps a cover the source associates with the destination", () => {
    expect(verifiedStoryImage(trip().coverImage)).toMatchObject({
      url: "https://images.example/barcelona.jpg",
      alt: "Sagrada Familia in Barcelona",
      kind: "destination",
    })
  })

  it("drops a missing image", () => {
    expect(verifiedStoryImage(null)).toBeNull()
    expect(verifiedStoryImage({ url: "", associated: true, alt: "Barcelona" })).toBeNull()
  })

  it("never keeps an unrelated or unlabeled image", () => {
    expect(
      verifiedStoryImage({
        url: "https://images.example/temple.jpg",
        alt: "Indian temple pilgrimage",
        associated: false,
        query: "Odisha Temple India temple landmark",
      }),
    ).toBeNull()
    expect(verifiedStoryImage({ url: "https://images.example/agra.jpg", alt: "Agra" })).toBeNull()
    expect(verifiedStoryImage({ url: "/fallbacks/temple.svg", alt: "Odisha Temple", associated: true })).toBeNull()
    expect(verifiedStoryImage({ url: "/default-travel.svg", alt: "Goa destination", associated: true })).toBeNull()
  })
})

describe("storyFromItinerary", () => {
  it("keeps only the owner's trip and factual day fields", () => {
    const story = storyFromItinerary(trip(), userId)
    expect(story.tripId).toBe("trip-1")
    expect(story.userPhotos).toEqual([])
    expect(story.image.kind).toBe("destination")
    expect(story.days).toHaveLength(3)
    expect(story.days[0]).toMatchObject({
      dayNumber: 1,
      label: "01",
      dayLabel: "Arrival",
      place: "Gothic Quarter",
      hotel: "Hotel Neri",
      activityCount: 1,
    })
    expect(story.days[0].date).toBeTruthy()
    expect(story.days[1].dayLabel).toBe("")
    expect(story.days[1].place).toBe("Park Güell")
    expect(story.days[2]).toMatchObject({ dayLabel: "Departure", activityCount: 0, hotel: "Hotel Neri" })
    expect(JSON.stringify(story)).not.toContain("caption")
  })

  it("refuses another person's trip", () => {
    expect(storyFromItinerary(trip({ ownerId: "someone-else" }), userId)).toBeNull()
  })

  it("omits the date when the trip has no start date", () => {
    const story = storyFromItinerary(trip({ startDate: null }), userId)
    expect(story.days[0].date).toBeNull()
    expect(story.days[2].date).toBeNull()
  })

  it("omits the hotel and the image when they are not verified", () => {
    const story = storyFromItinerary(
      trip({
        coverImage: { url: "https://images.example/generic.jpg", alt: "Travel destination", associated: false },
        days: [{ dayNumber: 1, hotel: { name: "" }, activities: [] }],
      }),
      userId,
    )
    expect(story.image).toBeNull()
    expect(story.days[0].hotel).toBe("")
    expect(story.days[0].activityCount).toBe(0)
    expect(story.days[0].dayLabel).toBe("")
  })
})

describe("ownedTrips and editorialStops", () => {
  it("filters the browse list to the signed-in owner", () => {
    const rows = [{ _id: "a", ownerId: userId }, { _id: "b", ownerId: { _id: "other" } }, { _id: "c" }]
    expect(ownedTrips(rows, userId).map((row) => row._id)).toEqual(["a"])
    expect(ownedTrips(rows, null)).toEqual([])
  })

  it("shows a public destination without borrowing an unrelated photo", () => {
    const stops = editorialStops([
      {
        destination: "Odisha Temple",
        coverImage: { url: "https://images.example/temple.jpg", alt: "Indian temple pilgrimage", associated: false },
        highlights: ["Konark", "Puri", "A very long highlight that should not be treated as a short place name because it is a paragraph"],
      },
      {
        destination: "Barcelona",
        title: "Explore Barcelona",
        coverImage: { url: "https://images.example/barcelona.jpg", alt: "Sagrada Familia in Barcelona", associated: true },
        highlights: ["Sagrada Família", "Gothic Quarter", "Local experiences", "Fourth"],
        nightRange: { min: 2, max: 4 },
      },
      { destination: "Agra", title: "Offline Sync Test", coverImage: { url: "https://images.example/agra.jpg", alt: "Taj Mahal, Agra, India", associated: true } },
      { destination: "Goa" },
    ])
    expect(stops[0].destination).toBe("Barcelona")
    expect(stops[0].title).toBe("Explore Barcelona")
    expect(stops[0].image.alt).toBe("Sagrada Familia in Barcelona")
    expect(stops[0].highlights).toEqual(["Sagrada Família", "Gothic Quarter", "Local experiences"])
    expect(stops.find((stop) => stop.destination === "Agra").title).toBe("Agra")
    expect(stops.find((stop) => stop.destination === "Odisha Temple").image).toBeNull()
    expect(stops.find((stop) => stop.destination === "Goa").image).toBeNull()
  })
})

describe("storyFromJourney", () => {
  it("keeps a photographed catalog trip ahead of a newer planned trip's day photos", () => {
    const story = storyFromJourney(
      {
        id: "kashmir",
        title: "Jammu Kashmir & Vaishno Devi Spiritual + Scenic Trip",
        destination: "Jammu, Katra, Srinagar, Kashmir, India",
        memoryCount: 5,
        days: [
          { dayNumber: 1, dayLabel: "Jammu Arrival → Katra", hotel: "Katra stay", activityCount: 2, memoryCount: 5 },
          { dayNumber: 2, dayLabel: "Vaishno Devi Darshan", hotel: "", activityCount: 1, memoryCount: 0 },
        ],
      },
      [
        { id: "d1", thumbnailUrl: "https://cdn.example/day1-thumb.jpg", imageUrl: "https://cdn.example/day1.jpg", caption: "Start the trip", placeName: "Katra", dayNumber: 1 },
        { id: "d2", thumbnailUrl: "https://cdn.example/day2.jpg", caption: "Darshan", placeName: "Vaishno Devi", dayNumber: 2 },
      ],
    )
    expect(story.tripId).toBe("kashmir")
    expect(memoriesForDay(story, 1).map((photo) => photo.id)).toEqual(["d1"])
    expect(memoriesForDay(story, 1)[0].url).toBe("https://cdn.example/day1.jpg")
    expect(memoriesForDay(story, 1)[0].thumbUrl).toBe("https://cdn.example/day1-thumb.jpg")
    expect(memoriesForDay(story, 2).map((photo) => photo.id)).toEqual(["d2"])
    expect(memoriesForDay(story, 3)).toEqual([])
  })

  it("gives every photographed trip its own story and keeps a new photo visible", () => {
    const cards = [
      { id: "kashmir", memoryCount: 12 },
      { id: "goa", memoryCount: 1 },
      { id: "odisha", memoryCount: 0 },
    ]
    expect(photographedJourneys(cards).map((card) => card.id)).toEqual(["kashmir", "goa"])
    expect(plannedJourneys(cards).map((card) => card.id)).toEqual(["odisha"])
    expect(journeyCardsForGrid(cards).map((card) => card.id)).toEqual(["kashmir", "goa", "odisha"])
    const covered = storyFromJourney(
      { id: "goa", destination: "Goa, India", title: "Goa Budget Escape", memoryCount: 1, coverImage: { url: "https://cdn.example/goa.jpg", alt: "Goa beach", associated: true } },
      [{ id: "photo", imageUrl: "https://cdn.example/memory.jpg", dayNumber: 1 }],
    )
    expect(covered.coverImage.url).toBe("https://cdn.example/goa.jpg")
    expect(covered.memoryCount).toBe(1)
    expect(covered.memories.map((memory) => memory.id)).toEqual(["photo"])
    const goa = storyFromJourney(
      { id: "goa", title: "Goa Budget Escape", destination: "Goa, India", days: [{ dayNumber: 1, dayLabel: "Arrival" }] },
      [{ id: "photo", imageUrl: "https://cdn.example/goa.jpg", caption: "Beach", dayNumber: null }],
    )
    expect(photosForStoryDay(goa, 1).map((photo) => photo.id)).toEqual(["photo"])
    const dated = storyFromJourney(
      { id: "kashmir", days: [{ dayNumber: 1 }, { dayNumber: 2 }] },
      [{ id: "d1", imageUrl: "https://cdn.example/day1.jpg", dayNumber: 1 }],
    )
    expect(photosForStoryDay(dated, 2)).toEqual([])
  })
})

describe("storyLeadMemory", () => {
  it("uses a day photo, otherwise a photo that is not assigned to another day", () => {
    const story = {
      memories: [
        { id: "loose", dayNumber: null },
        { id: "day2", dayNumber: 2 },
      ],
    }
    expect(storyLeadMemory(story, 1)?.id).toBe("loose")
    expect(storyLeadMemory(story, 2)?.id).toBe("day2")
  })
})

describe("storyPreviewMode", () => {
  it("separates a signed-out preview, an owned trip, and an empty account", () => {
    expect(storyPreviewMode({ isAuthenticated: false, story: null, stops: [{ id: "Barcelona" }] })).toBe("destinationPreview")
    expect(storyPreviewMode({ isAuthenticated: true, story: { tripId: "trip-1" }, stops: [] })).toBe("tripPreview")
    expect(storyPreviewMode({ isAuthenticated: true, story: null, stops: [] })).toBe("empty")
    expect(storyPreviewMode({ isAuthenticated: false, story: null, stops: [] })).toBe("empty")
  })
})
