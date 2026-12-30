"use client"

import { Link, useLocation } from "react-router-dom"
import { MOBILE_BOTTOM_NAV, MOBILE_BOTTOM_NAV_GUEST, isNavActive } from "./navConfig"
import { useI18n } from "../../context/I18nContext"

const ITEM =
  "relative flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"

export default function MobileBottomNav({ isAuthenticated, onProfileOpen, profileOpen = false, hidden = false }) {
  const location = useLocation()
  const { t } = useI18n()
  if (hidden) return null
  const items = isAuthenticated ? MOBILE_BOTTOM_NAV : MOBILE_BOTTOM_NAV_GUEST

  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_3px_rgba(11,59,36,0.05)]"
      aria-label="Mobile navigation"
    >
      <div className={`grid ${items.length === 4 ? "grid-cols-4" : "grid-cols-5"}`}>
        {items.map((item) => {
          const Icon = item.icon
          const isProfile = item.href === "__profile__"
          const active = isProfile ? profileOpen : isNavActive(location.pathname, item.href)
          const tone = active ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
          const indicator = active ? (
            <span className="absolute top-0 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-full bg-primary" aria-hidden />
          ) : null

          if (isProfile) {
            return (
              <button
                key={item.name}
                type="button"
                onClick={onProfileOpen}
                className={`${ITEM} ${tone}`}
                aria-label="Open profile menu"
                aria-expanded={profileOpen}
                aria-haspopup="dialog"
              >
                {indicator}
                <Icon className="h-5 w-5" aria-hidden />
                {item.labelKey ? t(item.labelKey) : item.name}
              </button>
            )
          }

          return (
            <Link
              key={item.href}
              to={item.href}
              aria-current={active ? "page" : undefined}
              className={`${ITEM} ${tone}`}
            >
              {indicator}
              <span className={`inline-flex h-7 w-12 items-center justify-center rounded-full ${active ? "bg-primary/10" : ""}`}>
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <span className="-mt-0.5">{item.labelKey ? t(item.labelKey) : item.name}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
