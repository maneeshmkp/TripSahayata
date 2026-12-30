"use client"

import { Link } from "react-router-dom"
import { tpButtonClass } from "./buttonStyles"

/** TravelPlan button — sans-serif only (never display/serif). */
export default function TpButton({
  children,
  variant = "primary",
  size = "md",
  to,
  href,
  className = "",
  type = "button",
  ...rest
}) {
  const cls = tpButtonClass({ variant, size, className })

  if (to) {
    return (
      <Link to={to} className={cls} {...rest}>
        {children}
      </Link>
    )
  }
  if (href) {
    return (
      <a href={href} className={cls} {...rest}>
        {children}
      </a>
    )
  }
  return (
    <button type={type} className={cls} {...rest}>
      {children}
    </button>
  )
}
