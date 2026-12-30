"use client"

import { useState, useEffect } from "react"
import PreferenceControl from "./nav/PreferenceControl"
import PreferencesDialog from "./nav/PreferencesDialog"
import { Link, useLocation } from "react-router-dom"
import { LogIn, UserPlus, Crown, Menu, X } from "lucide-react"
import { useAuth } from "../context/AuthContext"
import { useI18n } from "../context/I18nContext"
import NotificationBell from "./notifications/NotificationBell"
import NavbarSearch from "./nav/NavbarSearch"
import UserMenu from "./nav/UserMenu"
import ProfileMenuPanel from "./nav/ProfileMenuPanel"
import MobileBottomNav from "./nav/MobileBottomNav"
import FloatingCreateButton from "./nav/FloatingCreateButton"
import PlanWithAiLink, { PLAN_WITH_AI_HREF } from "./nav/PlanWithAiLink"
import ThemeToggle from "./landing/ThemeToggle"
import { CENTER_NAV, SECONDARY_NAV, isNavActive } from "./nav/navConfig"
import { LANDING_GUEST_NAV } from "../utils/landingNav"

const HIDE_SEARCH_PATHS = new Set(["/", "/itineraries", "/chat"])

function NavItem({ item, active, compact = false, onNavigate }) {
  const { t } = useI18n()
  const Icon = item.icon
  const label = item.labelKey ? t(item.labelKey) : item.name
  const inactive = "text-[color:var(--tp-navy)] hover:bg-muted dark:text-foreground"
  const activeCls =
    "text-[color:var(--tp-navy)] font-semibold dark:text-foreground relative after:absolute after:left-3 after:right-3 after:bottom-1 after:h-0.5 after:rounded-full after:bg-primary"
  return (
    <Link
      to={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg text-[0.9375rem] font-semibold whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
        compact ? "px-2.5" : "px-3"
      } ${active ? activeCls : inactive}`}
    >
      {Icon ? <Icon className="h-4 w-4 shrink-0" /> : null}
      <span>{label}</span>
    </Link>
  )
}

const Navbar = () => {
  const location = useLocation()
  const { isAuthenticated } = useAuth()
  const { t } = useI18n()
  const [profileOpen, setProfileOpen] = useState(false)
  const [guestMenuOpen, setGuestMenuOpen] = useState(false)
  const [authMenuOpen, setAuthMenuOpen] = useState(false)
  const [prefsOpen, setPrefsOpen] = useState(false)
  const pathname = location.pathname

  const hideSearch = HIDE_SEARCH_PATHS.has(pathname)
  const isChat = pathname === "/chat"
  const isHome = pathname === "/"
  const isWorkspaceItinerary = /^\/itineraries\/[^/]+$/.test(pathname)

  const restNav = CENTER_NAV

  const closeMenus = () => {
    setProfileOpen(false)
    setGuestMenuOpen(false)
    setAuthMenuOpen(false)
    setPrefsOpen(false)
  }

  useEffect(() => {
    closeMenus()
  }, [pathname])

  if (isChat) return null

  const authLink = "text-[color:var(--tp-navy)] hover:bg-muted dark:text-foreground"
  const authCta = "bg-primary text-primary-foreground hover:bg-[color:var(--tp-blue-hover)] dark:hover:bg-primary/90"

  const premiumClass =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[#ead9c4] bg-[#fbf6ee] px-3.5 text-sm font-semibold text-[#9a6230] hover:bg-[#f6efe4] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:border-accent/40 dark:bg-accent/15 dark:text-accent"
  const menuButtonClass =
    "inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"

  return (
    <>
      <header className={`sticky top-0 z-50 border-b border-border bg-card shadow-sm${isAuthenticated ? "" : " nav-guest"}`}>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="nav-frame">
            <div className="nav-brand">
              <Link
                to="/"
                aria-label="Tripसहायता home"
                className="flex min-h-11 shrink-0 items-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:rounded-xl dark:bg-white dark:px-2 dark:py-1"
                onClick={closeMenus}
              >
                <picture>
                  <source media="(min-width: 1024px)" srcSet="/branding/tripsahayata-lockup.png" />
                  <img
                    src="/branding/tripsahayata-mark.png"
                    alt="Tripसहायता"
                    className="h-10 w-auto lg:h-12"
                  />
                </picture>
              </Link>
            </div>

            <div className="nav-center">
              {isAuthenticated ? (
                <nav className="hidden items-center gap-4 lg:flex" aria-label="Primary">
                  <PlanWithAiLink
                    isActive={isNavActive(pathname, PLAN_WITH_AI_HREF)}
                    onNavigate={closeMenus}
                  />
                  {restNav.map((item) => (
                    <NavItem
                      key={item.href}
                      item={item}
                      active={isNavActive(pathname, item.href)}
                      onNavigate={closeMenus}
                    />
                  ))}
                </nav>
              ) : (
                <nav className="hidden items-center gap-4 lg:flex" aria-label="Primary">
                  <PlanWithAiLink isActive={isNavActive(pathname, PLAN_WITH_AI_HREF)} onNavigate={closeMenus} />
                  {LANDING_GUEST_NAV.map((item) => (
                    <NavItem
                      key={item.href}
                      item={item}
                      active={isNavActive(pathname, item.href)}
                      onNavigate={closeMenus}
                    />
                  ))}
                </nav>
              )}
            </div>

            <div className="nav-tools">
              {isAuthenticated ? (
                <>
                  {!hideSearch ? (
                    <>
                      <div className="nav-search-wide min-w-0 w-full max-w-md">
                        <NavbarSearch className="!max-w-none" />
                      </div>
                      <div className="nav-search-icon">
                        <NavbarSearch compact />
                      </div>
                    </>
                  ) : null}
                  <PreferenceControl
                    open={prefsOpen}
                    onClick={() => {
                      setProfileOpen(false)
                      setPrefsOpen(true)
                    }}
                  />
                  <span className="hidden lg:block h-6 w-px bg-border" aria-hidden />
                  <div className="hidden shrink-0 lg:flex items-center gap-3">
                    <NotificationBell />
                    <UserMenu
                      open={profileOpen}
                      onToggle={() => {
                        setProfileOpen((v) => !v)
                      }}
                      onClose={() => setProfileOpen(false)}
                    />
                  </div>
                  <div className="flex lg:hidden items-center gap-2">
                    <NotificationBell />
                    <PlanWithAiLink
                      compact
                      isActive={isNavActive(pathname, PLAN_WITH_AI_HREF)}
                      onNavigate={closeMenus}
                    />
                    <button
                      type="button"
                      className={menuButtonClass}
                      aria-label={authMenuOpen ? "Close menu" : "Open menu"}
                      aria-expanded={authMenuOpen}
                      onClick={() => {
                        setAuthMenuOpen((v) => !v)
                        setProfileOpen(false)
                      }}
                    >
                      {authMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {!hideSearch ? (
                    <div className="hidden min-w-0 w-full max-w-52 lg:block">
                      <NavbarSearch className="!max-w-none" />
                    </div>
                  ) : null}
                  {pathname !== "/premium" ? (
                    <Link
                      to="/premium"
                      onClick={closeMenus}
                      className={`${premiumClass} hidden shrink-0 lg:inline-flex`}

                      aria-label={t("navigation.upgradePremium")}
                    >
                      <Crown className="h-4 w-4" aria-hidden />
                      <span className="nav-premium-label">{t("navigation.premium")}</span>
                    </Link>
                  ) : null}
                  <PreferenceControl
                    open={prefsOpen}
                    onClick={() => {
                      setGuestMenuOpen(false)
                      setPrefsOpen(true)
                    }}
                  />
                  <ThemeToggle />
                  <div className="hidden lg:flex items-center gap-3">
                    <Link
                      to="/login"
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${authLink}`}
                    >
                      <LogIn className="h-4 w-4" />
                      {t("navigation.signIn")}
                    </Link>
                    <Link
                      to="/signup"
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-4 text-sm font-medium shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${authCta}`}
                    >
                      <UserPlus className="h-4 w-4" />
                      {t("navigation.getStarted")}
                    </Link>
                  </div>
                  <button
                    type="button"
                    className={`nav-guest-compact lg:hidden ${menuButtonClass}`}
                    aria-label={guestMenuOpen ? "Close menu" : "Open menu"}
                    aria-expanded={guestMenuOpen}
                    onClick={() => setGuestMenuOpen((v) => !v)}
                  >
                    {guestMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {authMenuOpen && isAuthenticated ? (
          <div className="lg:hidden border-t border-border bg-card">
            <nav className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-3" aria-label="Mobile">
              {!hideSearch ? <NavbarSearch className="mb-2 !max-w-none" /> : null}
              <PlanWithAiLink isActive={isNavActive(pathname, PLAN_WITH_AI_HREF)} onNavigate={closeMenus} className="self-start" />
              {restNav.map((item) => (
                <NavItem
                  key={item.href}
                  item={item}
                  active={isNavActive(pathname, item.href)}
                  onNavigate={closeMenus}
                />
              ))}
              {SECONDARY_NAV.map((item) => (
                <NavItem
                  key={item.href}
                  item={item}
                  active={isNavActive(pathname, item.href)}
                  onNavigate={closeMenus}
                />
              ))}
              <div className="mt-2 border-t border-border pt-2">
                <PreferenceControl
                  menu
                  open={prefsOpen}
                  onClick={() => {
                    setAuthMenuOpen(false)
                    setPrefsOpen(true)
                  }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setAuthMenuOpen(false)
                  setProfileOpen(true)
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-foreground hover:bg-muted"
              >
                {t("navigation.profile")}
              </button>
            </nav>
          </div>
        ) : null}

        {guestMenuOpen && !isAuthenticated ? (
          <div className="nav-guest-drawer lg:hidden border-t border-border bg-card">
            <nav className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-3" aria-label="Mobile">
              {!hideSearch ? <NavbarSearch className="mb-2 !max-w-none" /> : null}
              <PlanWithAiLink isActive={isNavActive(pathname, PLAN_WITH_AI_HREF)} onNavigate={closeMenus} className="mt-1 self-start" />
              {LANDING_GUEST_NAV.map((item) => (
                <Link
                  key={item.href}
                  to={item.href}
                  onClick={closeMenus}
                  className="inline-flex min-h-11 items-center rounded-lg px-3 text-[0.9375rem] font-medium text-foreground hover:bg-muted"
                >
                  {item.labelKey ? t(item.labelKey) : item.name}
                </Link>
              ))}
              {!isHome
                ? SECONDARY_NAV.map((item) => (
                    <Link
                      key={item.href}
                      to={item.href}
                      onClick={closeMenus}
                      className="inline-flex min-h-11 items-center rounded-lg px-3 text-[0.9375rem] font-medium text-foreground hover:bg-muted"
                    >
                      {item.labelKey ? t(item.labelKey) : item.name}
                    </Link>
                  ))
                : null}
              {pathname !== "/premium" ? (
                <Link to="/premium" onClick={closeMenus} className={`${premiumClass} mt-1 self-start`}>
                  <Crown className="h-4 w-4" aria-hidden />
                  {t("navigation.upgradePremium")}
                </Link>
              ) : null}
              <div className="mt-2 border-t border-border pt-2">
                <PreferenceControl
                  menu
                  open={prefsOpen}
                  onClick={() => {
                    setGuestMenuOpen(false)
                    setPrefsOpen(true)
                  }}
                />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border pt-3">
                <Link
                  to="/login"
                  onClick={closeMenus}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted"
                >
                  {t("navigation.signIn")}
                </Link>
                <Link
                  to="/signup"
                  onClick={closeMenus}
                  className={`inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm font-semibold ${authCta}`}
                >
                  {t("navigation.getStarted")}
                </Link>
              </div>
            </nav>
          </div>
        ) : null}
      </header>

      <MobileBottomNav
        isAuthenticated={isAuthenticated}
        onProfileOpen={() => setProfileOpen((v) => !v)}
        profileOpen={profileOpen}
        hidden={isWorkspaceItinerary}
      />

      {isAuthenticated ? <FloatingCreateButton /> : null}

      <PreferencesDialog open={prefsOpen} onClose={() => setPrefsOpen(false)} />

      {profileOpen && isAuthenticated ? (
        <div className="lg:hidden fixed inset-0 z-[60]" onClick={() => setProfileOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div
            className="absolute bottom-16 inset-x-0 rounded-t-2xl border-t border-border bg-card p-4 pb-6 max-h-[70vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Profile menu"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted" />
            <ProfileMenuPanel onClose={() => setProfileOpen(false)} />
          </div>
        </div>
      ) : null}
    </>
  )
}

export default Navbar
