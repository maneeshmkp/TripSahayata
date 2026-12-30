import {
  Bookmark,
  List,
  Sparkles,
  Ticket,
  BarChart3,
  Compass,
  FolderLock,
  BookOpen,
  Settings,
  Calendar,
  Home,
  User,
  Activity,
  Crown,
  Bell,
  Shield,
  MapPin,
} from "lucide-react"

/** Primary destinations. Analytics lives in the profile account center. */
export const CENTER_NAV = [
  { name: "Trips", labelKey: "navigation.trips", href: "/itineraries", icon: List },
  { name: "Bookings", labelKey: "navigation.bookings", href: "/bookings", icon: Ticket },
  { name: "Discover", labelKey: "navigation.discover", href: "/discover", icon: Compass },
]

/** Primary planning CTA — visually separate from center links. */
export const AI_NAV_ITEM = { name: "Plan with AI", labelKey: "navigation.planWithAi", href: "/ai-itinerary", icon: Sparkles }

/** Full primary list (tablet More menus / legacy). */
export const PRIMARY_NAV = [
  { name: "Plan with AI", labelKey: "navigation.planWithAi", href: "/ai-itinerary", icon: Sparkles },
  { name: "Trips", labelKey: "navigation.trips", href: "/itineraries", icon: List },
  { name: "Bookings", labelKey: "navigation.bookings", href: "/bookings", icon: Ticket },
  { name: "Discover", labelKey: "navigation.discover", href: "/discover", icon: Compass },
]

export const SECONDARY_NAV = [{ name: "Travel Blog", labelKey: "navigation.travelBlog", href: "/blogs", icon: BookOpen }]

export const MOBILE_BOTTOM_NAV = [
  { name: "Trips", labelKey: "navigation.trips", href: "/itineraries", icon: List },
  { name: "AI", labelKey: "navigation.ai", href: "/ai-itinerary", icon: Sparkles },
  { name: "Bookings", labelKey: "navigation.bookings", href: "/bookings", icon: Ticket },
  { name: "Discover", labelKey: "navigation.discover", href: "/discover", icon: Compass },
  { name: "Profile", labelKey: "navigation.profile", href: "__profile__", icon: User },
]

export const MOBILE_BOTTOM_NAV_GUEST = [
  { name: "Home", labelKey: "navigation.home", href: "/", icon: Home },
  { name: "Blog", labelKey: "navigation.blog", href: "/blogs", icon: BookOpen },
  { name: "Login", labelKey: "navigation.login", href: "/login", icon: User },
  { name: "Sign up", labelKey: "navigation.signup", href: "/signup", icon: Sparkles },
]

export const PROFILE_RAIL = [
  { name: "Profile", labelKey: "navigation.profile", href: "/profile", icon: User },
  { name: "Travel Analytics", labelKey: "navigation.travelAnalytics", href: "/analytics", icon: BarChart3 },
  { name: "My Trips", labelKey: "navigation.myTrips", href: "/itineraries", icon: List },
  { name: "Saved trips", labelKey: "navigation.savedTrips", href: "/saved", icon: Bookmark },
  { name: "Bookings", labelKey: "navigation.bookings", href: "/bookings", icon: Ticket },
  { name: "Saved Places", labelKey: "navigation.savedPlaces", href: "/profile#saved", icon: MapPin },
  { name: "Documents", labelKey: "navigation.documents", href: "/documents", icon: FolderLock },
  { name: "Preferences", labelKey: "navigation.preferences", href: "/profile#preferences", icon: Settings },
  { name: "Account & Security", labelKey: "navigation.accountSecurity", href: "/profile#security", icon: Shield },
  { name: "Notifications", labelKey: "navigation.notifications", href: "/notifications", icon: Bell },
]

export const PROFILE_MENU = [
  ...PROFILE_RAIL,
  { type: "divider" },
  { name: "Calendar sync", labelKey: "navigation.calendarSync", href: "/calendar-settings", icon: Calendar },
  { name: "Offline settings", labelKey: "navigation.offlineSettings", href: "/offline-settings", icon: Settings },
  { type: "theme", name: "Theme", labelKey: "navigation.theme" },
  { name: "Premium", labelKey: "navigation.premium", href: "/premium", icon: Crown },
  { type: "divider" },
  { name: "Admin Portal", href: "/admin", icon: Activity, staffAdminOnly: true },
  { name: "Super Admin", href: "/super-admin", icon: Activity, superAdminOnly: true },
]

export function isNavActive(pathname, href) {
  if (!href || href === "__profile__") return false
  if (href === "/") return pathname === "/"
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** Whether a profile-menu href is the current page. Hash links stay distinct from /profile. */
export function profileMenuCurrent(pathname, hash, href) {
  const [path, fragment = ""] = String(href || "").split("#")
  if (pathname !== path) return false
  if (fragment) return hash === `#${fragment}`
  if (path === "/profile" && (hash === "#saved" || hash === "#preferences" || hash === "#security")) return false
  return true
}

export function userInitials(user) {
  const name = user?.name?.trim()
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    if (parts.length === 1) return name.slice(0, 2).toUpperCase()
  }
  const email = user?.email?.trim()
  if (email) return email.slice(0, 2).toUpperCase()
  return "U"
}

const CREATE_ACTION_HIDDEN = new Set([
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/premium",
  "/chat",
  "/create",
  "/ai-itinerary",
])

/** Where the create/add floating action sits, so Copilot can stack clear of it. */
export function createActionSide(pathname, isAuthenticated) {
  if (!isAuthenticated) return null
  if (
    CREATE_ACTION_HIDDEN.has(pathname) ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/admin")
  ) {
    return null
  }
  if (/^\/itineraries\/[^/]+$/.test(pathname)) return "left"
  return "right"
}
