"use client"

import { AlertTriangle, CloudOff } from "lucide-react"
import { tpButtonClass } from "./buttonStyles"

/**
 * Error or partial-failure block. `partial` renders a quieter inline notice
 * for when some sections loaded and one did not.
 */
export default function ErrorState({
  title = "Something didn't load",
  message,
  onRetry,
  retryLabel = "Try again",
  partial = false,
  className = "",
}) {
  if (partial) {
    return (
      <div
        role="status"
        className={`flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-foreground ${className}`}
      >
        <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{title}</p>
          {message ? <p className="mt-0.5 text-muted-foreground">{message}</p> : null}
        </div>
        {onRetry ? (
          <button type="button" onClick={onRetry} className="shrink-0 min-h-11 px-2 font-semibold text-primary hover:underline">
            {retryLabel}
          </button>
        ) : null}
      </div>
    )
  }
  return (
    <div role="alert" className={`tp-card flex flex-col items-center px-6 py-10 text-center ${className}`}>
      <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-destructive">
        <AlertTriangle className="h-6 w-6" aria-hidden />
      </span>
      <h2 className="tp-h3">{title}</h2>
      {message ? <p className="mt-2 max-w-md text-[0.9375rem] text-muted-foreground">{message}</p> : null}
      {onRetry ? (
        <button type="button" onClick={onRetry} className={tpButtonClass({ variant: "secondary", className: "mt-5" })}>
          {retryLabel}
        </button>
      ) : null}
    </div>
  )
}
