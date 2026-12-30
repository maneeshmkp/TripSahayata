"use client"

import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { Bookmark, CalendarClock, List, Menu, MessageCircle, Plus, Settings, Sparkles, X } from "lucide-react"
import { useAskAi } from "../../context/AskAiContext"
import { startNewCopilotChat } from "../../utils/copilotConversation"
import TravelChatPanel from "./TravelChatPanel"

const itemClass =
  "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-[#0b3b24] hover:bg-[#eef7f0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]"

/** Travel Copilot panel. Navigation is a drawer, so the conversation keeps the full width. */
export default function CopilotDock({ onClose, onDiscovery, className = "" }) {
  const { seedMessage, tripContext, closeAskAi, resetCopilotThread, workspaceMode } = useAskAi()
  const [historyTick, setHistoryTick] = useState(0)
  const [chatKey, setChatKey] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [discovery, setDiscovery] = useState(false)
  const menuRef = useRef(null)
  const close = onClose || closeAskAi

  useEffect(() => {
    if (!menuOpen) return undefined
    const frame = window.requestAnimationFrame(() => {
      menuRef.current?.querySelector("button, a")?.focus()
    })
    const onKey = (event) => {
      if (event.key !== "Escape") return
      event.stopPropagation()
      event.stopImmediatePropagation()
      setMenuOpen(false)
    }
    window.addEventListener("keydown", onKey, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [menuOpen])

  function closeMenu() {
    setMenuOpen(false)
  }

  return (
    <div className={`relative flex h-full min-h-0 overflow-hidden bg-white ${className}`}>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-1 border-b border-[#eef0f3] px-2 py-2">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#0b3b24] hover:bg-[#f3f1ea] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]"
            aria-label={menuOpen ? "Close Copilot menu" : "Open Copilot menu"}
            aria-expanded={menuOpen}
            aria-controls="copilot-menu"
          >
            <Menu className="h-5 w-5" aria-hidden />
          </button>
          <div className="min-w-0 flex-1">
            <h2 id="ask-ai-title" className="flex items-center gap-2 truncate font-heading text-base font-semibold text-[#0b3b24]">
              <Sparkles className="h-4 w-4 shrink-0 text-[#14532d]" aria-hidden />
              Travel Copilot
            </h2>
            <p className="pl-6 text-xs text-[#667085]">Powered by AI</p>
          </div>
          <button
            type="button"
            onClick={close}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#667085] hover:bg-[#f3f1ea] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14532d]"
            aria-label="Close Travel Copilot"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className={`min-h-0 min-w-0 flex-1 ${discovery || workspaceMode === "full" ? "overflow-hidden" : "overflow-y-auto px-4 pb-4"}`}>
          <TravelChatPanel
            key={`${chatKey}-${seedMessage}-${tripContext?.itineraryId || "general"}`}
            variant="dialog"
            initialMessage={seedMessage}
            onClose={close}
            itineraryId={tripContext?.itineraryId}
            itinerarySnapshot={tripContext?.snapshot}
            onItineraryUpdated={tripContext?.onRefresh}
            historyTick={historyTick}
            className="h-full"
            onDiscovery={(active) => {
              setDiscovery(Boolean(active))
              onDiscovery?.(Boolean(active))
            }}
          />
        </div>
      </div>

      <button
        type="button"
        className={`absolute inset-0 z-20 bg-[#0b3b24]/20 motion-safe:transition-opacity motion-safe:duration-200 motion-reduce:transition-none ${
          menuOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        aria-label="Close Copilot menu"
        aria-hidden={!menuOpen}
        tabIndex={menuOpen ? 0 : -1}
        onClick={closeMenu}
      />
      <nav
        id="copilot-menu"
        ref={menuRef}
        aria-label="Copilot"
        aria-hidden={!menuOpen}
        inert={menuOpen ? undefined : ""}
        className={`absolute inset-y-0 left-0 z-30 flex w-[240px] max-w-[85%] flex-col bg-[#fbfaf7] px-3 py-4 shadow-[8px_0_24px_rgba(11,59,36,0.08)] motion-safe:transition-transform motion-safe:duration-200 motion-reduce:transition-none ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <p className="px-3 pb-2 font-heading text-base font-semibold text-[#0b3b24]">Travel Copilot</p>
        <button
          type="button"
          onClick={() => {
            let storage = null
            try {
              storage = typeof sessionStorage === "undefined" ? null : sessionStorage
            } catch {
              storage = null
            }
            startNewCopilotChat(storage)
            resetCopilotThread()
            setChatKey((value) => value + 1)
            closeMenu()
          }}
          className={`${itemClass} text-[#14532d]`}
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden />
          New chat
        </button>
        <div className="my-2 border-t border-[#ece7df]" />
        <button type="button" onClick={closeMenu} className={itemClass} aria-current="page">
          <MessageCircle className="h-4 w-4 shrink-0 text-[#14532d]" aria-hidden />
          Chat
        </button>
        <Link to="/itineraries" onClick={closeAskAi} className={itemClass}>
          <List className="h-4 w-4 shrink-0 text-[#667085]" aria-hidden />
          My Trips
        </Link>
        <button
          type="button"
          onClick={() => {
            setHistoryTick((value) => value + 1)
            closeMenu()
          }}
          className={itemClass}
        >
          <CalendarClock className="h-4 w-4 shrink-0 text-[#667085]" aria-hidden />
          Recent
        </button>
        <Link to="/profile#saved" onClick={closeAskAi} className={itemClass}>
          <Bookmark className="h-4 w-4 shrink-0 text-[#667085]" aria-hidden />
          Saved
        </Link>
        <Link to="/profile#preferences" onClick={closeAskAi} className={itemClass}>
          <Settings className="h-4 w-4 shrink-0 text-[#667085]" aria-hidden />
          Settings
        </Link>
      </nav>
    </div>
  )
}
