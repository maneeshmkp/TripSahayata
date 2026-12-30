"use client"

import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight } from "lucide-react"
import { useAuth } from "../../context/AuthContext"
import { useI18n } from "../../context/I18nContext"
import { itineraryAPI, recommendationAPI } from "../../services/api"
import { fill } from "../../i18n/translate"
import { guardLogin } from "../../utils/landingNav"
import JourneyStoryPreview from "./JourneyStoryPreview"
import { editorialStops, journeyCardsForGrid, photosForStoryDay, storyFromJourney, storyPreviewMode } from "../../utils/travelStory"
import { travelerPhotoAlt } from "../../utils/tripStory"
import { displayImageSrc, resolveTripCoverAlt } from "../../utils/destinationImage"
import { subscribeDomainEvents } from "../../services/notificationSocket"

async function loadJourneyStory(card) {
  let memoryRows = []
  try {
    const memories = await itineraryAPI.listMemories(card.id, { limit: 30 })
    memoryRows = memories.data?.data?.items || []
  } catch {
    memoryRows = []
  }
  return storyFromJourney(card, memoryRows)
}

function nightsLabel(t, stop) {
  if (stop.nightsMin == null || stop.nightsMax == null) return ""
  if (stop.nightsMin === stop.nightsMax) return fill(t("home.story.night"), { count: stop.nightsMin })
  return fill(t("home.story.nights"), { min: stop.nightsMin, max: stop.nightsMax })
}

function placeMeta(destination) {
  return String(destination || "")
    .split(",")[0]
    .trim()
    .toLocaleUpperCase()
}

const primaryClass =
  "group/cta inline-flex h-11 min-h-11 items-center gap-2 rounded-xl bg-[color:var(--tp-blue)] px-5 text-sm font-semibold text-[#062810] transition hover:bg-[color:var(--tp-blue-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#067a32]"
const secondaryClass =
  "inline-flex h-11 min-h-11 items-center rounded-xl border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"

function PersonalJourney({ story, t, formatDate }) {
  const firstPhoto = (story.days || []).findIndex((day) => photosForStoryDay(story, day.dayNumber).length > 0)
  const [index, setIndex] = useState(firstPhoto >= 0 ? firstPhoto : 0)
  const [photoIndex, setPhotoIndex] = useState(0)
  const day = story.days?.[index] || null
  const dayPhotos = photosForStoryDay(story, day?.dayNumber)
  const dayMemory = dayPhotos[photoIndex] || dayPhotos[0] || null
  const journeyTo = `/itineraries/${story.tripId}/journey`
  const memoryCount = story.memoryCount || story.memories?.length || 0

  const details = []
  if (day) {
    if (day.activityCount > 0) {
      details.push(fill(t(day.activityCount === 1 ? "home.story.activity" : "home.story.activities"), { count: day.activityCount }))
    }
    if (day.hotel) details.push(`${t("home.story.hotel")}: ${day.hotel}`)
    if (day.date) details.push(formatDate(day.date, { day: "numeric", month: "short", year: "numeric" }))
  }

  const meta = [
    day ? [placeMeta(story.destination || story.title), fill(t("home.story.day"), { day: day.label })].filter(Boolean).join(" · ") : "",
    story.visitedCount > 0 ? `${story.visitedCount} ${story.visitedCount === 1 ? "place visited" : "places visited"}` : "",
    memoryCount ? `${memoryCount} ${memoryCount === 1 ? "memory" : "memories"}` : "",
  ]
    .filter(Boolean)
    .join(" · ")

  const days = (story.days || []).map((item) => ({
    id: String(item.dayNumber),
    primary: fill(t("home.story.day"), { day: item.label }),
    secondary: item.dayLabel,
    kicker: true,
  }))

  const coverUrl = displayImageSrc(story)
  const image = dayMemory
    ? { url: dayMemory.url, alt: travelerPhotoAlt({ dayNumber: dayMemory.dayNumber, placeName: dayMemory.place }, story.destination) }
    : memoryCount
      ? null
      : coverUrl
        ? { url: coverUrl, alt: resolveTripCoverAlt(story) }
        : null

  return (
    <JourneyStoryPreview
      mode={dayMemory ? "memoryPreview" : "tripPreview"}
      label={dayMemory ? t("home.story.yourMemory") : t("home.story.yourJourney")}
      meta={meta}
      title={story.destination || story.title}
      place={dayMemory?.place || ""}
      caption={dayMemory?.caption || ""}
      swapKey={`${story.tripId}-${dayMemory?.id || "cover"}-${index}-${photoIndex}`}
      details={details}
      photos={dayPhotos.map((photo) => ({
        id: photo.id,
        url: photo.url,
        thumbUrl: photo.thumbUrl,
        alt: travelerPhotoAlt({ dayNumber: photo.dayNumber, placeName: photo.place }, story.destination),
      }))}
      photoIndex={photoIndex}
      onSelectPhoto={setPhotoIndex}
      image={image}
      neutralTitle={day && !dayMemory ? "No photos for this day yet" : t("home.story.startsHere")}
      panelId={`journey-story-${story.tripId}`}
      days={days}
      dayListLabel={t("home.storyEyebrow")}
      onSelectDay={(nextIndex) => {
        setIndex(nextIndex)
        setPhotoIndex(0)
      }}
      selectedIndex={index}
      imageTo={journeyTo}
      imageLabel={t("home.story.explore")}
      equalize
    />
  )
}

