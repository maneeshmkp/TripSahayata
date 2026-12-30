import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { MapPin } from "lucide-react"

/**
 * Presentational journey preview.
 * Modes: destinationPreview, tripPreview, memoryPreview, empty.
 * memoryPreview shows a traveler's own photo. A missing photo stays neutral.
 */
export default function JourneyStoryPreview({
  mode = "empty",
  label,
  meta,
  title,
  details = [],
  place = "",
  caption = "",
  image = null,
  neutralTitle,
  panelId,
  swapKey,
  days = [],
  dayListLabel,
  onSelectDay,
  photos = [],
  photoIndex = 0,
  onSelectPhoto,
  imageTo,
  imageLabel,
  selectedIndex = 0,
  equalize = false,
}) {
  const [failed, setFailed] = useState(false)
  const allowImage = mode === "destinationPreview" || mode === "tripPreview" || mode === "memoryPreview"
  const photo = allowImage && image?.url && image?.alt && !failed ? image : null

  useEffect(() => {
    setFailed(false)
  }, [image?.url])

  function onDayKeyDown(event) {
    if (!days.length || !onSelectDay) return
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return
    event.preventDefault()
    const next = event.key === "ArrowRight" ? selectedIndex + 1 : selectedIndex - 1
    if (next >= 0 && next < days.length) onSelectDay(next)
  }

  const frame = photo ? (
    <img
      src={photo.url}
      alt={photo.alt}
      width={960}
      height={600}
      loading={selectedIndex === 0 ? "eager" : "lazy"}
      // React 18.3 does not map fetchPriority; the HTML attribute still sets priority.
      // eslint-disable-next-line react/no-unknown-property
      fetchpriority={selectedIndex === 0 ? "high" : "low"}
      decoding="async"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover/story:scale-[1.02]"
    />
  ) : (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-foreground">
      <MapPin className="h-8 w-8 text-muted-foreground" aria-hidden />
      <p className="max-w-[16rem] text-lg font-semibold leading-snug">{neutralTitle}</p>
    </div>
  )

  const imageFrame = imageTo ? (
    <Link
      to={imageTo}
      aria-label={imageLabel}
      className="relative block aspect-[16/10] shrink-0 overflow-hidden bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      {frame}
    </Link>
  ) : (
    <div className="relative aspect-[16/10] shrink-0 overflow-hidden bg-muted">{frame}</div>
  )

  const photoStrip =
    photos.length > 1 ? (
      <div className={`flex min-w-0 gap-2 overflow-x-auto px-5 pt-4 sm:px-6 ${days.length > 1 ? "" : "pb-5"}`} aria-label="Photos from this day">
        {photos.map((photoItem, photoItemIndex) => (
          <button
            key={photoItem.id || photoItem.url}
            type="button"
            aria-label={photoItem.alt || `Photo ${photoItemIndex + 1}`}
            aria-pressed={photoItemIndex === photoIndex}
            onClick={() => onSelectPhoto?.(photoItemIndex)}
            className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              photoItemIndex === photoIndex ? "border-primary" : "border-border"
            }`}
          >
            <img src={photoItem.thumbUrl || photoItem.url} alt="" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
    ) : null

  const dayTabs =
    days.length > 1 ? (
      <div
        role="tablist"
        aria-label={dayListLabel}
        onKeyDown={onDayKeyDown}
        className="flex min-w-0 gap-2 overflow-x-auto px-5 pb-5 sm:px-6"
      >
          {days.map((day, index) => (
            <button
              key={day.id}
              type="button"
              role="tab"
              id={`${panelId}-day-${day.id}`}
              aria-selected={index === selectedIndex}
              aria-controls={panelId}
              tabIndex={index === selectedIndex ? 0 : -1}
              onClick={() => onSelectDay?.(index)}
              className={`inline-flex min-h-11 min-w-11 shrink-0 flex-col items-start justify-center rounded-2xl border px-3 py-1.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                index === selectedIndex ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground"
              }`}
            >
              <span className={`text-[0.6875rem] font-bold tracking-[0.12em] ${day.kicker ? "uppercase" : "normal-case"}`}>{day.primary}</span>
              {day.secondary ? <span className="max-w-[9rem] truncate text-sm font-semibold text-foreground">{day.secondary}</span> : null}
            </button>
          ))}
        </div>
      ) : null

  return (
    <article
      className={`group/story overflow-hidden rounded-3xl border border-border bg-card text-card-foreground shadow-sm motion-safe:transition motion-safe:duration-200 motion-safe:hover:-translate-y-0.5 motion-safe:hover:shadow-md ${
        equalize ? "flex h-full w-full flex-col" : ""
      }`}
    >
      {imageFrame}
      <div className={equalize ? "flex min-h-0 flex-1 flex-col" : ""}>
        <div key={swapKey} id={panelId} role={days.length > 1 ? "tabpanel" : undefined} className="story-swap p-5 sm:p-6">
          {label ? <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">{label}</p> : null}
          {meta ? <p className="mt-3 text-xs font-semibold uppercase tracking-[0.12em] text-foreground">{meta}</p> : null}
          {title ? <h3 className={`tp-h3 mt-1 ${equalize ? "line-clamp-2" : ""}`}>{title}</h3> : null}
          {place ? <p className="mt-2 line-clamp-1 text-sm font-semibold text-foreground">{place}</p> : null}
          {caption ? <p className={`mt-2 text-sm text-muted-foreground ${equalize ? "line-clamp-2" : ""}`}>“{caption}”</p> : null}
          {details.length ? (
            <div className="mt-3 space-y-1 text-sm text-muted-foreground">
              {details.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          ) : null}
        </div>
        {equalize ? <div className="mt-auto">{photoStrip}{dayTabs}</div> : <>{photoStrip}{dayTabs}</>}
      </div>
    </article>
  )
}
