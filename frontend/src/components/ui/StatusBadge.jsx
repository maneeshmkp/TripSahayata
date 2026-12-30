"use client"

const INFO = "bg-info-soft text-info border-info/25"
const SUCCESS = "bg-success-soft text-success border-success/25"
const WARNING = "bg-warning-soft text-warning border-warning/30"
const DANGER = "bg-danger-soft text-destructive border-destructive/25"
const NEUTRAL = "bg-muted text-muted-foreground border-border"

const TONES = {
  info: INFO,
  sky: INFO,
  success: SUCCESS,
  emerald: SUCCESS,
  warning: WARNING,
  amber: WARNING,
  danger: DANGER,
  rose: DANGER,
  neutral: NEUTRAL,
  slate: NEUTRAL,
  accent: "bg-accent/10 text-accent border-accent/25",
  navy: "bg-navy text-white border-transparent",
}

/** Status is always carried by the label (and optional icon), never by color alone. */
export default function StatusBadge({ children, tone = "info", icon: Icon, className = "" }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.8125rem] font-semibold leading-5 ${TONES[tone] || INFO} ${className}`}
    >
      {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
      {children}
    </span>
  )
}
