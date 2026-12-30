"use client"

export default function Skeleton({ className = "" }) {
  return <div className={`tp-skeleton rounded-lg ${className}`} aria-hidden />
}

/** Placeholder shaped like a media card: image band, title, two meta lines. */
export function CardSkeleton({ media = true, className = "" }) {
  return (
    <div className={`tp-card overflow-hidden ${className}`} aria-hidden>
      {media ? <div className="tp-skeleton h-36 rounded-none" /> : null}
      <div className="space-y-2.5 p-4">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-1/3" />
      </div>
    </div>
  )
}

export function SkeletonGroup({ count = 3, label = "Loading", children }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}…</span>
      {children || Array.from({ length: count }, (_, i) => <CardSkeleton key={i} />)}
    </div>
  )
}
