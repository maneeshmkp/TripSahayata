"use client"

import { useEffect, useState } from "react"
import { Bookmark, BookmarkCheck, ExternalLink, GitCompare, Image as ImageIcon, MapPin, Plane, Plus, Star } from "lucide-react"
import { useFx } from "../../context/FxContext"
import { useI18n } from "../../context/I18nContext"
import { fill } from "../../i18n/translate.js"
import { hotelRatingDisplay, ratingAttribution } from "../../utils/ratingAttribution"

const TYPE_KEYS = {
  destination: "discovery.type.destination",
  hotel: "discovery.type.hotel",
  activity: "discovery.type.activity",
  restaurant: "discovery.type.restaurant",
  attraction: "discovery.type.attraction",
  flight: "discovery.type.flight",
}

export function DiscoveryRating({ rating, reviewCount, source }) {
  const { t, locale } = useI18n()
  const attributed = ratingAttribution(source, rating)
  if (attributed.label === "Google rating unavailable") {
    return <span className="text-sm text-muted-foreground">Google rating unavailable</span>
  }
  if (source === "flight" && attributed.value == null) {
    return <span className="text-sm text-muted-foreground">{t("discovery.flightNoRating")}</span>
  }
  if (attributed.value == null) return <span className="text-sm text-muted-foreground">{t("discovery.noRating")}</span>
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <Star className="h-4 w-4 fill-amber-400 text-amber-500" aria-hidden />
      {attributed.label ? <span className="text-muted-foreground">{attributed.label}</span> : null}
      <span className="font-semibold text-foreground">{attributed.value}</span>
      <span className="sr-only">{t("discovery.outOfFive")}</span>
      {reviewCount != null ? (
        <span className="text-muted-foreground">
          ({Number(reviewCount).toLocaleString(locale)} <span className="sr-only">{t("discovery.reviews")}</span>)
        </span>
      ) : null}
    </span>
  )
}

export function DiscoveryPrice({ price, currency, priceLevel, priceBasis, searchShortcut, missingLabel }) {
  const { formatDisplay } = useFx()
  const { t } = useI18n()
  if (searchShortcut) return <span className="text-sm text-muted-foreground">Search on Google Flights</span>
  const amount = Number(price)
  if (!Number.isFinite(amount) || amount <= 0) {
    if (priceLevel) return <span className="text-sm font-medium text-foreground">{priceLevel}</span>
    return <span className="text-sm text-muted-foreground">{missingLabel || t("discovery.priceMissing")}</span>
  }
  const basis = priceBasis === "per_night" ? ` ${t("discovery.perNight")}` : ""
  return (
    <span className="text-sm">
      <span className="font-semibold text-foreground">{formatDisplay(price, currency).label}</span>
      {basis ? <span className="text-muted-foreground">{basis}</span> : null}
      <span className="text-muted-foreground"> {t("discovery.fromProvider")}</span>
    </span>
  )
}

