"use client"

import TpButton from "./TpButton"
import { tpButtonClass } from "./buttonStyles"

export default function EmptyTravelState({
  icon: Icon,
  title,
  description,
  actionTo,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  secondaryTo,
  compact = false,
  className = "",
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card text-center ${
        compact ? "px-5 py-8" : "px-6 py-14"
      } ${className}`}
    >
      {Icon ? (
        <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-info-soft text-secondary">
          <Icon className="h-6 w-6" aria-hidden />
        </span>
      ) : null}
      <h2 className="tp-h3">{title}</h2>
      {description ? <p className="mt-2 max-w-md text-[0.9375rem] leading-relaxed text-muted-foreground">{description}</p> : null}
      {(actionLabel && (actionTo || onAction)) || secondaryLabel ? (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {actionLabel && actionTo ? <TpButton to={actionTo}>{actionLabel}</TpButton> : null}
          {actionLabel && !actionTo && onAction ? (
            <button type="button" onClick={onAction} className={tpButtonClass()}>
              {actionLabel}
            </button>
          ) : null}
          {secondaryLabel && secondaryTo ? (
            <TpButton to={secondaryTo} variant="secondary">
              {secondaryLabel}
            </TpButton>
          ) : null}
          {secondaryLabel && !secondaryTo && onSecondary ? (
            <button type="button" onClick={onSecondary} className={tpButtonClass({ variant: "secondary" })}>
              {secondaryLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
