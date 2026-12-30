"use client"

import { Sparkles, X } from "lucide-react"

/** Persistent Travel Copilot launcher. High-contrast navy, not a pale icon button. */
export default function FloatingAiButton({ open = false, onClick, className = "" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-controls="ask-ai-title"
      aria-label={open ? "Close Travel Copilot" : "Open Travel Copilot"}
      className={`fixed z-40 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[color:var(--tp-blue)] px-4 text-sm font-semibold text-[#062810] shadow-[0_12px_32px_rgba(0,234,91,0.35)] hover:bg-[color:var(--tp-blue-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#067a32] focus-visible:ring-offset-2 active:bg-[color:var(--tp-blue-hover)] motion-safe:transition motion-reduce:transition-none motion-reduce:active:scale-100 ${
        open ? "z-[210] h-11 w-11 px-0" : ""
      } ${className}`}
    >
      {open ? <X className="h-5 w-5" aria-hidden /> : <Sparkles className="h-5 w-5" aria-hidden />}
      <span className={open ? "sr-only" : "hidden lg:inline"}>
        {open ? "Close" : "Travel Copilot"}
      </span>
    </button>
  )
}
