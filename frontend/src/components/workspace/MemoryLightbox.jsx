import { useEffect, useRef } from "react"
import { X } from "lucide-react"
import { travelerPhotoAlt } from "../../utils/tripStory"
import { memoryViewSource } from "../../utils/tripMemories"

export default function MemoryLightbox({ memory, destination = "", onClose, onPrevious, onNext, onImageError, children }) {
  const closeRef = useRef(null)

  useEffect(() => {
    if (!memory) return undefined
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.()
      if (event.key === "ArrowRight") onNext?.()
      if (event.key === "ArrowLeft") onPrevious?.()
    }
    window.addEventListener("keydown", onKey)
    closeRef.current?.focus()
    return () => window.removeEventListener("keydown", onKey)
  }, [memory, onClose, onNext, onPrevious])

  if (!memory) return null
  const alt = memory.alt || travelerPhotoAlt(memory, destination)
  const source = memoryViewSource(memory)
  const date = memory.takenAt ? new Date(memory.takenAt) : null
  const dateLabel = date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={alt}
        className="max-h-[100dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-card text-card-foreground sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="relative bg-muted">
          <img
            src={source.kind === "image" ? source.url : ""}
            alt={alt}
            className="max-h-[70vh] w-full object-contain"
            onError={() => onImageError?.(memory.id)}
          />
          <button
            ref={closeRef}
            type="button"
            className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={onPrevious}>
            Previous
          </button>
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl border border-border px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={onNext}>
            Next
          </button>
        </div>
        <div className="space-y-2 px-4 pb-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
            {[memory.dayNumber ? `Day ${String(memory.dayNumber).padStart(2, "0")}` : "", memory.placeName || "", dateLabel].filter(Boolean).join(" · ")}
          </p>
          {memory.caption ? <p className="text-base text-foreground">“{memory.caption}”</p> : null}
        </div>
        {children}
      </div>
    </div>
  )
}
