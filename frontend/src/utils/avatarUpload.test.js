import { describe, expect, it } from "vitest"
import { validateAvatarFile } from "./avatarUpload"

describe("avatar upload", () => {
  it("accepts jpeg, png, and webp under 5 MB", () => {
    expect(validateAvatarFile({ type: "image/jpeg", size: 1024 })).toBe("")
    expect(validateAvatarFile({ type: "image/png", size: 1024 })).toBe("")
    expect(validateAvatarFile({ type: "image/webp", size: 1024 })).toBe("")
  })

  it("rejects an unsupported type and an oversized file", () => {
    expect(validateAvatarFile({ type: "image/gif", size: 100 })).toBe("Please upload a JPG, PNG, or WebP image.")
    expect(validateAvatarFile({ type: "image/png", size: 5 * 1024 * 1024 + 1 })).toBe("Image must be 5 MB or smaller.")
  })
})
