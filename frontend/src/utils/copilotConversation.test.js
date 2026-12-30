import { beforeEach, describe, expect, it } from "vitest"
import {
  appendMessage,
  chooseConversation,
  claimSessionRestore,
  handoffConversation,
  hasUserConversation,
  readActiveConversation,
  resetSessionRestoreClaim,
  startNewCopilotChat,
  writeActiveConversation,
} from "./copilotConversation"

function memoryStorage(initial = {}) {
  const data = { ...initial }
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value)
    },
    removeItem: (key) => {
      delete data[key]
    },
  }
}

const srinagar = [
  { id: "welcome", role: "assistant", content: "Hi" },
  { id: "u1", role: "user", content: "What is the current hotel price in Srinagar?" },
  { id: "a1", role: "assistant", content: "What are the check-in and check-out dates?", followUps: ["Show hotels in Srinagar"] },
]

describe("copilot conversation handoff", () => {
  beforeEach(() => resetSessionRestoreClaim())

  it("carries the drawer conversation into full chat without duplicating messages", () => {
    const handed = handoffConversation({ sessionId: "sess-1", messages: [...srinagar, srinagar[2]], hotelView: { pinnedId: null, latestId: null } })
    expect(handed.sessionId).toBe("sess-1")
    expect(handed.messages.map((message) => message.id)).toEqual(["welcome", "u1", "a1"])
    expect(handed.messages[2].followUps).toEqual(["Show hotels in Srinagar"])
    expect(chooseConversation({ memory: { sessionId: "sess-1", messages: srinagar }, storedSessionId: "other" }).source).toBe("memory")
  })

  it("appends a full-chat reply to the same conversation", () => {
    const next = appendMessage(srinagar, { id: "u2", role: "user", content: "Check-in: 1 November 2026" })
    expect(next.map((message) => message.id)).toEqual(["welcome", "u1", "a1", "u2"])
    expect(appendMessage(next, next[1])).toHaveLength(4)
  })

  it("restores a saved session on refresh and otherwise shows the welcome screen", () => {
    const storage = memoryStorage()
    writeActiveConversation(storage, { sessionId: "sess-1", hotelView: { pinnedId: "a1", latestId: "a2" } })
    expect(readActiveConversation(storage)).toMatchObject({ sessionId: "sess-1", hotelView: { pinnedId: "a1" } })
    expect(chooseConversation({ memory: { messages: [{ id: "welcome", role: "assistant", content: "Hi" }] }, storedSessionId: "sess-1" }).source).toBe("session")
    expect(chooseConversation({ memory: { messages: [] }, storedSessionId: "" }).source).toBe("welcome")
    expect(hasUserConversation([])).toBe(false)
    writeActiveConversation(storage, { sessionId: null }, { allowClear: false })
    expect(readActiveConversation(storage).sessionId).toBe("sess-1")
    writeActiveConversation(storage, { sessionId: null }, { allowClear: true })
    expect(readActiveConversation(storage)).toBeNull()
  })

  it("clicking sidebar New chat clears a restored conversation without deleting saved chats", () => {
    const storage = memoryStorage()
    const savedChats = [{ id: "sess-1" }, { id: "sess-2" }]
    writeActiveConversation(storage, { sessionId: "sess-1", hotelView: { pinnedId: "h1", latestId: "h2" } })
    expect(chooseConversation({
      memory: { messages: [{ id: "welcome", role: "assistant", content: "Hi" }] },
      storedSessionId: readActiveConversation(storage).sessionId,
    }).source).toBe("session")

    const next = startNewCopilotChat(storage)
    expect(next).toEqual({ menuOpen: false, sessionId: null, hotelView: { pinnedId: null, latestId: null } })
    expect(readActiveConversation(storage)).toBeNull()
    expect(savedChats.map((chat) => chat.id)).toEqual(["sess-1", "sess-2"])
    expect(chooseConversation({
      memory: { messages: [{ id: "welcome", role: "assistant", content: "Hi" }] },
      storedSessionId: readActiveConversation(storage)?.sessionId || "",
    }).source).toBe("welcome")
    expect(claimSessionRestore("sess-2")).toBe(true)
  })

  it("loads a saved session once when both surfaces mount", () => {
    expect(claimSessionRestore("sess-1")).toBe(true)
    expect(claimSessionRestore("sess-1")).toBe(false)
  })
})
