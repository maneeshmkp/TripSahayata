"use client"

import { useEffect, useState } from "react"
import { MapPin } from "lucide-react"
import { resolveLocalThemedFallback } from "../utils/destinationImage"
import { buildClientPlaceImages } from "../utils/placeImages"

/**
 * Single location-matched image below the trip description (fills sidebar gap).
 */
export default function TripPlaceGallery({ itinerary, placeImages, className = "" }) {
  const item = (placeImages || []).find((image) => image?.associated === true && image?.url) || buildClientPlaceImages(itinerary, 1)[0]
  const fallback = resolveLocalThemedFallback(itinerary)
  const trustedUrl = item?.url || ""
  const [src, setSrc] = useState(() => trustedUrl || fallback)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
    setSrc(trustedUrl || fallback)
  }, [trustedUrl, fallback])

  if (!trustedUrl && !fallback) return null

  const imageSrc = failed || !src ? fallback : src

  const handleError = () => {
    if (!failed && fallback && imageSrc !== fallback) {
      setFailed(true)
      setSrc(fallback)
    }
  }

  return (
    <figure
      className={`group relative overflow-hidden rounded-2xl border border-border/60 bg-muted/30 shadow-sm w-full h-full min-h-[inherit] ${className}`}
    >
      <img
        src={imageSrc}
        alt={trustedUrl && !failed ? item?.alt || item?.label || "" : ""}
        className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
        loading="lazy"
        decoding="async"
        onError={handleError}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/5 to-transparent" />
      <figcaption className="absolute bottom-0 left-0 right-0 p-4 sm:p-5 text-white">
        <p className="text-sm sm:text-base font-semibold flex items-center gap-1.5">
          <MapPin className="h-4 w-4 shrink-0 opacity-90" />
          {item?.label || itinerary?.destination}
        </p>
        {item?.location && item.location !== item?.label ? (
          <p className="text-xs sm:text-sm text-white/85 mt-1 line-clamp-2">{item.location}</p>
        ) : null}
      </figcaption>
    </figure>
  )
}