function CardImage({ src, alt, kind }) {
  const { t } = useI18n()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])
  if (!src || failed) {
    const flight = kind === "flight"
    const Icon = flight ? Plane : ImageIcon
    return (
      <div
        role="img"
        aria-label={flight ? t("discovery.noLogo") : t("discovery.noPhoto")}
        className="flex h-full w-full flex-col items-center justify-center gap-1 bg-muted px-3 text-center text-muted-foreground"
      >
        <Icon className="h-6 w-6" aria-hidden />
        <span className="text-xs">{flight ? t("discovery.noLogo") : t("discovery.noPhoto")}</span>
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={alt || ""}
      className={`h-full w-full ${kind === "flight" ? "object-contain p-6" : "object-cover"} transition-transform duration-300 group-hover:scale-[1.03]`}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}

const ACTION =
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"

export function DiscoveryResultCard({ item, onAdd, onOpen, onSave, onCompare, saved }) {
  const { t } = useI18n()
  const image = item.images?.[0]
  const imageAlt = item.imageAlt || (item.name ? fill(t(item.type === "flight" ? "discovery.logoOf" : "discovery.photoOf"), { name: item.name }) : "")
  const flightEnds = [item.origin, item.destination].every(Boolean) && item.originCode && item.destinationCode
    ? `${item.origin} (${item.originCode}) → ${item.destination} (${item.destinationCode})`
    : [item.originCode || item.origin, item.destinationCode || item.destination].filter(Boolean).join(" → ")
  const flightWhen = item.departure && item.arrival && item.departure !== "—" ? `${item.departure}–${item.arrival}` : ""
  const where = item.type === "flight"
    ? [flightEnds, flightWhen].filter(Boolean).join(" · ")
    : item.address || item.location?.name || item.location?.address
  const typeLabel = TYPE_KEYS[item.type] ? t(TYPE_KEYS[item.type]) : item.type || item.source || t("discovery.type.result")

  return (
    <article className="tp-card tp-card-interactive group flex flex-col overflow-hidden sm:flex-row">
      <div className="relative h-44 w-full shrink-0 overflow-hidden sm:h-auto sm:min-h-[11rem] sm:w-48">
        <CardImage src={image} alt={imageAlt} kind={item.type} />
        <span className="absolute left-3 top-3 rounded-full bg-card/95 px-2.5 py-0.5 text-xs font-semibold text-foreground shadow-sm">
          {typeLabel}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <h3 className="text-[1.0625rem] font-semibold leading-snug text-foreground">
          {onOpen ? (
            <button type="button" onClick={() => onOpen(item)} className="text-left hover:text-primary focus:outline-none focus-visible:underline">
              {item.name}
            </button>
          ) : (
            item.name
          )}
        </h3>
        {where ? (
          <p className="mt-1 flex items-start gap-1 text-sm text-muted-foreground">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="line-clamp-2">{where}</span>
          </p>
        ) : null}
        {item.type === "destination" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t("discovery.tripPlace")}
            {item.imageCredit ? ` · ${t("discovery.catalogPhoto")}` : ""}
          </p>
        ) : null}
        {item.type === "flight" && item.airportNote ? (
          <p className="mt-1 text-sm text-muted-foreground">{item.airportNote}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {item.type === "destination" || item.isSearchFallback ? null : item.type === "hotel" ? (
            <>
              <DiscoveryRating
                source="google-places"
                rating={hotelRatingDisplay(item).google.value}
                reviewCount={hotelRatingDisplay(item).google.reviewCount}
              />
              {hotelRatingDisplay(item).search ? (
                <DiscoveryRating
                  source="serpapi"
                  rating={hotelRatingDisplay(item).search.value}
                  reviewCount={hotelRatingDisplay(item).search.reviewCount}
                />
              ) : null}
            </>
          ) : (
            <DiscoveryRating
              rating={item.rating}
              reviewCount={item.reviewCount}
              source={item.type === "flight" ? "flight" : item.source}
            />
          )}
          {item.type === "destination" ? null : (
            <DiscoveryPrice
              price={item.price}
              currency={item.currency}
              priceLevel={item.priceLevel}
              priceBasis={item.priceBasis}
              searchShortcut={item.isSearchFallback}
              missingLabel={
                item.type === "attraction"
                  ? t("discovery.ticketMissing")
                  : item.type === "restaurant"
                    ? t("discovery.menuMissing")
                    : undefined
              }
            />
          )}
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-1 pt-3">
          {onAdd ? (
            <button
              type="button"
              onClick={() => onAdd(item)}
              className={`${ACTION} bg-primary text-primary-foreground hover:bg-[color:var(--tp-blue-hover)] dark:hover:bg-primary/90`}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t("discovery.addToTrip")}
            </button>
          ) : null}
          {onSave ? (
            <button
              type="button"
              onClick={() => onSave(item)}
              aria-pressed={Boolean(saved)}
              className={`${ACTION} ${saved ? "text-primary" : "text-foreground"} hover:bg-muted`}
            >
              {saved ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
              {saved ? t("discovery.saved") : t("discovery.save")}
            </button>
          ) : null}
          {onCompare ? (
            <button type="button" onClick={() => onCompare(item)} className={`${ACTION} text-foreground hover:bg-muted`}>
              <GitCompare className="h-4 w-4" aria-hidden />
              {t("discovery.compare")}
            </button>
          ) : null}
          {onOpen ? (
            <button type="button" onClick={() => onOpen(item)} className={`${ACTION} text-foreground hover:bg-muted`}>
              {t("discovery.details")}
            </button>
          ) : null}
          {item.bookingUrl ? (
            <a
              href={item.bookingUrl}
              target="_blank"
              rel="noreferrer"
              className={`${ACTION} ml-auto font-medium text-muted-foreground hover:bg-muted hover:text-foreground`}
            >
              {t("discovery.provider")}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">{t("discovery.newTab")}</span>
            </a>
          ) : null}
        </div>
      </div>
    </article>
  )
}
