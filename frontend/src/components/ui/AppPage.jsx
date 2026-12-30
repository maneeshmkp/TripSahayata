"use client"

/**
 * Consistent page chrome for authenticated / product surfaces.
 */
export default function AppPage({ children, className = "", tone = "sand" }) {
  const toneCls =
    tone === "navy"
      ? "bg-[color:var(--tp-surface-navy)] text-white"
      : tone === "plain"
        ? "bg-background"
        : "bg-[color:var(--tp-page)]"

  return (
    <div className={`min-h-[calc(100vh-4rem)] min-w-0 ${toneCls} ${className}`}>
      <div className="tp-page-enter mx-auto min-w-0 max-w-7xl overflow-x-clip px-4 py-8 sm:px-6 sm:py-10 lg:px-8">{children}</div>
    </div>
  )
}
