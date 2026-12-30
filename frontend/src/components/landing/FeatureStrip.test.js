import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "FeatureStrip.jsx"), "utf8")

describe("travel tools strip", () => {
  it("keeps the five tools on their existing routes", () => {
    expect(source).toContain('to: "/ai-itinerary"')
    expect(source).toContain('to: "/bookings"')
    expect(source).toContain('to: "/analytics"')
    expect(source).toContain('to: "/documents"')
    expect(source).toContain('to: "/discover"')
    expect(source).toContain('to="/#journey"')
    expect(source).toContain("guardLogin")
    expect(source).toContain("srinagar")
    expect(source).not.toMatch(/4\.8|reviewCount|\$\d|₹/)
  })
})
