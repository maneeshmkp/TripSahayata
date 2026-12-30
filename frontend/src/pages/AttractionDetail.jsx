"use client"

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useParams, useSearchParams } from "react-router-dom"
import { Bookmark, BookmarkCheck, MapPin, Star } from "lucide-react"
import AppPage from "../components/ui/AppPage"
import SeoHead from "../components/landing/SeoHead"
import PlaceGallery from "../components/places/PlaceGallery"
import { AddToTripSheet, CompareBar } from "../components/discovery/DiscoverySheets"
import { DiscoveryPrice, DiscoveryRating } from "../components/discovery/DiscoveryResultCard"
import { discoveryAPI } from "../services/api"
import { useDiscoveryLibrary } from "../hooks/useDiscoveryLibrary"
import { useAskAi } from "../context/AskAiContext"
import { useDisplayPreferences } from "../context/DisplayPreferencesContext"
import { useFx } from "../context/FxContext"
import { tpButtonClass } from "../components/ui/buttonStyles"

const MapWrapper = lazy(() => import("../components/maps/MapWrapper"))

const NAV = [
  { id: "about", label: "About" },
  { id: "experiences", label: "Experiences" },
  { id: "area", label: "Area" },
  { id: "reviews", label: "Reviews" },
]

function attractionItem(place) {
  return { ...place, type: "attraction", sourceId: place.sourceId || place.id }
}

