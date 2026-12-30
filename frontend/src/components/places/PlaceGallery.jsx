"use client"

import { useEffect, useId, useState } from "react"
import { ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react"

export default function PlaceGallery({ name, images = [] }) {
  const titleId = useId()
  const [index, setIndex] = useState(null)
  const photos = images.filter((src) => typeof src === "string" && src)
  const alt = name ? `Photo of ${name}` : ""

  useEffect(() => {
    if (index == null) return undefined
    const onKey = (event) => {
      if (event.key === "Escape") setIndex(null)
      if (event.key === "ArrowRight") setIndex((current) => (current + 1) % photos.length)
      if (event.key === "ArrowLeft") setIndex((current) => (current - 1 + photos.length) % photos.length)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [index, photos.length])

  if (!photos.length) {
    return (
      <div className="flex aspect-[16/10] items-center justify-center rounded-3xl border border-border bg-muted text-muted-foreground">
        <ImageOff className="mr-2 h-5 w-5" aria-hidden />
        No photos from the provider
      </div>
    )
  }

  return (
    <div>
      <div className="grid gap-2 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <button type="button" className="group relative block overflow-hidden rounded-3xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setIndex(0)}>
          <img src={photos[0]} alt={alt} className="aspect-[16/10] w-full bg-muted object-cover" />
        </button>
        <div className="hidden gap-2 md:grid">
          {photos.slice(1, 3).map((src, photoIndex) => (
            <button key={src} type="button" className="overflow-hidden rounded-3xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setIndex(photoIndex + 1)}>
              <img src={src} alt="" loading="lazy" className="aspect-[16/9] h-full w-full bg-muted object-cover" />
            </button>
          ))}
        </div>
      </div>
      {photos.length > 1 ? (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1 md:hidden" aria-label="Photos">
          {photos.slice(1).map((src, photoIndex) => (
            <button key={src} type="button" className="shrink-0 snap-start overflow-hidden rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setIndex(photoIndex + 1)}>
              <img src={src} alt="" loading="lazy" className="h-24 w-36 bg-muted object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      <p className="mt-2 text-sm text-muted-foreground">{photos.length} provider {photos.length === 1 ? "photo" : "photos"}</p>
      {index != null ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#10241b]/80 p-4" role="dialog" aria-modal="true" aria-labelledby={titleId}>
          <h2 id={titleId} className="sr-only">{name || "Photo"}</h2>
          <button type="button" className="absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#17352A]" onClick={() => setIndex(null)} aria-label="Close photos">
            <X className="h-5 w-5" aria-hidden />
          </button>
          <button type="button" className="absolute left-4 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#17352A]" onClick={() => setIndex((current) => (current - 1 + photos.length) % photos.length)} aria-label="Previous photo">
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <img src={photos[index]} alt={alt} className="max-h-[80vh] max-w-[90vw] rounded-2xl object-contain" />
          <button type="button" className="absolute right-4 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#17352A]" onClick={() => setIndex((current) => (current + 1) % photos.length)} aria-label="Next photo">
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  )
}
