"use client"

import { Link, useLocation } from "react-router-dom"
import { Plus, Ticket } from "lucide-react"
import { useAuth } from "../../context/AuthContext"
import { useAskAi } from "../../context/AskAiContext"

/**
 * Contextual quick action — not a generic global FAB on every page.
 */
const HIDDEN = new Set([
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/premium",
  "/chat",
  "/create",
  "/ai-itinerary",
])

export default function FloatingCreateButton() {
  const { isAuthenticated } = useAuth()
  const { profileDock } = useAskAi()
  const location = useLocation()
  const pathname = location.pathname

  if (!isAuthenticated) return null
  if (HIDDEN.has(pathname) || pathname.startsWith("/reset-password") || pathname.startsWith("/admin")) {
    return null
  }

  const onItineraryDetail = /^\/itineraries\/[^/]+$/.test(pathname)
  const onBookings = pathname.startsWith("/bookings")

  const config = onBookings
    ? { to: "/bookings?add=1", label: "Add a booking manually", icon: Ticket }
    : { to: "/create", label: "Create trip", icon: Plus }

  const Icon = config.icon

  return (
    <Link
      to={config.to}
      className={`fixed z-40 inline-flex items-center justify-center gap-2 rounded-full bg-[color:var(--tp-blue)] text-[#062810] shadow-[var(--tp-shadow-elevated)] hover:bg-[color:var(--tp-blue-hover)] active:scale-95 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#067a32] focus-visible:ring-offset-2 ${
        onItineraryDetail
          ? "bottom-24 left-4 h-12 w-12 md:bottom-6 md:left-6"
          : `bottom-20 right-4 h-12 px-4 md:bottom-6 md:right-6 md:h-12 ${pathname === "/profile" && profileDock ? "xl:right-[424px]" : ""}`
      }`}
      aria-label={config.label}
      title={config.label}
    >
      <Icon className="h-5 w-5" strokeWidth={2.5} aria-hidden />
      {!onItineraryDetail ? (
        <span className="hidden sm:inline text-sm font-semibold pr-1">{config.label}</span>
      ) : (
        <span className="sr-only">{config.label}</span>
      )}
    </Link>
  )
}
