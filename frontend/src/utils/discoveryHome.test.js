import { describe, expect, it } from "vitest"
import {
  availableSorts,
  destinationsForStyle,
  discoveryErrorMessage,
  sortDiscoveryItems,
  stylesFromDestinations,
} from "./discoveryHome"

const catalog = [
  { destination: "Goa", tags: ["beach", "food"] },
  { destination: "Agra", tags: ["cultural", "history"] },
  { destination: "Manali", tags: ["mountain", "adventure"] },
]

describe("discovery home", () => {
  it("lists travel styles that exist on the catalog", () => {
    const styles = stylesFromDestinations(catalog)
    expect(styles.map((style) => style.id)).toEqual(["adventure", "beach", "cultural", "food", "history", "mountain"])
    expect(stylesFromDestinations([{ tags: ["not-a-style"] }])).toEqual([])
  })

  it("filters destinations by a real tag and caps the grid", () => {
    expect(destinationsForStyle(catalog, "beach").map((row) => row.destination)).toEqual(["Goa"])
    expect(destinationsForStyle(catalog, "", 2)).toHaveLength(2)
  })

  it("offers rating and price sorts only when a result includes them", () => {
    expect(availableSorts([{ name: "A" }])).toEqual(["default"])
    expect(availableSorts([{ rating: 4 }, { price: 20 }])).toEqual(["default", "rating", "price"])
  })

  it("does not treat a missing price as zero", () => {
    const sorted = sortDiscoveryItems(
      [
        { name: "Unknown" },
        { name: "Low", price: 10 },
      ],
      "price",
    )
    expect(sorted.map((row) => row.name)).toEqual(["Low", "Unknown"])
  })

  it("hides provider and transport errors from the page", () => {
    expect(discoveryErrorMessage({ response: { data: { message: "https://api.example.com" } } })).toBe(
      "Discovery is temporarily unavailable.",
    )
    expect(discoveryErrorMessage({ message: "Network Error" })).toBe("Discovery is temporarily unavailable.")
    expect(discoveryErrorMessage({ response: { data: { message: "Try a city name." } } })).toBe("Try a city name.")
  })
})
