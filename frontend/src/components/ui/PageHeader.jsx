"use client"

export default function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  align = "left",
  className = "",
}) {
  const alignCls = align === "center" ? "text-center items-center" : "text-left items-start"
  return (
    <header className={`mb-8 flex flex-col gap-4 sm:mb-10 sm:flex-row sm:items-end sm:justify-between ${className}`}>
      <div className={`flex max-w-2xl flex-col gap-2 ${alignCls}`}>
        {eyebrow ? <p className="tp-eyebrow">{eyebrow}</p> : null}
        <h1 className="tp-h1">{title}</h1>
        {description ? <p className="tp-lead max-w-xl">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
    </header>
  )
}
