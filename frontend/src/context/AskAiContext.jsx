"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { hasUserConversation, readActiveConversation, writeActiveConversation } from "../utils/copilotConversation"
import { conversationHasHotelWorkspace } from "../utils/hotelDiscoveryView"

const WELCOME_MESSAGE = {
  id: "welcome",
  role: "assistant",
  content:
    "Hi! I'm your **Travel Copilot**. I remember our conversation, can edit your trip, check weather, find flights & hotels, and track expenses — all in one place.",
}

export function emptyCopilotThread() {
  return {
    sessionId: null,
    messages: [{ ...WELCOME_MESSAGE }],
    hotelView: { pinnedId: null, latestId: null },
  }
}

const AskAiContext = createContext(null)

export function AskAiProvider({ children }) {
  const [open, setOpen] = useState(false)
  const [profileDock, setProfileDock] = useState(true)
  const [seedMessage, setSeedMessage] = useState("")
  const [tripContext, setTripContext] = useState(null)
  const [mapFocus, setMapFocus] = useState(null)
  const [copilotThread, setCopilotThread] = useState(emptyCopilotThread)
  const [workspaceMode, setWorkspaceMode] = useState("dock")
  const [requestedSessionId, setRequestedSessionId] = useState("")
  const tripBridgeRef = useRef(null)
  const threadRef = useRef(copilotThread)
  threadRef.current = copilotThread

  const registerTripBridge = useCallback((bridge) => {
    tripBridgeRef.current = bridge
    return () => {
      if (tripBridgeRef.current === bridge) tripBridgeRef.current = null
    }
  }, [])

  const openAskAi = useCallback((message = "", context = null) => {
    setSeedMessage(String(message || "").trim())
    setTripContext(context)
    setOpen(true)
  }, [])

  const openAskAiWithTrip = useCallback((message = "", { itineraryId, snapshot, onRefresh } = {}) => {
    setSeedMessage(String(message || "").trim())
    setTripContext({ itineraryId, snapshot, onRefresh })
    setOpen(true)
  }, [])

  const closeAskAi = useCallback(() => {
    setOpen(false)
    setWorkspaceMode("dock")
    setRequestedSessionId("")
    setSeedMessage("")
    setTripContext(null)
  }, [])

  const patchCopilotThread = useCallback((updater) => {
    setCopilotThread((current) => (typeof updater === "function" ? updater(current) : { ...current, ...updater }))
  }, [])

  const resetCopilotThread = useCallback(() => {
    setSeedMessage("")
    setWorkspaceMode("dock")
    setRequestedSessionId("")
    setCopilotThread(emptyCopilotThread())
  }, [])

  const openHotelWorkspace = useCallback(() => {
    setWorkspaceMode("full")
    setRequestedSessionId("")
    setSeedMessage("")
    setOpen(true)
  }, [])

  const requestHotelWorkspace = useCallback((sessionId) => {
    setRequestedSessionId(String(sessionId || ""))
  }, [])

  const openCopilot = useCallback((message = "") => {
    const bridge = tripBridgeRef.current
    if (bridge?.itineraryId) {
      openAskAiWithTrip(message, bridge)
      return
    }
    openAskAi(message)
  }, [openAskAi, openAskAiWithTrip])

  useEffect(() => {
    let stored = null
    try {
      stored = readActiveConversation(typeof sessionStorage === "undefined" ? null : sessionStorage)
    } catch {
      stored = null
    }
    if (stored?.presentation === "full") {
      setWorkspaceMode("full")
      setOpen(true)
    }
  }, [])

  useEffect(() => {
    if (!requestedSessionId) return
    if (String(threadRef.current?.sessionId || "") !== requestedSessionId) return
    const messages = threadRef.current?.messages
    setRequestedSessionId("")
    if (conversationHasHotelWorkspace(messages)) openHotelWorkspace()
  }, [requestedSessionId, copilotThread, openHotelWorkspace])

  useEffect(() => {
    if (workspaceMode !== "full") return
    if (!hasUserConversation(copilotThread.messages)) return
    if (!conversationHasHotelWorkspace(copilotThread.messages)) setWorkspaceMode("dock")
  }, [workspaceMode, copilotThread.messages])

  useEffect(() => {
    let storage = null
    try {
      storage = typeof sessionStorage === "undefined" ? null : sessionStorage
    } catch {
      storage = null
    }
    const existing = readActiveConversation(storage)
    if (!existing?.sessionId) return
    const presentation = workspaceMode === "full" ? "full" : "dock"
    if (existing.presentation === presentation) return
    writeActiveConversation(storage, { ...existing, presentation })
  }, [workspaceMode])

  const value = useMemo(
    () => ({
      open,
      seedMessage,
      tripContext,
      mapFocus,
      setMapFocus,
      openAskAi,
      openAskAiWithTrip,
      openCopilot,
      workspaceMode,
      openHotelWorkspace,
      requestHotelWorkspace,
      closeAskAi,
      registerTripBridge,
      profileDock,
      setProfileDock,
      copilotThread,
      patchCopilotThread,
      resetCopilotThread,
    }),
    [open, seedMessage, tripContext, mapFocus, openAskAi, openAskAiWithTrip, openCopilot, openHotelWorkspace, requestHotelWorkspace, closeAskAi, registerTripBridge, profileDock, workspaceMode, copilotThread, patchCopilotThread, resetCopilotThread],
  )

  return <AskAiContext.Provider value={value}>{children}</AskAiContext.Provider>
}

export function useAskAi() {
  const ctx = useContext(AskAiContext)
  if (!ctx) throw new Error("useAskAi must be used within AskAiProvider")
  return ctx
}
