"use client"

import { NavLink, useLocation } from "react-router-dom"
import { LogOut } from "lucide-react"
import { useAuth } from "../../context/AuthContext"
import { useI18n } from "../../context/I18nContext"
import { PROFILE_MENU, profileMenuCurrent } from "./navConfig"
import UserAvatar from "./UserAvatar"
import ThemeToggle from "../landing/ThemeToggle"
import { canAccessStaffAdminPortal, isSuperAdmin } from "../../utils/rbac"

/** Authenticated profile dropdown / mobile sheet — driven by PROFILE_MENU in navConfig. */
export default function ProfileMenuPanel({ onClose, className = "" }) {
  const { user, logout } = useAuth()
  const { t } = useI18n()
  const { pathname, hash } = useLocation()

  return (
    <div className={className} data-profile-menu="true">
      <div className="mb-1 flex items-center gap-3 border-b border-border px-1 py-2">
        <UserAvatar user={user} className="h-10 w-10 shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{user?.name || "Traveler"}</p>
          {user?.email ? <p className="truncate text-xs text-muted-foreground">{user.email}</p> : null}
        </div>
      </div>

      {PROFILE_MENU.map((item, idx) => {
        if (item.type === "divider") {
          return <div key={`div-${idx}`} className="my-1 border-t border-border" role="separator" />
        }
        if (item.type === "label") {
          return (
            <p key={`label-${item.name}`} className="px-2 pb-1 pt-2 text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {item.labelKey ? t(item.labelKey) : item.name}
            </p>
          )
        }
        if (item.staffAdminOnly && !canAccessStaffAdminPortal(user)) return null
        if (item.superAdminOnly && !isSuperAdmin(user)) return null
        if (item.adminOnly && !canAccessStaffAdminPortal(user) && !isSuperAdmin(user)) return null
        const Icon = item.icon
        return (
          <NavLink
            key={`${item.href}:${item.name}`}
            to={item.href}
            role="menuitem"
            aria-current={profileMenuCurrent(pathname, hash, item.href) ? "page" : undefined}
            onClick={onClose}
            className="flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-sm text-foreground hover:bg-muted focus:outline-none focus-visible:bg-muted"
          >
            {Icon ? <Icon className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden /> : null}
            {item.labelKey ? t(item.labelKey) : item.name}
          </NavLink>
        )
      })}

      <div className="my-1 border-t border-border" role="separator" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose()
          logout()
        }}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-sm text-red-600 hover:bg-red-50 focus:outline-none focus-visible:bg-red-50 dark:hover:bg-red-950/30"
      >
        <LogOut className="h-4 w-4 shrink-0" />
        {t("navigation.logOut")}
      </button>
    </div>
  )
}
