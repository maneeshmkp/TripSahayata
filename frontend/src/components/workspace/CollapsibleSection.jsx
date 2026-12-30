"use client"

import { useState } from "react"
import { ChevronDown, Maximize2, X } from "lucide-react"

/**
 * Progressive-disclosure wrapper for heavy modules.
 * - Collapsed by default (optional) to avoid rendering everything at once.
 * - Supports an optional fullscreen overlay for focused work.
 *
 * When `defaultOpen` is false the children are not mounted until the user
 * expands the section — a lightweight lazy-mount that keeps tabs fast.
 */
export default function CollapsibleSection({
  title,
  description,
  icon: Icon,
  defaultOpen = true,
  allowFullscreen = true,
  badge = null,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [fullscreen, setFullscreen] = useState(false)

  const Header = (
    <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="-m-1 flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={open}
      >
        {Icon ? (
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="h-4 w-4" aria-hidden />
          </span>
        ) : null}
        <span className="min-w-0">
          <span className="block truncate text-base font-semibold text-foreground sm:text-[1.0625rem]">{title}</span>
          {description ? <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span> : null}
        </span>
        {badge}
        <ChevronDown
          className={`ml-auto h-5 w-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {allowFullscreen && open ? (
        <button
          type="button"
          onClick={() => setFullscreen(true)}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          title="Open fullscreen"
          aria-label="Open fullscreen"
        >
          <Maximize2 className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  )

  return (
    <>
      <section className="tp-card p-4 sm:p-5">
        {Header}
        <div
          className={`grid transition-all duration-300 ease-out ${
            open ? "grid-rows-[1fr] opacity-100 mt-4" : "grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="overflow-hidden min-h-0">{open ? children : null}</div>
        </div>
      </section>

      {fullscreen ? (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-background" role="dialog" aria-modal="true" aria-label={title}>
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
            <div className="flex items-center gap-2 min-w-0">
              {Icon ? <Icon className="h-5 w-5 text-primary shrink-0" aria-hidden /> : null}
              <span className="truncate text-lg font-semibold">{title}</span>
            </div>
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted"
            >
              <X className="h-4 w-4" />
              Close
            </button>
          </div>
          <div className="max-w-5xl mx-auto px-4 py-6">{children}</div>
        </div>
      ) : null}
    </>
  )
}