export default function TravelStorySection() {
  const { isAuthenticated, user } = useAuth()
  const { t, formatDate } = useI18n()
  const [stories, setStories] = useState([])
  const [stops, setStops] = useState([])
  const [loading, setLoading] = useState(true)
  const [index, setIndex] = useState(0)

  const load = useCallback(async () => {
    if (!isAuthenticated || !user?.id) {
      const response = await recommendationAPI.getDestinations()
      setStories([])
      setStops(editorialStops(response.data?.data))
      return
    }
    const response = await itineraryAPI.listJourneys()
    const cards = journeyCardsForGrid(response.data?.data || [])
    const nextStories = (await Promise.all(cards.map((card) => loadJourneyStory(card)))).filter(Boolean)
    setStories(nextStories)
    setStops([])
  }, [isAuthenticated, user?.id])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setIndex(0)
    load()
      .catch(() => {
        if (!cancelled) {
          setStories([])
          setStops([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [load])

  useEffect(() => {
    if (!isAuthenticated) return undefined
    const unsubscribe = subscribeDomainEvents((message) => {
      const name = String(message?.eventName || "")
      const change = String(message?.payload?.change || "")
      if (name === "TripCreated" || name === "TripUpdated" || change.startsWith("memory_")) load().catch(() => {})
    })
    const onVisible = () => {
      if (document.visibilityState === "visible") load().catch(() => {})
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      unsubscribe()
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [isAuthenticated, load])

  const mode = storyPreviewMode({ isAuthenticated, story: null, stops })
  const stop = mode === "destinationPreview" ? stops[index] || null : null
  const createTo = isAuthenticated ? "/create" : guardLogin("/create")
  const journeyTo = guardLogin("/itineraries")

  const details = []
  if (mode === "destinationPreview" && stop) {
    for (const line of stop.highlights) details.push(line)
    const nights = nightsLabel(t, stop)
    if (nights) details.push(nights)
  }

  const days =
    mode === "destinationPreview"
      ? stops.map((item) => ({
          id: item.id,
          primary: item.destination,
          secondary: "",
        }))
      : []

  const primary =
    mode === "empty" && isAuthenticated
      ? { to: createTo, text: t("home.story.planFirst") }
      : { to: journeyTo, text: t("home.story.explore") }
  const showGrid = isAuthenticated && (loading || stories.length > 0)

  return (
    <section className="bg-[color:var(--tp-mint)] py-16 dark:bg-background md:py-20">
      {showGrid ? (
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h2 className="tp-h2">{t("home.travelStoriesTitle")}</h2>
              <p className="tp-lead mt-2">{t("home.storiesLead")}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <Link to="/itineraries" className={primaryClass}>
                {t("home.story.explore")}
                <ArrowRight className="h-4 w-4 motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover/cta:translate-x-1" aria-hidden />
              </Link>
              <Link to={createTo} className={secondaryClass}>
                {t("home.story.create")}
              </Link>
            </div>
          </div>
          <h3 className="tp-h3 mt-8">{t("home.visitedJourneys")}</h3>
          {loading ? (
            <div className="mt-5 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
              <div className="aspect-[16/10] animate-pulse rounded-3xl bg-card" />
              <div className="hidden aspect-[16/10] animate-pulse rounded-3xl bg-card sm:block" />
              <div className="hidden aspect-[16/10] animate-pulse rounded-3xl bg-card lg:block" />
            </div>
          ) : (
            <ul className="mt-5 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {stories.map((item) => (
                <li key={item.tripId} className="flex min-w-0">
                  <PersonalJourney story={item} t={t} formatDate={formatDate} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,44fr)_minmax(0,56fr)] lg:gap-16 lg:px-8 xl:gap-20">
          <div>
            <p className="tp-eyebrow">{t("home.storyEyebrow")}</p>
            <h2 className="tp-h2 mt-3">{t("home.storyTitle")}</h2>
            <p className="tp-lead mt-3">{t("home.storyLead")}</p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link to={primary.to} className={primaryClass}>
                {primary.text}
                <ArrowRight className="h-4 w-4 motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover/cta:translate-x-1" aria-hidden />
              </Link>
              {mode === "empty" && isAuthenticated ? null : (
                <Link to={createTo} className={secondaryClass}>
                  {t("home.story.create")}
                </Link>
              )}
            </div>
          </div>
          <div className="min-w-0">
            {loading ? (
              <div className="aspect-[16/10] animate-pulse rounded-3xl bg-card" aria-hidden />
            ) : (
              <JourneyStoryPreview
                mode={mode}
                label={mode === "destinationPreview" ? t("home.story.exploreLabel") : ""}
                meta={mode === "destinationPreview" && stop ? placeMeta(stop.destination) : ""}
                title={mode === "destinationPreview" ? stop?.title || stop?.destination : t("home.story.willAppear")}
                details={details}
                image={mode === "destinationPreview" ? stop?.image : null}
                neutralTitle={t("home.story.startsHere")}
                panelId="journey-story-panel"
                days={days}
                dayListLabel={t("home.story.exploreLabel")}
                onSelectDay={setIndex}
                selectedIndex={index}
                imageTo={mode === "empty" ? createTo : journeyTo}
                imageLabel={primary.text}
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}
