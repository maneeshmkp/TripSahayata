import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { VERIFIED_UNSPLASH } from "../config/tripImageFallbacks.js"
import { associatedDestinationCover, coverForDisplay } from "../services/destinationImageTrust.js"
import { resolvePlaceImage } from "../services/placeImageService.js"

describe("associatedDestinationCover", () => {
  it("keeps a curated image mapped to that destination", () => {
    const cover = associatedDestinationCover("Agra", {
      url: VERIFIED_UNSPLASH.tajMahal,
      alt: "Travel destination",
    })
    assert.equal(cover.associated, true)
    assert.match(cover.alt, /Agra|Taj/i)
  })

  it("rejects a shared temple photo labeled as Odisha Temple", () => {
    const cover = associatedDestinationCover("Odisha Temple", {
      url: VERIFIED_UNSPLASH.hinduTemple,
      alt: "Indian temple pilgrimage",
      query: "Odisha Temple India temple landmark",
      source: "curated",
    })
    assert.match(cover.url, /Konark_Sun_Temple/)
    assert.doesNotMatch(cover.url, /1558618666/)
    assert.match(cover.alt, /Konark|Odisha/)
  })

  it("rejects a generic travel photo even when the search query names the place", () => {
    const cover = associatedDestinationCover("Barcelona", {
      url: VERIFIED_UNSPLASH.travel,
      alt: "A compass and a notebook",
      query: "Barcelona Spain travel",
      source: "unsplash",
    })
    assert.equal(cover, null)
  })

  it("accepts a photo whose own description names the destination", () => {
    const cover = associatedDestinationCover("Barcelona", {
      url: "https://images.unsplash.com/photo-example-barcelona",
      alt: "Sagrada Familia in Barcelona",
    })
    assert.equal(cover.associated, true)
    assert.match(cover.alt, /Barcelona/)
  })

  it("returns null when the place has no associated image", () => {
    assert.equal(associatedDestinationCover("Barcelona", null), null)
  })

  it("does not match a destination on a generic direction word in the caption", () => {
    const cover = associatedDestinationCover("West Bangal", {
      url: "https://images.unsplash.com/photo-example-darjeeling",
      alt: "Darjeeling tea hills, West Bengal, India",
    })
    assert.equal(cover, null)
  })

  it("does not give Prayagraj the Agra image just because the names overlap", () => {
    const cover = associatedDestinationCover(
      {
        destination: "Prayagraj, Uttar Pradesh, India",
        title: "Spiritual and Cultural Immersion in Sangam Prayagraj",
        highlights: ["Confluence of three sacred rivers (Triveni Sangam)"],
        tags: ["cultural", "spiritual"],
      },
      {
        url: VERIFIED_UNSPLASH.tajMahalDoorway,
        alt: "Taj Mahal, Agra, India",
        source: "curated",
        query: "Taj Mahal Agra India",
      },
    )
    assert.match(cover.url, /Prayagraj_Sangam/)
    assert.match(cover.alt, /Prayagraj|Sangam/)
    assert.doesNotMatch(cover.url, /1548013146|1564507592333/)
  })

  it("keeps a traveler-selected photo for a destination that has no curated image", () => {
    const cover = coverForDisplay("Odisha Temple", {
      url: "https://cdn.example/traveler.jpg",
      alt: "snapshot from the road",
      source: "user",
    })
    assert.equal(cover.url, "https://cdn.example/traveler.jpg")
    assert.equal(cover.associated, true)
  })

  it("does not show an unrelated photo on an Odisha Temple itinerary", () => {
    const cover = coverForDisplay("Odisha Temple", {
      url: VERIFIED_UNSPLASH.hinduTemple,
      alt: "Indian temple pilgrimage",
      query: "Odisha Temple India temple landmark",
      source: "curated",
    })
    assert.match(cover.url, /Konark_Sun_Temple/)
    assert.doesNotMatch(cover.url, /1558618666/)
  })

  it("does not reuse a previous itinerary image for a new arbitrary destination", () => {
    const previous = coverForDisplay("Agra", {
      url: VERIFIED_UNSPLASH.tajMahal,
      alt: "Taj Mahal, Agra, India",
    })
    const created = coverForDisplay("Quokka Harbor", {
      url: previous.url,
      alt: previous.alt,
      source: "curated",
    })
    assert.equal(created, null)
  })

  it("accepts a new destination only when the photo description names that place", () => {
    const cover = coverForDisplay("Quokka Harbor", {
      url: "https://images.example/quokka-harbor.jpg",
      alt: "Boardwalk at Quokka Harbor",
      source: "unsplash",
    })
    assert.equal(cover.associated, true)
    assert.equal(cover.url, "https://images.example/quokka-harbor.jpg")
  })

  it("does not show a Santorini-style photo on a Phuket card", () => {
    const santorini = `https://images.unsplash.com/${"photo-1613395877344-13d4a8e0d49e"}?w=1200`
    const stored = coverForDisplay("Phuket, Thailand", {
      url: santorini,
      alt: "Phuket coastline, Thailand",
      source: "curated",
    })
    const curated = coverForDisplay("Phuket, Thailand", null)
    assert.notEqual(stored?.url, santorini)
    assert.doesNotMatch(String(stored?.url), /1613395877344/)
    assert.match(curated.alt, /Phuket/)
    assert.match(curated.url, /1582719508461/)
    const activity = resolvePlaceImage(
      { name: "Sunset cruise", location: "Patong Beach, Phuket", category: "relaxation" },
      { destination: "Phuket, Thailand", tags: ["beach"] },
    )
    assert.match(activity.url, /1582719508461/)
  })

  it("uses the trip title when the saved destination is only the region", () => {
    const cover = coverForDisplay(
      { destination: "West Bengal", title: "Darjeeling", tags: ["adventure"] },
      null,
    )
    assert.match(cover.alt, /Darjeeling/)
  })

  it("shows the Corbett mapping for a Jim Corbett itinerary", () => {
    const cover = coverForDisplay(
      {
        destination: "Jim Corbett National Park, Uttarakhand, India",
        title: "Jim Corbett Wildlife and Wellness Escape",
        tags: ["adventure"],
      },
      null,
    )
    assert.match(cover.alt, /Corbett/)
  })

  it("keeps curated photographs only for the places those mappings name", () => {
    assert.match(coverForDisplay("Ujjain", null).url, /Ujjain/i)
    assert.match(coverForDisplay("Agra", null).alt, /Agra|Taj/i)
    assert.match(coverForDisplay("Goa", null).alt, /Goa/i)
    assert.match(coverForDisplay("Darjeeling", null).alt, /Darjeeling/i)
    assert.match(coverForDisplay("Odisha Temple", null).url, /Konark_Sun_Temple/)
    assert.match(
      coverForDisplay(
        { destination: "Odisha Temple", title: "Odisha Temple Cultural Escape" },
        null,
      ).alt,
      /Konark|Odisha/,
    )
    assert.match(coverForDisplay("Prayagraj, Uttar Pradesh, India", null).url, /Prayagraj_Sangam/)
    assert.equal(coverForDisplay("Kerala", null), null)
  })

  it("uses the same cover for list, detail, and create responses", () => {
    const stored = {
      url: VERIFIED_UNSPLASH.tajMahal,
      alt: "Taj Mahal, Agra, India",
      source: "curated",
    }
    const list = coverForDisplay("Agra", stored)
    const detail = coverForDisplay("Agra", stored)
    const created = coverForDisplay("Agra", stored)
    assert.equal(list.url, detail.url)
    assert.equal(detail.url, created.url)
    const odisha = coverForDisplay("Odisha Temple", stored)
    assert.match(odisha.url, /Konark_Sun_Temple/)
    assert.notEqual(odisha.url, stored.url)
  })

  it("drops a stale cover when the destination changes", () => {
    const previous = coverForDisplay("Agra", null)
    const moved = coverForDisplay("Quokka Harbor", {
      url: previous.url,
      alt: previous.alt,
      source: "curated",
    })
    assert.equal(moved, null)
    const selected = coverForDisplay("Quokka Harbor", {
      url: previous.url,
      alt: "Traveler photo",
      source: "upload",
    })
    assert.equal(selected.url, previous.url)
  })
})