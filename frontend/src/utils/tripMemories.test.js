import { describe, expect, it } from "vitest"
import { applyVisitStatus, countVisitedPlaces, groupMemoriesByDay, groupMemoriesByPlace, isAllowedMemoryFile, memoryCardSource, memoryViewSource, uploadCounts, uploadStatusLabel } from "./tripMemories"
import { normalizeMemories, storyFromItinerary, storyMemoryForDay } from "./travelStory"

describe("trip memory files", () => {
  it("accepts jpeg png and webp under 8 MB and rejects other files", () => {
    expect(isAllowedMemoryFile({ type: "image/jpeg", size: 1024 })).toBe(true)
    expect(isAllowedMemoryFile({ type: "image/png", size: 1024 })).toBe(true)
    expect(isAllowedMemoryFile({ type: "image/webp", size: 1024 })).toBe(true)
    expect(isAllowedMemoryFile({ type: "image/heic", size: 1024 })).toBe(false)
    expect(isAllowedMemoryFile({ type: "image/jpeg", size: 9 * 1024 * 1024 })).toBe(false)
  })

  it("counts uploaded, failed, and remaining photos independently", () => {
    expect(
      uploadCounts([
        { status: "done" },
        { status: "done" },
        { status: "done" },
        { status: "failed" },
        { status: "queued" },
        { status: "uploading" },
      ]),
    ).toEqual({ uploaded: 3, failed: 1, remaining: 2, total: 6 })
  })

  it("names each upload stage without treating a queued photo as finished", () => {
    expect(uploadStatusLabel({ status: "queued" })).toBe("Queued")
    expect(uploadStatusLabel({ status: "uploading", progress: 82 })).toBe("Uploading 82%")
    expect(uploadStatusLabel({ status: "processing" })).toBe("Processing")
    expect(uploadCounts([{ status: "ready" }, { status: "processing" }, { status: "failed" }, { status: "queued" }])).toMatchObject({
      uploaded: 2,
      failed: 1,
      remaining: 1,
    })
  })

  it("keeps a processing photo off the original file", () => {
    expect(memoryCardSource({ processing: true, imageUrl: "https://cdn.example/original.jpg" }).kind).toBe("processing")
    expect(memoryCardSource({ processing: true, thumbnailUrl: "https://cdn.example/thumb.jpg" }).url).toBe("https://cdn.example/thumb.jpg")
    expect(memoryCardSource({ processing: false, imageUrl: "https://cdn.example/original.jpg" }).url).toBe("https://cdn.example/original.jpg")
  })

  it("opens the stored original and uses the thumbnail only for gallery tiles", () => {
    const memory = {
      imageUrl: "https://cdn.example/original.jpg",
      thumbnailUrl: "https://cdn.example/thumb.jpg",
    }
    expect(memoryCardSource(memory).url).toBe("https://cdn.example/thumb.jpg")
    expect(memoryViewSource(memory).url).toBe("https://cdn.example/original.jpg")
    expect(memoryViewSource({ thumbnailUrl: "https://cdn.example/thumb.jpg" }).url).toBe("https://cdn.example/thumb.jpg")
    expect(memoryViewSource({ processing: true, imageUrl: "https://cdn.example/original.jpg" }).url).toBe("https://cdn.example/original.jpg")
  })

  it("groups photos by the day they were attached to", () => {
    const days = [
      { _id: "day-1", dayNumber: 1, dayLabel: "Arrival" },
      { _id: "day-2", dayNumber: 2, dayLabel: "Sagrada Família" },
    ]
    const groups = groupMemoriesByDay(
      [
        { id: "a", dayId: "day-2" },
        { id: "b", dayId: null },
        { id: "c", dayId: "day-1" },
      ],
      days,
    )
    expect(groups.map((group) => group.dayNumber)).toEqual([1, 2, null])
    expect(groups[1].label).toBe("Sagrada Família")
    expect(groups[2].items.map((item) => item.id)).toEqual(["b"])
  })
})

describe("homepage memory story", () => {
  it("uses a real caption and place and ignores a memory without a photo", () => {
    const story = storyFromItinerary(
      {
        _id: "trip-1",
        ownerId: "user-1",
        title: "Barcelona week",
        destination: "Barcelona, Spain",
        days: [{ dayNumber: 2, dayLabel: "Sagrada Família", activities: [{ name: "Sagrada Família" }], hotel: { name: "" } }],
      },
      "user-1",
      [
        { id: "mem-1", thumbnailUrl: "https://cdn.example/thumb.jpg", imageUrl: "https://cdn.example/full.jpg", caption: "Finally saw it in person.", placeName: "Sagrada Família", dayNumber: 2 },
        { id: "mem-2", caption: "No photo" },
        { id: "mem-3", processing: true, imageUrl: "https://cdn.example/original.jpg", caption: "Still processing" },
      ],
    )
    expect(story.memories).toHaveLength(2)
    expect(storyMemoryForDay(story, 2).caption).toBe("Finally saw it in person.")
    expect(storyMemoryForDay(story, 2).place).toBe("Sagrada Família")
    expect(storyMemoryForDay(story, 2).url).toBe("https://cdn.example/full.jpg")
    expect(storyMemoryForDay(story, 2).thumbUrl).toBe("https://cdn.example/thumb.jpg")
    expect(story.memories.find((memory) => memory.id === "mem-3").url).toBe("https://cdn.example/original.jpg")
    expect(storyMemoryForDay(story, 1)).toBeNull()
    expect(normalizeMemories([{ id: "x" }])).toEqual([])
  })
})

describe("visited places and memory grouping", () => {
  const itinerary = {
    days: [
      {
        _id: "day-1",
        dayNumber: 1,
        activities: [
          { _id: "place-1", name: "Dal Lake", visitStatus: "visited" },
          { _id: "place-2", name: "Garden", visitStatus: "planned" },
          { _id: "place-3", name: "Closed museum", skipped: true, visitStatus: "visited" },
        ],
      },
    ],
  }

  it("counts only confirmed visits and ignores a photo-only place", () => {
    expect(countVisitedPlaces(itinerary)).toEqual({ visited: 1, planned: 2 })
    const next = applyVisitStatus(itinerary, "place-2", "visited")
    expect(next.days[0].activities[1].visitStatus).toBe("visited")
    expect(itinerary.days[0].activities[1].visitStatus).toBe("planned")
    expect(applyVisitStatus(next, "place-2", "planned").days[0].activities[1].visitedAt).toBeNull()
  })

  it("groups photos under the assigned place and leaves the rest unassigned", () => {
    const grouped = groupMemoriesByPlace(
      [
        { id: "a", activityId: "place-1" },
        { id: "b", activityId: "place-1" },
        { id: "c" },
      ],
      itinerary.days[0].activities,
    )
    expect(grouped.places).toHaveLength(1)
    expect(grouped.places[0].name).toBe("Dal Lake")
    expect(grouped.places[0].visitStatus).toBe("visited")
    expect(grouped.places[0].items.map((item) => item.id)).toEqual(["a", "b"])
    expect(grouped.unassigned.map((item) => item.id)).toEqual(["c"])
  })
})
