const VARIANTS = {
  primary: "bg-primary text-primary-foreground shadow-sm hover:bg-[color:var(--tp-blue-hover)] dark:hover:bg-[color:var(--tp-blue-hover)]",
  secondary: "border border-border bg-card text-foreground hover:border-foreground/25 hover:bg-muted/60",
  ghost: "bg-transparent text-foreground hover:bg-muted",
  premium: "bg-accent text-accent-foreground shadow-sm hover:bg-accent/90",
  danger: "border border-destructive/30 bg-card text-destructive hover:bg-danger-soft",
  link: "bg-transparent px-0 text-primary underline-offset-4 hover:underline",
}

const SIZES = {
  sm: "min-h-10 px-3.5 text-sm",
  md: "min-h-11 px-5 text-sm",
  lg: "min-h-12 px-6 text-base",
  icon: "h-11 w-11 p-0",
}

/** Class list for TravelPlan buttons; use on <button>, <Link> or <a>. */
export function tpButtonClass({ variant = "primary", size = "md", className = "" } = {}) {
  return `inline-flex items-center justify-center gap-2 rounded-xl font-body font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-60 motion-safe:active:scale-[0.98] ${VARIANTS[variant] || VARIANTS.primary} ${SIZES[size] || SIZES.md} ${className}`
}
