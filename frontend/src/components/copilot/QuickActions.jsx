"use client"

import { followUpMessage } from "../../utils/copilotActions"

export default function QuickActionsBar({ actions, onAction }) {
  if (!actions?.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {actions.map((a) => (
        <button
          key={a.id + a.label}
          type="button"
          onClick={() => onAction?.(a)}
          className="inline-flex min-h-10 items-center rounded-full border border-primary/25 bg-primary/5 px-3 text-sm font-medium text-primary hover:bg-primary/10"
        >
          {a.label}
        </button>
      ))}
    </div>
  )
}

export function FollowUpChips({ items, onSelect, disabled, active = "", placement = "dock" }) {
  if (!items?.length) return null
  const inHistory = placement === "history"
  return (
    <div className={inHistory ? "ml-9 mt-2 min-w-0 max-w-full" : "shrink-0 min-w-0 border-t border-border px-3 py-2"}>
      <p className={`mb-1.5 font-semibold text-muted-foreground ${inHistory ? "text-xs" : "text-xs uppercase tracking-wide"}`}>
        {inHistory ? "Suggestions from this reply" : "Suggestions"}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => {
          const prompt = followUpMessage(item)
          if (!prompt) return null
          const pressed = String(active || "").trim().toLowerCase() === prompt.toLowerCase()
          return (
            <button
              key={prompt}
              type="button"
              disabled={disabled}
              aria-pressed={pressed}
              onClick={() => onSelect?.(prompt)}
              className="tp-ai-chip max-w-full break-words text-left [overflow-wrap:anywhere]"
            >
              {inHistory ? `+ ${prompt}` : prompt}
            </button>
          )
        })}
      </div>
    </div>
  )
}
