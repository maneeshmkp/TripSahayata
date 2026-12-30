"use client"

import { Link } from "react-router-dom"
import { MessageCircle, Sparkles } from "lucide-react"
import { useI18n } from "../../context/I18nContext"

export const PLAN_WITH_AI_HREF = "/ai-itinerary"

function PlanWithAiIcon({ className = "h-4 w-4" }) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} aria-hidden>
      <MessageCircle className="h-full w-full" strokeWidth={2} />
      <Sparkles className="absolute -top-0.5 -right-1 h-2.5 w-2.5" strokeWidth={2.5} />
    </span>
  )
}

export default function PlanWithAiLink({ isActive, onNavigate, compact = false, className = "" }) {
  const { t } = useI18n()
  const label = t("navigation.planWithAi")
  return (
    <Link
      to={PLAN_WITH_AI_HREF}
      onClick={onNavigate}
      aria-current={isActive ? "page" : undefined}
      aria-label={label}
      className={`nav-plan-with-ai focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2 ${
        compact ? "!h-11 !w-11 !px-0" : ""
      } ${isActive ? "nav-plan-with-ai-active" : ""} ${className}`}
    >
      <PlanWithAiIcon />
      <span className={compact ? "sr-only" : ""}>{label}</span>
    </Link>
  )
}
