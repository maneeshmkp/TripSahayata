import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const card = readFileSync(new URL("../components/ItineraryCard.jsx", import.meta.url), "utf8")
const css = readFileSync(new URL("../index.css", import.meta.url), "utf8")
const tailwind = readFileSync(new URL("../../tailwind.config.js", import.meta.url), "utf8")

function rootBlock(selector) {
  const start = css.indexOf(`${selector} {`)
  return css.slice(start, css.indexOf("}", start))
}

describe("itinerary View Details button", () => {
  it("keeps the itinerary link and a visible hover color", () => {
    expect(card).toContain("View Details")
    expect(card).toContain("to={`/itineraries/${_id}`}")
    expect(card).toContain("button-primary")
    expect(css).toMatch(/\.button-primary:hover[\s\S]*?background-color:\s*var\(--tp-blue-hover\)/)
  })
})

describe("semantic color tokens", () => {
  const tokens = ["background", "foreground", "card", "primary", "primary-foreground", "secondary", "muted", "muted-foreground", "accent", "destructive", "border", "ring"]

  it.each([":root", ".dark"])("%s defines tokens as HSL channels so /opacity utilities compile", (selector) => {
    const block = rootBlock(selector)
    for (const token of tokens) {
      expect(block).toMatch(new RegExp(`--${token}:\\s*[\\d.]+ [\\d.]+% [\\d.]+%;`))
    }
  })

  it("keeps Tailwind mapping tokens through hsl(var())", () => {
    expect(tailwind).toContain('primary: {\n          DEFAULT: "hsl(var(--primary))"')
    expect(tailwind).toContain('border: "hsl(var(--border))"')
  })

  it("does not reference semantic tokens without hsl()", () => {
    expect(css).not.toMatch(/(?<!hsl\()var\(--(primary|border|background|foreground|muted|muted-foreground|placeholder)\)/)
  })
})
