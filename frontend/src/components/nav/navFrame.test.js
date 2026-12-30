import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import { CENTER_NAV, MOBILE_BOTTOM_NAV, PROFILE_MENU, profileMenuCurrent } from "./navConfig.js"

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..")
const css = readFileSync(join(root, "src/index.css"), "utf8")
const navbar = readFileSync(join(root, "src/components/Navbar.jsx"), "utf8")
const app = readFileSync(join(root, "src/App.jsx"), "utf8")

describe("navbar zones", () => {
  it("keeps the active Plan with AI button on the shared brand green", () => {
    expect(css).toMatch(/--tp-blue:\s*#00ea5b/)
    expect(css).toMatch(/\.nav-plan-with-ai\s*\{[^}]*bg-primary/)
    const active = css.match(/\.nav-plan-with-ai-active\s*\{[^}]*\}/g) || []
    expect(active.length).toBeGreaterThan(0)
    for (const rule of active) {
      expect(rule).not.toMatch(/tp-navy|#0b3b24/)
      expect(rule).toMatch(/bg-primary|var\(--tp-blue\)/)
    }
    expect(css).toMatch(/\.nav-plan-with-ai\s*\{[^}]*hover:bg-\[color:var\(--tp-blue-hover\)\]/)
  })

  it("places Plan with AI, Trips, Bookings, and Discover on the right beside the account controls", () => {
    expect(css).toMatch(/\.nav-center\s*\{[^}]*margin-left:\s*auto/)
    expect(css).not.toMatch(/\.nav-center\s*\{[^}]*justify-content:\s*center/)
    expect(navbar).toContain("nav-brand")
    expect(navbar).toContain("nav-center")
    expect(navbar).toContain("nav-tools")
    expect(navbar).not.toMatch(/analytics[^\\n]{0,40}margin|margin-left:\\s*\\d+px/)
  })

  it("keeps Analytics out of the primary bar and reachable from the profile menu", () => {
    expect(CENTER_NAV.map((item) => item.name)).toEqual(["Trips", "Bookings", "Discover"])
    expect(MOBILE_BOTTOM_NAV.map((item) => item.name)).not.toContain("Stats")
    expect(MOBILE_BOTTOM_NAV.map((item) => item.href)).not.toContain("/analytics")
    expect(PROFILE_MENU.some((item) => item.href === "/analytics" && item.name === "Travel Analytics")).toBe(true)
    expect(PROFILE_MENU.some((item) => item.href === "/profile")).toBe(true)
    const premiumIndex = PROFILE_MENU.findIndex((item) => item.href === "/premium")
    expect(PROFILE_MENU[premiumIndex - 1]).toMatchObject({ type: "theme", name: "Theme" })
    expect(app).toContain('path="/profile"')
    expect(app).toMatch(/path="\/profile"[\s\S]{0,180}ProtectedRoute/)
    expect(app).toContain('path="/analytics"')
    expect(profileMenuCurrent("/analytics", "", "/analytics")).toBe(true)
    expect(profileMenuCurrent("/profile", "#saved", "/profile")).toBe(false)
    expect(profileMenuCurrent("/profile", "#preferences", "/profile#preferences")).toBe(true)
  })
})
