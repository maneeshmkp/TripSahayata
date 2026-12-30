import { describe, it, expect } from "vitest"
import { AuthDivider } from "./ContinueWithGoogle.jsx"

describe("ContinueWithGoogle helpers", () => {
  it("exports AuthDivider", () => {
    expect(typeof AuthDivider).toBe("function")
  })

  it("AuthDivider returns an element with OR label", () => {
    const el = AuthDivider({ label: "OR" })
    const text = JSON.stringify(el)
    expect(text).toContain("OR")
  })
})
