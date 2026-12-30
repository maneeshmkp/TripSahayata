export const ACTIVE_CONVERSATION_KEY = "tripsahayata.copilot.session"

export function hasUserConversation(messages) {
  return (messages || []).some((message) => message?.role === "user" && String(message.content || "").trim())
}

export function uniqueMessages(messages) {
  const seen = new Set()
  const unique = []
  for (const message of messages || []) {
    const id = message?.id || ""
    if (id && seen.has(id)) continue
    if (id) seen.add(id)
    unique.push(message)
  }
  return unique
}

export function handoffConversation(thread) {
  const messages = uniqueMessages(thread?.messages)
  if (!hasUserConversation(messages)) return null
  return {
    sessionId: thread?.sessionId || null,
    messages,
    hotelView: thread?.hotelView || { pinnedId: null, latestId: null },
  }
}

export function appendMessage(messages, message) {
  if (!message) return uniqueMessages(messages)
  return uniqueMessages([...(messages || []), message])
}

export function chooseConversation({ memory, storedSessionId } = {}) {
  const live = handoffConversation(memory)
  if (live) return { source: "memory", thread: live }
  if (storedSessionId) return { source: "session", sessionId: String(storedSessionId) }
  return { source: "welcome", thread: null }
}

export function readActiveConversation(storage) {
  if (!storage) return null
  try {
    const raw = storage.getItem(ACTIVE_CONVERSATION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed?.sessionId ? parsed : null
  } catch {
    return null
  }
}

export function writeActiveConversation(storage, record, { allowClear = false } = {}) {
  if (!storage) return
  const existing = readActiveConversation(storage)
  if (!record?.sessionId) {
    if (allowClear) storage.removeItem(ACTIVE_CONVERSATION_KEY)
    else if (existing?.sessionId) return
    return
  }
  storage.setItem(ACTIVE_CONVERSATION_KEY, JSON.stringify({
    sessionId: String(record.sessionId),
    hotelView: record.hotelView || existing?.hotelView || { pinnedId: null, latestId: null },
    presentation: record.presentation || existing?.presentation || "dock",
  }))
}

let claimedRestoreId = ""

export function claimSessionRestore(sessionId) {
  const id = String(sessionId || "")
  if (!id || claimedRestoreId === id) return false
  claimedRestoreId = id
  return true
}

export function resetSessionRestoreClaim() {
  claimedRestoreId = ""
}

export function startNewCopilotChat(storage) {
  writeActiveConversation(storage, { sessionId: null }, { allowClear: true })
  resetSessionRestoreClaim()
  return { menuOpen: false, sessionId: null, hotelView: { pinnedId: null, latestId: null } }
}
