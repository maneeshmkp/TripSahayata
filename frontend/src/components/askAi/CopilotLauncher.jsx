"use client"

import { useLocation } from "react-router-dom"
import { useAskAi } from "../../context/AskAiContext"
import { useAuth } from "../../context/AuthContext"
import FloatingAiButton from "../workspace/FloatingAiButton"
import { createActionSide } from "../nav/navConfig"

const HIDDEN = new Set(["/login", "/signup", "/forgot-password", "/chat"])

/** Global launcher. Stays above Create trip when both sit on the right. */
export default function CopilotLauncher() {
  const { pathname } = useLocation()
  const { isAuthenticated } = useAuth()
  const { open, closeAskAi, openCopilot, profileDock, setProfileDock } = useAskAi()

  if (HIDDEN.has(pathname) || pathname.startsWith("/reset-password") || pathname.startsWith("/admin") || open) {
    return null
  }

  const side = createActionSide(pathname, isAuthenticated)
  const onProfile = pathname === "/profile"
  const position = `${
    side === "right"
      ? "bottom-36 right-4 md:bottom-24 md:right-6"
      : "bottom-24 right-4 md:bottom-6 md:right-6"
  } ${onProfile && profileDock ? "xl:hidden" : ""}`

  return (
    <FloatingAiButton
      open={open}
      className={position}
      onClick={() => {
        if (onProfile && window.matchMedia("(min-width: 1280px)").matches) {
          setProfileDock(true)
          return
        }
        if (open) closeAskAi()
        else openCopilot("")
      }}
    />
  )
}
