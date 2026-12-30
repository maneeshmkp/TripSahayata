"use client"

const PADDING = { none: "", sm: "p-3", md: "p-4 sm:p-5", lg: "p-5 sm:p-6" }

/** White surface, hairline border, very soft shadow. `interactive` adds a hover lift. */
export default function Card({ as: Tag = "div", padding = "md", interactive = false, className = "", children, ...rest }) {
  return (
    <Tag className={`tp-card ${interactive ? "tp-card-interactive" : ""} ${PADDING[padding] ?? PADDING.md} ${className}`} {...rest}>
      {children}
    </Tag>
  )
}

/** Card header: icon + title on the left, an optional action on the right. */
export function CardHeader({ icon: Icon, title, description, action, className = "" }) {
  return (
    <div className={`mb-3 flex items-start justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-base font-semibold text-foreground sm:text-[1.0625rem]">
          {Icon ? (
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-4 w-4" aria-hidden />
            </span>
          ) : null}
          <span className="min-w-0 break-words">{title}</span>
        </h3>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}
