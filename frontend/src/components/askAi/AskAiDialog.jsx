"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useLocation } from "react-router-dom"
import { useAskAi } from "../../context/AskAiContext"
import { copilotWorkspaceHost } from "../../utils/hotelDiscoveryView"
import CopilotDock from "./CopilotDock"

export default function AskAiDialog() {
  const { open, closeAskAi, profileDock, copilotThread, workspaceMode } = useAskAi()
  const { pathname } = useLocation()
  const [wide, setWide] = useState(false)
  const workspace = copilotWorkspaceHost({
    pathname,
    viewportWide: wide,
    profileDock,
    open,
    workspaceMode,
    messages: copilotThread.messages,
  })
  const fullPage = workspace.fullPage
  const visible = open || fullPage

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1280px)")
    const apply = () => setWide(media.matches)
    apply()
    media.addEventListener("change", apply)
    return () => media.removeEventListener("change", apply)
  }, [])

  useEffect(() => {
    if (!visible) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const onKey = (event) => {
      if (event.key === "Escape") closeAskAi()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener("keydown", onKey)
    }
  }, [visible, closeAskAi])

  if (typeof document === "undefined") return null
  if (workspace.host === "profile-dock") return null

  return createPortal(
    <div
      className={`fixed inset-0 z-[200] motion-safe:transition-opacity motion-reduce:transition-none ${
        visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
      }`}
      aria-hidden={!visible}
    >
      <button type="button" className="absolute inset-0 bg-black/40 sm:bg-black/25" aria-label="Close assistant" onClick={closeAskAi} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-ai-title"
        className={`absolute flex flex-col overflow-hidden bg-white motion-safe:transition-transform motion-safe:duration-300 motion-reduce:transition-none ${
          fullPage
            ? "inset-0 h-[100dvh] w-full"
            : `top-0 right-0 h-full w-full shadow-2xl sm:w-[440px] ${visible ? "translate-x-0" : "translate-x-full"}`
        }`}
      >
        {visible ? <CopilotDock onClose={closeAskAi} /> : null}
      </div>
    </div>,
    document.body,
  )
}