export default function AttractionDetail() {
  const { slug } = useParams()
  const [params] = useSearchParams()
  const { preferences } = useDisplayPreferences()
  const { formatDisplay } = useFx()
  const { openAskAi } = useAskAi()
  const library = useDiscoveryLibrary()
  const [data, setData] = useState(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [summary, setSummary] = useState(null)
  const [summaryError, setSummaryError] = useState(false)
  const [stuck, setStuck] = useState(false)
  const [reviewNote, setReviewNote] = useState(false)

  const id = params.get("id") || ""
  const q = params.get("q") || ""
  const hl = preferences.language === "es" || preferences.language === "pt" ? preferences.language : "en"

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError("")
    discoveryAPI
      .attraction(slug, { id, q, hl }, { signal: controller.signal })
      .then((res) => setData(res.data?.data || null))
      .catch((err) => {
        if (controller.signal.aborted) return
        setData(null)
        setError(err?.response?.data?.message || "This place could not be loaded.")
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [slug, id, q, hl])

  useEffect(() => {
    if (!data?.place) return undefined
    const controller = new AbortController()
    setSummary(null)
    setSummaryError(false)
    discoveryAPI
      .attractionSummary(slug, { id, q, hl, language: hl }, { signal: controller.signal })
      .then((res) => setSummary(res.data?.data || null))
      .catch(() => {
        if (!controller.signal.aborted) setSummaryError(true)
      })
    return () => controller.abort()
  }, [data?.place, slug, id, q, hl])

  const heroObserver = useRef(null)
  const heroRef = useCallback((node) => {
    heroObserver.current?.disconnect()
    if (!node) return undefined
    heroObserver.current = new IntersectionObserver(
      ([entry]) => setStuck(entry.intersectionRatio < 0.15),
      { threshold: [0, 0.15, 1] },
    )
    heroObserver.current.observe(node)
    return undefined
  }, [])

  const place = data?.place
  const item = place ? attractionItem(place) : null
  const saved = item ? library.savedIds.has(item.sourceId || item.id) : false
  const markers = useMemo(() => {
    if (!place?.location) return []
    const rows = [{ lat: place.location.lat, lng: place.location.lng, title: place.name }]
    const extra = [
      ...(data?.nearby?.restaurants?.items || []),
      ...(data?.nearby?.attractions?.items || []),
      ...(data?.hotels?.items || []),
    ]
    for (const row of extra) {
      if (rows.length >= 16) break
      if (row.location?.lat == null || row.location?.lng == null) continue
      rows.push({ lat: row.location.lat, lng: row.location.lng, title: row.name })
    }
    return rows
  }, [place, data])

  const fromLabel = data?.fromPrice ? formatDisplay(data.fromPrice.amount, data.fromPrice.currency).label : null

  return (
    <AppPage tone="plain">
      <SeoHead
        title={data?.seo?.title ? `${data.seo.title} — Tripसहायता` : "Attraction — Tripसहायता"}
        description={data?.seo?.description || "Attraction details from live providers."}
        path={`/discover/attractions/${slug || ""}`}
      />
      {loading ? <PlaceSkeleton /> : null}
      {!loading && error ? (
        <div className="mx-auto max-w-xl py-16 text-center">
          <h1 className="text-2xl font-semibold text-foreground">This place is not available</h1>
          <p className="mt-2 text-muted-foreground">{error}</p>
          <Link to="/discover/attractions" className={`${tpButtonClass()} mt-6`}>Back to attractions</Link>
        </div>
      ) : null}
      {!loading && place ? (
        <article className="pb-24 lg:pb-8">
          <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-1">
              {(data.breadcrumbs || []).map((crumb, index) => (
                <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
                  {index > 0 ? <span aria-hidden>›</span> : null}
                  {crumb.href && index < data.breadcrumbs.length - 1 ? <Link to={crumb.href} className="hover:text-foreground">{crumb.label}</Link> : <span className={index === data.breadcrumbs.length - 1 ? "text-foreground" : ""}>{crumb.label}</span>}
                </li>
              ))}
            </ol>
          </nav>

          <header ref={heroRef} id="place-hero" className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div>
              <p className="text-sm font-medium text-primary">{place.type || "Attraction"}</p>
              <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">{place.name}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <PlaceRating rating={place.rating} reviewCount={place.reviewCount} />
                {place.address ? <span className="inline-flex items-center gap-1 text-muted-foreground"><MapPin className="h-4 w-4" aria-hidden />{place.address}</span> : null}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={tpButtonClass({ variant: "secondary" })} aria-pressed={saved} onClick={() => library.toggleSave(item)}>
                  {saved ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
                  {saved ? "Saved" : "Save"}
                </button>
                <button type="button" className={tpButtonClass({ variant: "secondary" })} onClick={() => setReviewNote(true)}>Write a review</button>
              </div>
              {reviewNote ? <p className="mt-3 text-sm text-muted-foreground" role="status">Reviews for individual places are not collected yet. Trip reviews stay on the itinerary.</p> : null}
              <div className="mt-6">
                <PlaceGallery name={place.name} images={data.photos?.provider || place.images || []} />
              </div>
            </div>
            <ConversionCard
              fromLabel={fromLabel}
              onAdd={() => library.setAdding(item)}
              experiences={data.experiences}
            />
          </header>

          <PlaceSticky show={stuck} place={place} fromLabel={fromLabel} onAdd={() => library.setAdding(item)} saved={saved} onSave={() => library.toggleSave(item)} />

          <div className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="min-w-0 space-y-14">
              <section id="about" className="scroll-mt-28">
                <h2 className="text-2xl font-semibold text-foreground">Know before you go</h2>
                {data.know?.length ? (
                  <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                    {data.know.map((block) => (
                      <div key={block.id} className="rounded-2xl border border-border bg-card p-4">
                        <dt className="text-sm text-muted-foreground">{block.label}</dt>
                        <dd className="mt-1 text-[0.975rem] leading-relaxed text-foreground">
                          {block.href ? <a href={block.href} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">Continue to provider<span className="sr-only"> (opens in a new tab)</span></a> : block.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : <p className="mt-3 text-muted-foreground">The provider did not send visitor details for this place.</p>}
              </section>

              <section aria-labelledby="ai-summary">
                <h2 id="ai-summary" className="text-2xl font-semibold text-foreground">AI traveler summary</h2>
                <AiSummary summary={summary} failed={summaryError} />
              </section>

              <section id="experiences" className="scroll-mt-28">
                <h2 className="text-2xl font-semibold text-foreground">Plan your visit</h2>
                <ExperienceList
                  experiences={data.experiences}
                  onSave={library.toggleSave}
                  onCompare={library.onCompare}
                  onAdd={library.setAdding}
                  savedIds={library.savedIds}
                />
              </section>

              <section id="area" className="scroll-mt-28">
                <h2 className="text-2xl font-semibold text-foreground">The area</h2>
                <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="space-y-4">
                    {place.address ? <p className="text-[0.975rem] leading-relaxed text-foreground">{place.address}</p> : <p className="text-muted-foreground">Address not provided.</p>}
                    <NearbyList title="Restaurants" group={data.nearby?.restaurants} />
                    <NearbyList title="Attractions" group={data.nearby?.attractions} />
                    <NearbyStay hotels={data.hotels} />
                  </div>
                  <div className="min-h-72 overflow-hidden rounded-3xl border border-border bg-muted">
                    {markers.length ? (
                      <Suspense fallback={<div className="flex h-72 items-center justify-center text-sm text-muted-foreground">Loading map…</div>}>
                        <MapWrapper markers={markers} fitToMarkers className="h-80" popupTitle={place.name} />
                      </Suspense>
                    ) : <div className="flex h-72 items-center justify-center text-sm text-muted-foreground">Map location was not provided.</div>}
                  </div>
                </div>
              </section>

              <section aria-labelledby="ask-place">
                <h2 id="ask-place" className="text-2xl font-semibold text-foreground">Ask about {place.name}</h2>
                <p className="mt-2 text-sm text-muted-foreground">Questions open the existing assistant. It will not change a trip unless you apply a preview.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {[
                    `How long should I spend at ${place.name}?`,
                    `What should I visit near ${place.name}?`,
                    `Is ${place.name} a good fit for a family visit?`,
                  ].map((question) => (
                    <button key={question} type="button" className={tpButtonClass({ variant: "secondary", size: "sm" })} onClick={() => openAskAi(question)}>{question}</button>
                  ))}
                </div>
              </section>

              <section id="reviews" className="scroll-mt-28">
                <h2 className="text-2xl font-semibold text-foreground">Reviews</h2>
                <p className="mt-3 max-w-2xl text-muted-foreground">Traveler reviews for this place are not available yet. Tripसहायता does not invent ratings or reviewer names. Reviews you write today stay attached to a trip.</p>
              </section>

              <section>
                <h2 className="text-2xl font-semibold text-foreground">Traveler photos</h2>
                <p className="mt-3 text-muted-foreground">Traveler photo uploads are not available yet. Photos above come from the place provider.</p>
              </section>

              <section className="grid gap-8 md:grid-cols-2">
                <div>
                  <h2 className="text-2xl font-semibold text-foreground">Tips</h2>
                  <p className="mt-3 text-muted-foreground">No traveler tips yet.</p>
                </div>
                <div>
                  <h2 className="text-2xl font-semibold text-foreground">Questions</h2>
                  <p className="mt-3 text-muted-foreground">No questions yet. Be the first to ask.</p>
                </div>
              </section>
            </div>
            <div className="hidden lg:block" />
          </div>

          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 py-3 backdrop-blur lg:hidden">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{place.name}</p>
                <p className="text-xs text-muted-foreground">{fromLabel ? `From ${fromLabel}` : "Price not listed"}</p>
              </div>
              <button type="button" className={tpButtonClass({ size: "sm" })} onClick={() => library.setAdding(item)}>Add to trip</button>
            </div>
          </div>
          <CompareBar items={library.compare} onRemove={library.removeCompare} onChoose={library.setAdding} />
          {library.adding ? <AddToTripSheet item={library.adding} onClose={() => library.setAdding(null)} /> : null}
        </article>
      ) : null}
    </AppPage>
  )
}

function PlaceRating({ rating, reviewCount }) {
  if (rating == null) return null
  return (
    <span className="inline-flex items-center gap-1">
      <Star className="h-4 w-4 fill-amber-400 text-amber-500" aria-hidden />
      <span className="font-semibold text-foreground">{rating}</span>
      <span className="sr-only">out of 5</span>
      {reviewCount != null ? <span className="text-muted-foreground">{Number(reviewCount).toLocaleString()} reviews</span> : null}
    </span>
  )
}

function ConversionCard({ fromLabel, onAdd, experiences }) {
  return (
    <aside className="rounded-3xl border border-border bg-card p-5 shadow-sm lg:sticky lg:top-24">
      <h2 className="text-lg font-semibold text-foreground">Tickets and experiences</h2>
      <p className="mt-2 text-sm text-muted-foreground">Tripसहायता lists provider options. Nothing here is a confirmed booking.</p>
      <p className="mt-4 text-2xl font-semibold text-foreground">{fromLabel ? `From ${fromLabel}` : "Price not listed"}</p>
      <button type="button" className={`${tpButtonClass()} mt-4 w-full`} onClick={onAdd}>Add to trip</button>
      <a href="#experiences" className={`${tpButtonClass({ variant: "secondary" })} mt-2 w-full`}>See options</a>
      {experiences?.error ? <p className="mt-3 text-sm text-destructive">We couldn&apos;t load experiences right now.</p> : null}
    </aside>
  )
}

function PlaceSticky({ show, place, fromLabel, onAdd, saved, onSave }) {
  if (!show) return null
  return (
    <div className="sticky top-16 z-30 -mx-4 mt-6 border-y border-border bg-card/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{place.name}</p>
          {place.rating != null ? <p className="text-xs text-muted-foreground">{place.rating} / 5</p> : null}
        </div>
        <div className="hidden items-center gap-2 md:flex">
          {NAV.map((item) => (
            <a key={item.id} href={`#${item.id}`} className="rounded-full px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">{item.label}</a>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={tpButtonClass({ variant: "secondary", size: "sm" })} aria-pressed={saved} onClick={onSave} aria-label={saved ? "Saved" : "Save"}>{saved ? "Saved" : "Save"}</button>
          <button type="button" className={tpButtonClass({ size: "sm" })} onClick={onAdd}>{fromLabel ? `From ${fromLabel}` : "Add to trip"}</button>
        </div>
      </div>
    </div>
  )
}

function AiSummary({ summary, failed }) {
  if (failed) return <p className="mt-3 text-muted-foreground">We couldn&apos;t load the traveler summary. The rest of this page still stands on provider data.</p>
  if (!summary) return <p className="mt-3 text-muted-foreground">Generating traveler summary…</p>
  return (
    <div className="mt-4 rounded-3xl border border-border bg-[#EAF5EA] p-5 text-[#17352A] dark:bg-[#173A29] dark:text-[#F1F7F1]">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#16805A] dark:text-[#2F9B69]">AI-generated · not an official fact</p>
      {summary.message ? <p className="mt-2 text-sm">{summary.message}</p> : null}
      {summary.summary ? <p className="mt-3 text-[1.02rem] leading-relaxed">{summary.summary}</p> : null}
      {summary.highlights?.length ? (
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          {summary.highlights.map((row) => (
            <div key={`${row.label}-${row.value}`}>
              <dt className="text-sm text-[#5F7467] dark:text-[#B7CDBE]">{row.label}</dt>
              <dd className="font-medium">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

function ExperienceList({ experiences, onSave, onCompare, onAdd, savedIds }) {
  if (experiences?.error) {
    return <p className="mt-3 text-muted-foreground">We couldn&apos;t load experiences right now.</p>
  }
  const groups = experiences?.groups || []
  if (!groups.length) return <p className="mt-3 text-muted-foreground">No experiences found for this attraction.</p>
  return (
    <div className="mt-5 space-y-8">
      {groups.map((group) => (
        <div key={group.category}>
          <h3 className="text-lg font-semibold capitalize text-foreground">{group.category}</h3>
          <ul className="mt-3 flex gap-3 overflow-x-auto pb-2">
            {group.items.map((item) => (
              <li key={item.sourceId || item.id} className="w-[78%] shrink-0 snap-start rounded-2xl border border-border bg-card p-3 sm:w-[46%] lg:w-[23%]">
                <p className="font-semibold text-foreground">{item.name}</p>
                <div className="mt-2"><DiscoveryRating rating={item.rating} reviewCount={item.reviewCount} /></div>
                <p className="mt-1 text-sm text-muted-foreground">{item.duration || "Duration not listed"}</p>
                <div className="mt-1"><DiscoveryPrice price={item.price} currency={item.currency} /></div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="min-h-11 text-sm font-semibold text-primary" onClick={() => onAdd(item)}>Add to trip</button>
                  <button type="button" className="min-h-11 text-sm font-medium text-foreground" aria-pressed={savedIds.has(item.sourceId || item.id)} onClick={() => onSave(item)}>{savedIds.has(item.sourceId || item.id) ? "Saved" : "Save"}</button>
                  <button type="button" className="min-h-11 text-sm font-medium text-foreground" onClick={() => onCompare(item)}>Compare</button>
                  {item.bookingUrl ? <a className="min-h-11 text-sm font-medium text-foreground" href={item.bookingUrl} target="_blank" rel="noreferrer">Continue to provider<span className="sr-only"> (opens in a new tab)</span></a> : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function NearbyList({ title, group }) {
  return (
    <div>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      {group?.warning ? <p className="mt-1 text-sm text-muted-foreground">{group.warning}</p> : null}
      {group?.items?.length ? (
        <ul className="mt-2 space-y-2">
          {group.items.map((row) => (
            <li key={row.id || row.name} className="text-sm text-foreground">
              <span className="font-medium">{row.name}</span>
              {row.rating != null ? <span className="text-muted-foreground"> · {row.rating}</span> : null}
              {row.distanceKm != null ? <span className="text-muted-foreground"> · {row.distanceKm} km from this place</span> : null}
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-sm text-muted-foreground">None listed by a live provider.</p>}
    </div>
  )
}

function NearbyStay({ hotels }) {
  return (
    <div>
      <h3 className="text-base font-semibold text-foreground">Stays</h3>
      {hotels?.error ? <p className="mt-1 text-sm text-muted-foreground">{hotels.warning}</p> : null}
      {hotels?.items?.length ? (
        <ul className="mt-2 space-y-2">
          {hotels.items.map((row) => (
            <li key={row.sourceId || row.id} className="text-sm">
              <span className="font-medium text-foreground">{row.name}</span>
              <DiscoveryPrice price={row.price} currency={row.currency} />
            </li>
          ))}
        </ul>
      ) : !hotels?.error ? <p className="mt-1 text-sm text-muted-foreground">No stays listed for this place.</p> : null}
    </div>
  )
}

function PlaceSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-hidden>
      <div className="h-4 w-48 rounded bg-muted" />
      <div className="h-12 w-2/3 rounded bg-muted" />
      <div className="aspect-[16/10] rounded-3xl bg-muted" />
    </div>
  )
}
