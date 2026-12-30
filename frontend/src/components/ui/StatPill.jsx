"use client"

export default function StatPill({ label, value, hint, icon: Icon, className = "" }) {
  return (
    <div className={`tp-card px-4 py-3.5 ${className}`}>
      <p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        {Icon ? <Icon className="h-4 w-4 shrink-0" aria-hidden /> : null}
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
      {hint ? <p className="mt-1 text-[0.8125rem] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}
