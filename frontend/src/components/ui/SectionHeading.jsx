"use client"

/** Section title (22–28px) with optional supporting line and trailing actions. */
export default function SectionHeading({ id, eyebrow, title, description, actions, as: Tag = "h2", className = "" }) {
  return (
    <div className={`mb-4 flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0 max-w-2xl">
        {eyebrow ? <p className="tp-eyebrow mb-1">{eyebrow}</p> : null}
        <Tag id={id} className="tp-h2">
          {title}
        </Tag>
        {description ? <p className="mt-1 text-[0.9375rem] text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}
