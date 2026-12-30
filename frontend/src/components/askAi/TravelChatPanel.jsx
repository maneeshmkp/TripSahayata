"use client"
import { useFx } from "../../context/FxContext"

import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import {
  ArrowUp,
  Bot,
  Calendar,
  ChevronRight,
  Loader2,
  Square,
  Send,
  Sparkles,
  User,
  Users,
} from "lucide-react"
import { aiAPI, itineraryAPI } from "../../services/api"
import { copilotAPI, copilotStream, shouldRetryCopilotStream } from "../../services/copilotApi"
import { useAuth } from "../../context/AuthContext"
import { useAskAi } from "../../context/AskAiContext"
import { useToast } from "../../hooks/useToast"
import { CopilotCardList } from "../copilot/CopilotCard"
import HotelDiscoveryFrame from "../copilot/HotelDiscovery"
import AiChangePreview from "./AiChangePreview"
import AlternativesCard from "./AlternativesCard"
import HotelStayCard from "./HotelStayCard"
import { alternativeLoadingLabel, clarificationPrompt } from "../../utils/alternativeDisplay"
import { resolveCopilotItineraryId } from "../../utils/copilotTrip"
import { conversationHasHotelWorkspace } from "../../utils/hotelDiscoveryView"
import QuickActionsBar, { FollowUpChips } from "../copilot/QuickActions"
import {
  claimSessionRestore,
  hasUserConversation,
  readActiveConversation,
  startNewCopilotChat,
  writeActiveConversation,
} from "../../utils/copilotConversation"
import {
  displayedChatText,
  historicalPriceNotice,
  hotelTurnsFrom,
  isHotelRefinementPrompt,
  reduceHotelView,
  replySuggestions,
  selectHotelShortlist,
} from "../../utils/hotelDiscoveryHistory"
import VoiceInputButton from "../copilot/VoiceInputButton"
import ChatHistoryDrawer from "../copilot/ChatHistoryDrawer"
import { executeCopilotQuickAction } from "../../utils/copilotActions"
import { copilotPrompts, firstName } from "../../utils/copilotHome"
import { maybeAutoDownloadTrip } from "../../offline/tripDownload"

export const SUGGESTED_PROMPTS = [
  "Plan Goa trip under 20k",
  "Best time to visit Kerala?",
  "Weekend getaway near Delhi under ₹15k",
  "3-night beach trip in India on a budget",
]

function toolSummary(msg) {
  const count = msg.alternatives?.candidates?.length
  if (typeof count === "number") {
    return count === 1 ? "Found 1 alternative" : `Found ${count} alternatives`
  }
  const labels = {
    findCheaperAlternative: "Searched for a cheaper option",
    findSimilarAlternative: "Searched for a similar option",
    findWeatherAlternative: "Checked the weather",
  }
  return labels[msg.tool] || "Completed a trip lookup"
}

function browserSessionStorage() {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage
  } catch {
    return null
  }
}

function renderInlineMarkdown(text, isUser = false) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong
          key={i}
          className={`font-semibold ${isUser ? "text-[#062810]" : "text-foreground"}`}
        >
          {part.slice(2, -2)}
        </strong>
      )
    }
    return part
  })
}

