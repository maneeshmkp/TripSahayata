import { useEffect, useRef, useState } from "react"
import {
  resolveLocalThemedFallback,
  resolveTripCoverAlt,
  resolveDisplayCoverUrl,
  nextImageAfterError,
  shouldReplaceSlowImage,
  isLocalAsset,
  imageLoadSettled,
  IMAGE_LOAD_LIMIT_MS,
} from "../utils/destinationImage"

/**
 * Trip hero / card image from persisted coverImage (backend), with themed local fallback.
 */
export default function DestinationHeroImage({
  destination,
  title,
  tags = [],
  coverImage,
  itinerary,
  heightClass = "h-48",
  roundedClass = "rounded-t-xl",
  imgClassName = "",
  badge = null,
  priority = false,
}) {
  const trip = itinerary || { destination, title, tags, coverImage }
  const remoteUrl = resolveDisplayCoverUrl(trip)
  const alt = resolveTripCoverAlt(trip)
  const themedFallback = resolveLocalThemedFallback(trip)
  const initialSrc = remoteUrl || themedFallback
  const imgRef = useRef(null)

  const [src, setSrc] = useState(initialSrc)
  const [loaded, setLoaded] = useState(isLocalAsset(initialSrc))

  useEffect(() => {
    const nextSrc = remoteUrl || themedFallback
    setSrc(nextSrc)
    setLoaded(isLocalAsset(nextSrc))
  }, [remoteUrl, themedFallback])

  useEffect(() => {
    if (loaded || src !== remoteUrl || isLocalAsset(src)) return undefined
    const node = imgRef.current
    if (!node) return undefined

    let timer
    const started = Date.now()
    const arm = () => {
      const elapsed = Date.now() - started
      const wait = Math.max(0, IMAGE_LOAD_LIMIT_MS - elapsed)
      timer = window.setTimeout(() => {
        if (!shouldReplaceSlowImage({ loaded: false, visible: true, elapsedMs: IMAGE_LOAD_LIMIT_MS })) return
        const next = nextImageAfterError(remoteUrl, { remoteUrl, themedFallback })
        setSrc(next)
        setLoaded(isLocalAsset(next))
      }, wait)
    }

    if (typeof IntersectionObserver === "undefined") {
      arm()
      return () => window.clearTimeout(timer)
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        arm()
      },
      { rootMargin: "200px" },
    )
    observer.observe(node)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [loaded, remoteUrl, src, themedFallback])

  const handleError = () => {
    setSrc((current) => {
      const next = nextImageAfterError(current, { remoteUrl, themedFallback })
      if (next === current) {
        setLoaded(true)
        return current
      }
      setLoaded(isLocalAsset(next))
      return next
    })
  }

  const bindImage = (node) => {
    imgRef.current = node
    if (imageLoadSettled(node?.complete, node?.naturalWidth)) setLoaded(true)
  }

  return (
    <div
      className={`relative overflow-hidden bg-muted ${heightClass} ${roundedClass}`}
    >
      {!loaded ? <div className="tp-skeleton absolute inset-0 z-10" aria-hidden /> : null}
      {src ? (
        <img
          key={src || "fallback"}
          ref={bindImage}
          src={src}
          alt={isLocalAsset(src) ? "" : alt}
          className={`relative z-0 h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.04] ${imgClassName}`}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          // React 18.3 does not map fetchPriority; the HTML attribute still sets priority.
          // eslint-disable-next-line react/no-unknown-property
          fetchpriority={priority ? "high" : "auto"}
          onLoad={() => setLoaded(true)}
          onError={handleError}
        />
      ) : null}
      {badge}
    </div>
  )
}
