import { describe, expect, it } from "vitest"
import { photoLayout, storyMemoriesFlat, travelerPhotoAlt } from "./tripStory"

describe("trip story presentation", () => {
  it("describes a photo from the day and place", () => {
    expect(travelerPhotoAlt({ dayNumber: 2, placeName: "Gothic Quarter" }, "Barcelona")).toBe(
      "Traveler photo from Day 2 in Gothic Quarter",
    )
    expect(travelerPhotoAlt({}, "")).toBe("Traveler photo")
  })

  it("keeps photo layouts simple", () => {
    expect(photoLayout(1)).toBe("single")
    expect(photoLayout(2)).toBe("pair")
    expect(photoLayout(4)).toBe("strip")
  })

  it("collects only the memories the story still shows", () => {
    const story = {
      days: [{ memories: [{ id: "a" }] }],
      loose: [{ id: "b" }],
    }
    expect(storyMemoriesFlat(story).map((memory) => memory.id)).toEqual(["a", "b"])
    expect(storyMemoriesFlat(null)).toEqual([])
  })
})