function stayDateLabel(iso) {
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

function tripWhenLabel(data) {
  if (!data?.checkIn || !data?.checkOut) return ""
  const guests = Number(data.guests)
  const guestLabel = guests > 0 ? ` · ${guests} traveler${guests === 1 ? "" : "s"}` : ""
  return `${stayDateLabel(data.checkIn)} → ${stayDateLabel(data.checkOut)}${guestLabel}`
}

function ChatMessage({ message }) {
  const isUser = message.role === "user"

  return (
    <div className={`flex min-w-0 max-w-full gap-2.5 ${isUser ? "flex-row-reverse" : ""}`}>
      <div
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
          isUser ? "bg-primary text-[#062810]" : "bg-primary/10 text-primary ring-1 ring-primary/20"
        }`}
      >
        {isUser ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
      </div>
      <div
        className={`min-w-0 max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${
          isUser
            ? "bg-primary text-[#062810] rounded-tr-sm"
            : "tp-assistant-copy bg-muted/60 text-foreground rounded-tl-sm border border-border/50"
        }`}
      >
        {displayedChatText(message)
          .split("\n")
          .map((line, idx) => {
            const trimmed = line.trim()
            if (!trimmed) return <br key={idx} />
            if (trimmed.startsWith("- ")) {
              return (
                <p key={idx} className={`ml-1 mb-1 text-sm ${isUser ? "text-[#062810]" : "text-foreground"}`}>
                  • {renderInlineMarkdown(trimmed.slice(2), isUser)}
                </p>
              )
            }
            return (
              <p key={idx} className={`${idx > 0 ? "mt-1.5" : ""} ${isUser ? "text-[#062810]" : "text-foreground"}`}>
                {renderInlineMarkdown(trimmed, isUser)}
              </p>
            )
          })}
        {message.planDraft && (
          <PlanDraftCard
            planDraft={message.planDraft}
            onSuccess={message.onSuccess}
            onError={message.onError}
            onClose={message.onClose}
          />
        )}
        {!isUser && message.cards?.length > 0 && (
          <CopilotCardList cards={message.hideHotelCards ? message.cards.filter((card) => card.type !== "hotel") : message.cards} />
        )}
        {!isUser && message.quickActions?.length > 0 && (
          <QuickActionsBar
            actions={message.quickActions}
            onAction={(a) => message.onQuickAction?.(a, message.planDraft)}
          />
        )}
      </div>
    </div>
  )
}

function PlanDraftCard({ planDraft, onSuccess, onError, onClose }) {
  const { formatDisplay } = useFx()
  const navigate = useNavigate()
  const [generating, setGenerating] = useState(false)

  const handleGenerate = async () => {
    setGenerating(true)
    try {
      const res = await aiAPI.generateItinerary({
        destination: planDraft.destination,
        numberOfNights: planDraft.numberOfNights,
        budget: planDraft.budget,
        travelStyle: planDraft.travelStyle,
        interests: planDraft.interests,
      })
      const itinerary = res.data?.data?.itinerary
      if (!itinerary) throw new Error("No itinerary returned")

      const payload = {
        title: itinerary.title,
        destination: itinerary.destination,
        numberOfNights: itinerary.numberOfNights,
        description: itinerary.description,
        budget: itinerary.budget,
        bestTimeToVisit: itinerary.bestTimeToVisit,
        highlights: itinerary.highlights || [],
        tags: itinerary.tags || [planDraft.travelStyle],
        days: (itinerary.days || []).map((day) => ({
          dayNumber: day.dayNumber,
          dayLabel: day.dayLabel || "",
          hotel: day.hotel,
          transfers: day.transfers || [],
          activities: (day.activities || []).map((a) => {
            const act = {
              name: a.name,
              description: a.description,
              time: a.time,
              location: a.location,
              category: a.category,
              duration: a.duration || "2-3 hours",
              cost: a.cost ?? 0,
            }
            const lat = Number(a.latitude)
            const lng = Number(a.longitude)
            if (Number.isFinite(lat) && lat >= -90 && lat <= 90) act.latitude = lat
            if (Number.isFinite(lng) && lng >= -180 && lng <= 180) act.longitude = lng
            if (a.geocodedName) act.geocodedName = a.geocodedName
            return act
          }),
          meals: day.meals || [],
        })),
      }

      const saveRes = await itineraryAPI.create(payload)
      const id = saveRes.data?.data?._id
      if (id) maybeAutoDownloadTrip(id)
      onSuccess?.("Itinerary created!")
      onClose?.()
      if (id) navigate(`/itineraries/${id}`)
    } catch (err) {
      onError?.(err?.response?.data?.message || err?.message || "Could not generate itinerary")
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-primary/20 bg-background/80 p-3">
      <p className="text-xs font-semibold text-primary mb-2 flex items-center gap-1">
        <Sparkles className="h-3.5 w-3.5" />
        Trip draft
      </p>
      <dl className="text-xs space-y-1 text-muted-foreground mb-3">
        <div>
          <span className="font-medium text-foreground">Destination: </span>
          {planDraft.destination}
        </div>
        <div>
          <span className="font-medium text-foreground">Nights: </span>
          {planDraft.numberOfNights}
        </div>
        <div>
          <span className="font-medium text-foreground">Budget: </span>
          {formatDisplay(planDraft.budget.min, planDraft.budget.currency).label} –{" "}
          {formatDisplay(planDraft.budget.max, planDraft.budget.currency).label}
        </div>
      </dl>
      <button
        type="button"
        onClick={handleGenerate}
        disabled={generating}
        className="btn-primary w-full text-xs py-2 flex items-center justify-center gap-2 rounded-lg"
      >
        {generating ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Building…
          </>
        ) : (
          <>
            <Sparkles className="h-3.5 w-3.5" />
            Generate itinerary
          </>
        )}
      </button>
    </div>
  )
}

/**
 * Reusable travel chat panel — used in full page and Ask AI dialog.
 */
export default function TravelChatPanel({
  onDiscovery,
  variant = "page",
  initialMessage = "",
  onClose,
  className = "",
  itineraryId: propItineraryId,
  itinerarySnapshot: propSnapshot,
  onItineraryUpdated,
  historyTick = 0,
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const { isAuthenticated, user } = useAuth()
  const { tripContext, setMapFocus, copilotThread, patchCopilotThread, resetCopilotThread, workspaceMode, openHotelWorkspace, requestHotelWorkspace } = useAskAi()
  const { showSuccess, showError } = useToast()
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [streamingText, setStreamingText] = useState("")
  const [agentState, setAgentState] = useState(null)
  const [picked, setPicked] = useState(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [panelKey, setPanelKey] = useState(0)
  const messages = copilotThread.messages
  const sessionId = copilotThread.sessionId
  const hotelView = copilotThread.hotelView
  const setMessages = useCallback((updater) => {
    patchCopilotThread((current) => ({
      ...current,
      messages: typeof updater === "function" ? updater(current.messages) : updater,
    }))
  }, [patchCopilotThread])
  const setSessionId = useCallback((updater) => {
    patchCopilotThread((current) => {
      const next = typeof updater === "function" ? updater(current.sessionId) : updater
      writeActiveConversation(browserSessionStorage(), { sessionId: next, hotelView: current.hotelView })
      return { ...current, sessionId: next || null }
    })
  }, [patchCopilotThread])
  const setHotelView = useCallback((updater) => {
    patchCopilotThread((current) => {
      const next = typeof updater === "function" ? updater(current.hotelView) : updater
      if (current.sessionId) writeActiveConversation(browserSessionStorage(), { sessionId: current.sessionId, hotelView: next })
      return { ...current, hotelView: next }
    })
  }, [patchCopilotThread])
  const bottomRef = useRef(null)
  const inputRef = useRef(null)
  const seedHandled = useRef(false)
  const abortRef = useRef(null)

  const itineraryId = resolveCopilotItineraryId({
    pathname: location.pathname,
    propId: propItineraryId,
    contextId: tripContext?.itineraryId,
  })
  const snapshot = propSnapshot || tripContext?.snapshot
  const snapshotId = snapshot?.id ? String(snapshot.id) : ""
  const itinerarySnapshot = snapshot && (!snapshotId || !itineraryId || snapshotId === String(itineraryId)) ? snapshot : null

  const prompts = copilotPrompts(Boolean(itineraryId), user?.travelProfile)
  const welcomeNote = itineraryId
    ? "Ask about this trip, compare stays, or find a better option."
    : "Find the best-fit hotels, activities and destinations based on your preferences."
  const isDialog = variant === "dialog"

  useEffect(() => {
    if (historyTick) setHistoryOpen(true)
  }, [historyTick])

  useEffect(() => {
    if (!isAuthenticated || hasUserConversation(messages)) return undefined
    const stored = readActiveConversation(browserSessionStorage())
    if (!stored?.sessionId || !claimSessionRestore(stored.sessionId)) return undefined
    loadSession(stored.sessionId)
    return undefined
    // The saved session is loaded once per browser tab. Later updates stay in the shared thread.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated])
  const latestHotelMessageId = [...messages].reverse().find((message) => (message.cards || []).some((card) => card.type === "hotel"))?.id || null
  useEffect(() => {
    setHotelView((current) => {
      if (!current?.latestId) return { ...current, latestId: latestHotelMessageId }
      return reduceHotelView(current, { type: "new-search", latestId: latestHotelMessageId })
    })
  }, [latestHotelMessageId, setHotelView])
  const showConversation = messages.some((m) => m.role === "user") || loading || streamingText

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, loading])

  useEffect(() => {
    if (!initialMessage || seedHandled.current) return
    seedHandled.current = true
    if (isAuthenticated) {
      sendMessage(initialMessage)
    } else {
      setInput(initialMessage)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMessage, isAuthenticated])

  useEffect(() => {
    if (isDialog) {
      const t = setTimeout(() => inputRef.current?.focus(), 300)
      return () => clearTimeout(t)
    }
    return undefined
  }, [isDialog])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, loading, streamingText])

  const handleQuickAction = async (action, msgPlanDraft) => {
    const mapCard = messages.flatMap((m) => m.cards || []).find((c) => c.type === "map")
    const result = await executeCopilotQuickAction(action, {
      navigate,
      showSuccess,
      showError,
      itineraryId,
      planDraft: msgPlanDraft,
      onMapFocus: (payload) => {
        setMapFocus?.(payload || mapCard?.data)
        tripContext?.onRefresh?.()
      },
      onRefresh: () => {
        tripContext?.onRefresh?.()
        onItineraryUpdated?.()
      },
    })
    if (result.message) {
      await sendMessage(result.message)
      return
    }
    if (result.planDraft) {
      setMessages((prev) => [
        ...prev,
        {
          id: `draft-${Date.now()}`,
          role: "assistant",
          content: "Ready to build your itinerary:",
          planDraft: result.planDraft,
        },
      ])
    }
  }

  const cancelStream = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setLoading(false)
    setStreamingText("")
  }

  const loadSession = async (id, { workspace = false } = {}) => {
    const storedBefore = readActiveConversation(browserSessionStorage())
    const reopeningSame = storedBefore?.sessionId === id && sessionId === id
    if (!reopeningSame) {
      patchCopilotThread((current) => ({
        ...current,
        messages: [{ id: "opening", role: "assistant", content: "Opening this chat…" }],
        hotelView: { pinnedId: null, latestId: null },
      }))
      setMapFocus?.(null)
    }
    try {
      const res = await copilotAPI.getSession(id)
      const data = res.data?.data
      const restored = (data.messages || []).map((m, i) => ({
        id: m._id || `m-${i}`,
        role: m.role,
        content: m.content,
        cards: m.cards,
        quickActions: m.quickActions,
        followUps: m.followUps,
        planDraft: m.planDraft,
      }))
      const hotelView = reopeningSame && storedBefore?.hotelView
        ? storedBefore.hotelView
        : { pinnedId: null, latestId: null }
      writeActiveConversation(browserSessionStorage(), { sessionId: id, hotelView })
      patchCopilotThread((current) => ({
        ...current,
        sessionId: id,
        messages: restored,
        hotelView,
      }))
      setPanelKey((k) => k + 1)
      if (workspace && conversationHasHotelWorkspace(restored)) openHotelWorkspace()
      else if (workspace) requestHotelWorkspace("")
    } catch (err) {
      showError(err.message || "Could not load chat")
    }
  }

  const sendMessage = async (text) => {
    const content = String(text || "").trim()
    if (!content || loading) return

    if (!isAuthenticated) return

    const userMsg = { id: `u-${Date.now()}`, role: "user", content }
    const history = [...messages.filter((m) => m.id !== "welcome"), userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }))

    setMessages((prev) => [...prev.filter((m) => m.id !== "welcome"), userMsg])
    setInput("")
    setLoading(true)
    setStreamingText("")

    const ac = new AbortController()
    abortRef.current = ac

    const payload = {
      messages: history,
      sessionId,
      itineraryId,
      itinerarySnapshot,
    }

    try {
      let data
      const hasHotelShortlist = messages.some((message) => (message.cards || []).some((card) => card.type === "hotel"))
      if (itineraryId && !(isHotelRefinementPrompt(content) && hasHotelShortlist)) {
        try {
          const agentRes = await copilotAPI.agent({ message: content, itineraryId, agentState })
          const agent = agentRes.data?.data
          if (agent?.handled) {
            if (agent.conversation) setAgentState(agent.conversation)
            if (agent.alternatives) setPicked(null)
            else if (agent.selection) setPicked(agent.selection)
            setMessages((prev) => [
              ...prev,
              {
                id: `a-${Date.now()}`,
                role: "assistant",
                content: agent.reply,
                preview: agent.preview?.token ? agent.preview : null,
                alternatives: agent.alternatives || null,
                hotelStays: agent.hotelStays || null,
                candidateSetId: agent.conversation?.candidateSetId || null,
                clarification: agent.clarification || null,
                tool: agent.tool,
                cards: agent.cards || [],
                quickActions: agent.quickActions || [],
                followUps: agent.followUps || [],
                citations: agent.citations || [],
                knowledge: agent.knowledge || null,
              },
            ])
            setLoading(false)
            if (conversationHasHotelWorkspace([{ cards: agent.cards || [] }])) openHotelWorkspace()
            return
          }
        } catch (agentErr) {
          const agentStatus = agentErr?.response?.status
          if (agentStatus === 402 || agentStatus === 403 || agentStatus === 404) throw agentErr
        }
      }
      try {
        data = await copilotStream(payload, {
          signal: ac.signal,
          onToken: (t) => setStreamingText((prev) => prev + t),
        })
      } catch (streamErr) {
        if (streamErr.message === "Cancelled") return
        if (!shouldRetryCopilotStream(streamErr)) throw streamErr
        const res = await copilotAPI.send(payload)
        data = res.data?.data || {}
      }

      if (data.sessionId) setSessionId(data.sessionId)

      const assistantMsg = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: data.reply || streamingText || "Done.",
        planDraft: data.planDraft || null,
        cards: data.cards || [],
        quickActions: data.quickActions || [],
        followUps: data.followUps || [],
        citations: data.citations || [],
        knowledge: data.knowledge || null,
      }

      setStreamingText("")
      setMessages((prev) => [...prev, assistantMsg])
      if (conversationHasHotelWorkspace([assistantMsg])) openHotelWorkspace()

      if (data.itineraryUpdated && data.itinerary) {
        onItineraryUpdated?.(data.itinerary)
        tripContext?.onRefresh?.()
        showSuccess("Itinerary updated")
      }

      const mapCard = (data.cards || []).find((c) => c.type === "map")
      if (mapCard?.data) setMapFocus?.(mapCard.data)
    } catch (err) {
      if (err.message === "Cancelled") return
      const friendly =
        err.message?.includes("Network") || !navigator.onLine
          ? "You're offline. Check your connection and try again."
          : err.message || "Copilot request failed"
      showError(friendly)
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: `Sorry — ${friendly}`,
        },
      ])
    } finally {
      setLoading(false)
      setStreamingText("")
      abortRef.current = null
      inputRef.current?.focus()
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!isAuthenticated) return
    sendMessage(input)
  }

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      if (!isAuthenticated) return
      sendMessage(input)
    }
  }

  const focusComposer = (prefix) => {
    setInput(prefix)
    requestAnimationFrame(() => {
      const field = inputRef.current
      if (!field) return
      field.focus()
      const end = prefix.length
      field.setSelectionRange(end, end)
    })
  }

  const hotelTurns = hotelTurnsFrom(messages)
  const hotelSelection = selectHotelShortlist(hotelTurns, hotelView.pinnedId)
  const hotelCard = hotelSelection.card
  const viewingEarlier = hotelSelection.viewingEarlier
  const priceNotice = historicalPriceNotice(viewingEarlier)

  const messageProps = {
    onSuccess: showSuccess,
    onError: showError,
    onClose,
    onQuickAction: (action) => handleQuickAction(action),
    hideHotelCards: Boolean(hotelCard),
  }

  return (
    <HotelDiscoveryFrame
      className={className}
      hotelCard={hotelCard}
      presentation={workspaceMode === "full" ? "workspace" : "embedded"}
      earlier={viewingEarlier}
      priceNotice={priceNotice}
      resultKey={`${sessionId || ""}:${hotelSelection.id || ""}:${hotelCard?.data?.destination || ""}`}
      onShowLatest={() => setHotelView((current) => reduceHotelView(current, { type: "latest" }))}
      onDiscovery={onDiscovery}
    >
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden" key={panelKey}>
      {isDialog && historyOpen ? (
        <ChatHistoryDrawer
          open
          onClose={() => setHistoryOpen(false)}
          currentSessionId={sessionId}
          onSelectSession={(id) => {
            requestHotelWorkspace(id)
            loadSession(id, { workspace: true })
          }}
          onNewChat={() => {
            startNewCopilotChat(browserSessionStorage())
            resetCopilotThread()
            setPanelKey((k) => k + 1)
          }}
        />
      ) : null}
      {!(isDialog && historyOpen) && (
      <>
      {itinerarySnapshot && !isDialog && (
        <div className="mb-3 rounded-lg border border-primary/15 bg-primary/5 px-3 py-2 text-xs text-foreground">
          Trip context: <strong>{itinerarySnapshot.title}</strong> · {itinerarySnapshot.destination}
        </div>
      )}
      {!isAuthenticated && (
        <div className="mb-4 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-foreground">
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Log in
          </Link>{" "}
          to chat with the travel copilot and save itineraries.
        </div>
      )}


      {showConversation && hotelCard?.data && tripWhenLabel(hotelCard.data) ? (
        <p className="shrink-0 border-b border-border px-3 py-2 text-sm font-medium text-[#0b3b24]">
          <Calendar className="mr-1.5 inline h-4 w-4 text-[#667085]" aria-hidden />
          {tripWhenLabel(hotelCard.data)}
          {hotelCard.data.destination ? ` · ${hotelCard.data.destination}` : ""}
        </p>
      ) : null}

      {showConversation && (
        <div
          className={`min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto px-3 py-3 ${
            isDialog && !hotelCard ? "mb-4 max-h-[min(42vh,360px)]" : ""
          }`}
        >
          {messages.map((msg) => {
            const lastAltId = [...messages].reverse().find((item) => item.alternatives)?.id
            const stayCard = (msg.cards || []).find((card) => card.type === "hotel")
            const stayCount = stayCard?.data?.hotels?.length || 0
            const ownSuggestions = replySuggestions(msg)
            return (
            <div key={msg.id}>
              <ChatMessage message={{ ...msg, ...messageProps }} />
              {stayCard && msg.id !== hotelSelection.id ? (
                <button
                  type="button"
                  onClick={() => setHotelView((current) => reduceHotelView(current, { type: "show", id: msg.id, turns: hotelTurns }))}
                  className="ml-9 mt-2 min-h-10 rounded-full border border-[#14532d]/30 px-3 text-sm font-semibold text-[#14532d]"
                >
                  Show these {stayCount} stays
                </button>
              ) : null}
              {ownSuggestions.length ? (
                <FollowUpChips
                  placement="history"
                  items={ownSuggestions}
                  disabled={!isAuthenticated || loading}
                  active={[...messages].reverse().find((message) => message.role === "user")?.content || ""}
                  onSelect={(q) => sendMessage(q)}
                />
              ) : null}
              {msg.tool ? (
                <details className="ml-9 mt-1 text-xs text-muted-foreground">
                  <summary className="cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    {toolSummary(msg)}
                  </summary>
                  <p className="mt-1">Used {msg.tool}</p>
                </details>
              ) : null}
              {msg.hotelStays?.length ? <HotelStayCard stays={msg.hotelStays} /> : null}
              {msg.alternatives ? (
                <AlternativesCard
                  alternatives={msg.alternatives}
                  selectedPosition={msg.id === lastAltId ? picked?.position ?? null : null}
                  onSelect={(position) => {
                    setPicked({ position, candidateSetId: msg.candidateSetId || null })
                    setAgentState((prev) => ({
                      ...(prev || {}),
                      selectedPosition: position,
                      candidateSetId: msg.candidateSetId || prev?.candidateSetId || null,
                    }))
                  }}
                  onApplied={() => {
                    showSuccess("Itinerary updated")
                    tripContext?.onRefresh?.()
                  }}
                />
              ) : null}
              {msg.clarification?.options?.length ? (
                <div className="ml-9 mt-2 flex flex-wrap gap-2" role="group" aria-label="Clarification">
                  {msg.clarification.options.map((option) => {
                    const prompt = clarificationPrompt(option)
                    if (!prompt) return null
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => sendMessage(prompt)}
                        className="h-9 rounded-full border border-border bg-card px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tp-blue)]"
                      >
                        {option === "hotel" ? "Cheaper hotel" : "Cheaper activity"}
                      </button>
                    )
                  })}
                </div>
              ) : null}
              {msg.preview ? (
                <div className="ml-9">
                  <AiChangePreview
                    preview={msg.preview}
                    onApplied={() => {
                      showSuccess("Itinerary updated")
                      tripContext?.onRefresh?.()
                    }}
                  />
                </div>
              ) : null}
            </div>
            )
          })}
          {loading && alternativeLoadingLabel(messages.at(-1)?.content) ? (
            <p className="ml-9 text-sm text-muted-foreground" role="status" aria-live="polite">{alternativeLoadingLabel(messages.at(-1)?.content)}</p>
          ) : null}
          {loading && streamingText && (
            <div className="flex gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Bot className="h-3.5 w-3.5" />
              </div>
              <div className="tp-assistant-copy max-w-[88%] rounded-2xl rounded-tl-sm border border-border/50 bg-muted/50 px-3.5 py-2.5 text-sm text-foreground">
                {streamingText}
                <span className="inline-block w-1.5 h-4 ml-0.5 bg-primary/60 animate-pulse align-middle" />
              </div>
            </div>
          )}
          {loading && !streamingText && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status" aria-live="polite">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
              Thinking…
            </p>
          )}
          <div ref={bottomRef} />
        </div>
      )}

      {!showConversation && isDialog && (
        <div className="min-h-0 flex-1 overflow-y-auto pb-4">
          <div className="mb-4">
            {!itineraryId ? <BeachHero /> : null}
            <h2 className="font-heading text-[1.85rem] font-semibold leading-[1.15] text-[#0b3b24]">
              Hi {firstName(user?.name)},
              <br />
              let&apos;s plan your next trip
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#667085]">{welcomeNote}</p>
            <div className="mt-4 flex gap-3">
              <button type="button" onClick={() => focusComposer("Travel dates: ")} className="flex h-[76px] w-[76px] flex-col items-center justify-center gap-1 rounded-2xl border border-[#e6e8ee] bg-white text-xs font-semibold text-[#344054] shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]">
                <Calendar className="h-4 w-4 text-[#667085]" aria-hidden />
                Dates
              </button>
              <button type="button" onClick={() => focusComposer("Travelers: ")} className="flex h-[76px] w-[76px] flex-col items-center justify-center gap-1 rounded-2xl border border-[#e6e8ee] bg-white text-xs font-semibold text-[#344054] shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]">
                <Users className="h-4 w-4 text-[#667085]" aria-hidden />
                Travelers
              </button>
            </div>
          </div>
          <HomeComposer
            input={input}
            setInput={setInput}
            inputRef={inputRef}
            onKeyDown={handleKeyDown}
            onSubmit={handleSubmit}
            loading={loading}
            isAuthenticated={isAuthenticated}
            onCancel={cancelStream}
            onTranscript={(text, { autoSubmit }) => {
              setInput(text)
              if (autoSubmit) sendMessage(text)
            }}
          />
          <p className="mb-4 mt-2 text-xs text-[#98a2b3]">Tip: use “@” to mention a place</p>
          <div className="mb-2">
            <p className="mb-2 text-sm font-semibold text-[#0b3b24]">Try asking</p>
            <ul>
              {prompts.map((prompt) => (
                <li key={prompt}>
                  <button
                    type="button"
                    disabled={!isAuthenticated || loading}
                    onClick={() => sendMessage(prompt)}
                    className="flex w-full items-center gap-2 py-2.5 text-left text-sm text-[#1d2939] hover:text-[#14532d] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d] disabled:opacity-50"
                  >
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#14532d]" aria-hidden />
                    <span>{prompt}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {!isDialog && messages.length <= 1 && !loading && (
        <div className="flex flex-wrap gap-2 mb-3 shrink-0">
          {prompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => sendMessage(prompt)}
              disabled={!isAuthenticated}
              className="text-xs rounded-full border border-border bg-card px-3 py-1.5 hover:bg-muted/60 transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {!(isDialog && !showConversation) && (
      <form
        onSubmit={handleSubmit}
        className={`shrink-0 min-w-0 ${hotelCard ? "border-t border-border px-3 pb-3 pt-2" : isDialog ? "" : "border-t border-border pt-3"}`}
      >
        <div
          className={`tp-copilot-search flex items-end gap-2 rounded-2xl border-2 bg-background p-2 shadow-sm transition-shadow focus-within:shadow-md ${
            isDialog ? "border-primary/30 focus-within:border-primary/50" : "border-border"
          }`}
        >
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isDialog ? "Ask anything about your trip..." : "Ask anything…"}
            rows={1}
            disabled={loading}
            className="ui-pill-input flex-1 min-h-[44px] max-h-28 resize-none px-2 py-2.5"
          />
          <VoiceInputButton
            disabled={loading || !isAuthenticated}
            onTranscript={(text, { autoSubmit }) => {
              setInput(text)
              if (autoSubmit) sendMessage(text)
            }}
          />
          {loading ? (
            <button
              type="button"
              onClick={cancelStream}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground hover:bg-muted/80"
              aria-label="Stop"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() || !isAuthenticated}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-40"
              aria-label="Send"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </div>
      </form>
      )}

      {isDialog && showConversation && (
        <p className="mt-3 shrink-0 px-3 pb-3 text-center text-xs text-muted-foreground">
          <Link to="/chat" onClick={onClose} className="text-primary hover:underline inline-flex items-center gap-1">
            Open full chat
            <Send className="h-3 w-3" />
          </Link>
        </p>
      )}
      </>
      )}
    </div>
    </HotelDiscoveryFrame>
  )
}

function HomeComposer({ input, setInput, inputRef, onKeyDown, onSubmit, loading, isAuthenticated, onCancel, onTranscript }) {
  return (
    <form onSubmit={onSubmit} className="shrink-0">
      <div className="tp-copilot-search flex items-center gap-2 rounded-full border border-[#d7e4da] bg-white py-1.5 pl-4 pr-1.5 shadow-sm focus-within:border-[#14532d] focus-within:ring-2 focus-within:ring-[#14532d]/20">
        <textarea
          ref={inputRef}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask anything about your trip..."
          rows={1}
          disabled={loading}
          aria-label="Ask anything about your trip"
          className="max-h-24 min-h-11 flex-1 resize-none border-0 bg-transparent py-2 text-sm leading-5 shadow-none outline-none"
        />
        <VoiceInputButton disabled={loading || !isAuthenticated} onTranscript={onTranscript} />
        {loading ? (
          <button type="button" onClick={onCancel} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eef2f6]" aria-label="Stop">
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim() || !isAuthenticated}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[color:var(--tp-blue)] text-[#062810] disabled:opacity-40"
            aria-label="Send"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </div>
    </form>
  )
}

function BeachHero() {
  return (
    <div className="mb-4 overflow-hidden rounded-2xl">
      <img src="/images/copilot-beach.jpg" alt="" className="h-36 w-full object-cover" />
    </div>
  )
}
