import assert from "node:assert/strict"
import { describe, it } from "node:test"
import authRouter from "../routes/authRoutes.js"
import { buildToolPrompt } from "../services/aiAgent/agentToolCall.js"
import { buildCopilotContextBlock } from "../services/copilot/copilotContext.js"
import {
  encodeAvatarWebp,
  removeProfileAvatar,
  resolveDisplayAvatar,
  saveProfileAvatar,
} from "../services/profile/avatarService.js"
import {
  AVATAR_MAX_BYTES,
  avatarObjectKey,
  inspectAvatarFile,
  isOwnAvatarKey,
} from "../utils/avatarFile.js"

const USER_A = "69d482f870d9c337708bf9b0"
const USER_B = "69d482f870d9c337708bf9b1"
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
)

function routeHandlers(path, method) {
  const layer = authRouter.stack.find((entry) => entry.route?.path === path && entry.route.methods?.[method])
  return layer.route.stack.map((item) => item.handle.name)
}

describe("profile avatar", () => {
  it("requires authentication and does not take a user id from the route", () => {
    for (const method of ["post", "delete"]) {
      const names = routeHandlers("/profile/avatar", method)
      assert.equal(names.includes("protect"), true)
      assert.equal(names.includes("uploadAvatar") || names.includes("deleteAvatar"), true)
      assert.equal(pathHasUserId(method), false)
    }
  })

  it("rejects an invalid image and an oversized file", () => {
    const invalid = inspectAvatarFile({ buffer: Buffer.from("not-an-image!!"), mimeType: "text/plain" })
    assert.equal(invalid.ok, false)
    assert.equal(invalid.message, "Please upload a JPG, PNG, or WebP image.")

    const oversized = inspectAvatarFile({
      buffer: PNG,
      mimeType: "image/png",
      size: AVATAR_MAX_BYTES + 1,
    })
    assert.equal(oversized.ok, false)
    assert.equal(oversized.message, "Image must be 5 MB or smaller.")
  })

  it("stores an avatar only for the authenticated user and hides the key", async () => {
    const user = { _id: USER_A, avatarKey: null, avatarUrl: "https://lh3.googleusercontent.com/a/photo", save: async () => {} }
    const result = await saveProfileAvatar({
      user,
      buffer: PNG,
      mimeType: "image/png",
      configured: true,
      encode: async () => Buffer.from("webp-bytes"),
      upload: async ({ key }) => ({ storageKey: `travel-documents/${key}` }),
      remove: async () => {},
    })
    assert.equal(result.ok, true)
    assert.equal(isOwnAvatarKey(USER_A, user.avatarKey), true)
    assert.equal(isOwnAvatarKey(USER_B, user.avatarKey), false)
    assert.equal(String(user.avatarKey).includes(".."), false)

    const display = await resolveDisplayAvatar(user, {
      sign: async () => "https://cdn.example.com/avatar?X-Amz-Signature=abc",
    })
    assert.equal(display.avatarUrl.startsWith("https://"), true)
    assert.equal(display.hasUploadedAvatar, true)
    assert.equal(Object.hasOwn(display, "avatarKey"), false)
    assert.equal(display.avatarUrl.includes(user.avatarKey), false)
  })

  it("refuses to delete another user's avatar object", async () => {
    const foreignKey = `travel-documents/${avatarObjectKey(USER_A)}`
    let deleted = null
    const user = {
      _id: USER_B,
      avatarKey: foreignKey,
      save: async () => {
        throw new Error("should not save")
      },
    }
    const result = await removeProfileAvatar({
      user,
      remove: async (key) => {
        deleted = key
      },
    })
    assert.equal(result.status, 403)
    assert.equal(deleted, null)
    assert.equal(user.avatarKey, foreignKey)
  })

  it("deletes only the signed-in user's avatar and falls back to the OAuth picture", async () => {
    const key = `travel-documents/${avatarObjectKey(USER_A)}`
    let deleted = null
    const user = {
      _id: USER_A,
      avatarKey: key,
      avatarUrl: "https://lh3.googleusercontent.com/a/photo",
      save: async () => {},
    }
    const result = await removeProfileAvatar({
      user,
      remove: async (stored) => {
        deleted = stored
      },
    })
    assert.equal(result.ok, true)
    assert.equal(deleted, key)
    assert.equal(user.avatarKey, null)
    const display = await resolveDisplayAvatar(user, { sign: async () => null })
    assert.equal(display.avatarUrl, "https://lh3.googleusercontent.com/a/photo")
    assert.equal(display.hasUploadedAvatar, false)
  })

  it("normalizes a real image to webp", async () => {
    const webp = await encodeAvatarWebp(PNG)
    assert.equal(webp.length > 0, true)
    assert.equal(webp.toString("ascii", 0, 4), "RIFF")
  })
})

function pathHasUserId(method) {
  const layer = authRouter.stack.find((entry) => entry.route?.path === "/profile/avatar" && entry.route.methods?.[method])
  return String(layer.route.path).includes("userId")
}

describe("copilot travel profile context", () => {
  it("places trip context ahead of preferences and omits sensitive fields", () => {
    const block = buildCopilotContextBlock({
      itinerary: { title: "Goa Budget Escape", destination: "Goa", budget: 20000 },
      travelProfile: {
        location: "Agra",
        travelStyle: "Budget",
        companions: "Family",
        interests: ["Food"],
        email: "traveler@example.com",
        password: "secret",
        avatarKey: "profile-avatars/a/b.webp",
        token: "jwt",
      },
    })
    assert.ok(block.indexOf("ACTIVE_ITINERARY") < block.indexOf("USER TRAVEL PROFILE"))
    assert.match(block, /Goa Budget Escape/)
    assert.match(block, /Travel style: Budget/)
    assert.match(block, /explicit request/i)
    assert.equal(block.includes("traveler@example.com"), false)
    assert.equal(block.includes("password"), false)
    assert.equal(block.includes("avatarKey"), false)
    assert.equal(block.includes("jwt"), false)
  })

  it("does not add preferences to the cheaper-hotel tool prompt", () => {
    const prompt = buildToolPrompt("Find me a cheaper hotel", "Trip: Goa Budget Escape")
    assert.match(prompt.user, /Find me a cheaper hotel/)
    assert.equal(prompt.user.includes("USER TRAVEL PROFILE"), false)
    assert.equal(prompt.system.includes("travel style"), false)
  })
})
