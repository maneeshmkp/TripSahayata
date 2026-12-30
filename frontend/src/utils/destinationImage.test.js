import { describe, expect, it } from "vitest"
import {
  DESTINATION_IMAGE_FALLBACK,
  displayImageSrc,
  imageLoadSettled,
  nextImageAfterError,
  resolveDisplayCoverUrl,
  shouldReplaceSlowImage,
} from "./destinationImage.js"
import { buildClientPlaceImages } from "./placeImages.js"

const UNRELATED = "https://images.example/unrelated.jpg"

describe("destination image selection", () => {
  it("does not show an unrelated photo for an Odisha Temple itinerary", () => {
    const trip = {
      destination: "Odisha Temple",
      title: "Odisha Temple",
      tags: ["spiritual"],
      coverImage: {
        url: UNRELATED,
        alt: "Indian temple pilgrimage",
        query: "Odisha Temple India temple landmark",
        source: "curated",
      },
    }
    expect(resolveDisplayCoverUrl(trip)).toBeNull()
    expect(displayImageSrc(trip)).toBe("/fallbacks/temple.svg")
  })

  it("uses a neutral fallback for a newly created arbitrary destination", () => {
    const previous = {
      destination: "Agra",
      title: "Taj visit",
      coverImage: { url: "https://images.example/agra.jpg", alt: "Taj Mahal, Agra, India", associated: true },
    }
    const created = {
      destination: "Quokka Harbor",
      title: "Quokka Harbor research visit",
      coverImage: {
        url: previous.coverImage.url,
        alt: previous.coverImage.alt,
        source: "curated",
      },
      imageUrl: previous.coverImage.url,
    }
    expect(displayImageSrc(created)).toBe(DESTINATION_IMAGE_FALLBACK)
    expect(displayImageSrc(created)).not.toBe(displayImageSrc(previous))
  })

  it("shows a photo only after it is marked as this destination", () => {
    const trip = {
      destination: "Quokka Harbor",
      title: "Quokka Harbor",
      coverImage: {
        url: "https://images.example/quokka-harbor.jpg",
        alt: "Boardwalk at Quokka Harbor",
        associated: true,
      },
    }
    expect(resolveDisplayCoverUrl(trip)).toBe("https://images.example/quokka-harbor.jpg")
  })

  it("uses a city illustration for Barcelona and Tokyo when no photo is verified", () => {
    expect(displayImageSrc({ destination: "Barcelona, Spain", title: "Barcelona, Spain" })).toBe("/fallbacks/city.svg")
    expect(displayImageSrc({ destination: "Tokyo, Japan", title: "Tokyo, Japan" })).toBe("/fallbacks/city.svg")
    expect(displayImageSrc({ destination: "Prayagraj, Uttar Pradesh, India", title: "Sangam Prayagraj" })).toBe(
      "/fallbacks/temple.svg",
    )
  })

  it("does not show a Santorini-style photo for Phuket", () => {
    const santorini = "https://images.unsplash.com/photo-1613395877344-13d4a8e0d49e?w=1200"
    const trip = {
      destination: "Phuket, Thailand",
      title: "Phuket",
      tags: ["beach"],
      coverImage: { url: santorini, alt: "Phuket coastline, Thailand", associated: true, source: "curated" },
    }
    expect(resolveDisplayCoverUrl(trip)).toBeNull()
    expect(displayImageSrc(trip)).toBe("/fallbacks/beach.svg")
    expect(buildClientPlaceImages(trip, 1)).toEqual([])
  })

  it("keeps an uploaded cover after the destination changes", () => {
    const trip = {
      destination: "Quokka Harbor",
      title: "Quokka Harbor",
      coverImage: { url: "https://cdn.example/mine.jpg", alt: "my frame", source: "upload" },
    }
    expect(resolveDisplayCoverUrl(trip)).toBe("https://cdn.example/mine.jpg")
  })

  it("keeps a traveler-selected photo", () => {
    const trip = {
      destination: "Odisha Temple",
      title: "Odisha Temple",
      coverImage: { url: "https://cdn.example/mine.jpg", alt: "snapshot", source: "user" },
    }
    expect(resolveDisplayCoverUrl(trip)).toBe("https://cdn.example/mine.jpg")
  })
})

describe("destination image loading", () => {
  const remote = "https://images.example/quokka-harbor.jpg"
  const themed = "/fallbacks/temple.svg"

  it("treats a completed image as loaded", () => {
    expect(imageLoadSettled(true, 900)).toBe(true)
    expect(imageLoadSettled(true, 0)).toBe(false)
    expect(imageLoadSettled(false, 900)).toBe(false)
  })

  it("replaces a failed remote image once, then stops at the neutral fallback", () => {
    expect(nextImageAfterError(remote, { remoteUrl: remote, themedFallback: themed })).toBe(themed)
    expect(nextImageAfterError(themed, { remoteUrl: remote, themedFallback: themed })).toBe(DESTINATION_IMAGE_FALLBACK)
    expect(nextImageAfterError(DESTINATION_IMAGE_FALLBACK, { remoteUrl: remote, themedFallback: themed })).toBe(
      DESTINATION_IMAGE_FALLBACK,
    )
  })

  it("does not abandon an image that is loaded or still outside the viewport", () => {
    expect(shouldReplaceSlowImage({ loaded: false, visible: false, elapsedMs: 20000 })).toBe(false)
    expect(shouldReplaceSlowImage({ loaded: true, visible: true, elapsedMs: 20000 })).toBe(false)
    expect(shouldReplaceSlowImage({ loaded: false, visible: true, elapsedMs: 11999 })).toBe(false)
    expect(shouldReplaceSlowImage({ loaded: false, visible: true, elapsedMs: 12000 })).toBe(true)
  })
})
