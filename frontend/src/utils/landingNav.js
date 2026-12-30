import { Compass, List, Ticket } from "lucide-react"

/** Shared login-guard helpers for public marketing CTAs. */

export const GUARD_MESSAGE = "Please login to access this feature"

export function guardLogin(pathname, search = "") {
  return {
    pathname: "/login",
    state: {
      from: { pathname, search },
      message: GUARD_MESSAGE,
    },
  }
}

/** Guest marketing links shown on the landing hero navbar. */
export const LANDING_GUEST_NAV = [
  { name: "Trips", labelKey: "navigation.trips", href: "/itineraries", icon: List },
  { name: "Bookings", labelKey: "navigation.bookings", href: "/bookings", icon: Ticket },
  { name: "Discover", labelKey: "navigation.discover", href: "/discover", icon: Compass },
]
