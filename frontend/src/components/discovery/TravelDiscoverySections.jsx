import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { ArrowRight } from "lucide-react"
import PhotoCredit from "../planner/PhotoCredit"
import { tpButtonClass } from "../ui/buttonStyles"
import { useAuth } from "../../context/AuthContext"
import { guardLogin } from "../../utils/landingNav"
import { stashCreatePrefill } from "../../utils/tripPlanning"
import {
  ATTRACTION_CATEGORIES,
  CURATED_DESTINATIONS,
  STAY_CATEGORIES,
  TRIP_IDEAS,
  attractionPrefill,
  catalogImage,
  catalogPhotoState,
  discoveryHref,
  filterAttractions,
  tripIdeaPrefill,
} from "../../utils/discoveryCatalog"

const CHIP =
  "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
const CHIP_ON = "border-primary bg-primary text-[#062810]"
const CHIP_OFF = "border-border bg-card text-foreground hover:border-foreground/30"

function CatalogPhoto({ item, label }) {
  const [failed, setFailed] = useState(false)
  const image = catalogImage(item)
  if (catalogPhotoState(image, failed) === "fallback") {
    return (
      <div className="flex aspect-[3/2] items-center justify-center bg-[color:var(--tp-surface-muted)] px-4 text-center text-sm text-muted-foreground" role="img" aria-label={`${label}. Photograph not available.`}>
        Photograph not available
      </div>
    )
  }
  return (
    <figure className="relative m-0">
      <img
        src={image.url}
        alt={image.alt}
        width={1200}
        height={800}
        loading="lazy"
        className="aspect-[3/2] w-full object-cover object-center"
        onError={() => setFailed(true)}
      />
      <PhotoCredit image={image} />
    </figure>
  )
}

function openPlanner(prefill, isAuthenticated, navigate) {
  stashCreatePrefill(prefill)
  navigate(isAuthenticated ? "/create" : guardLogin("/create"))
}

export default function TravelDiscoverySections({ onDestination }) {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const [category, setCategory] = useState("")
  const attractions = filterAttractions({ category })

  function openDestination(name) {
    if (onDestination) onDestination(name)
    else navigate(discoveryHref({ destination: name, kind: "destinations" }))
  }

  return (
    <div className="space-y-10">
      <section aria-labelledby="explore-destinations">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <p className="tp-eyebrow">Curated</p>
            <h2 id="explore-destinations" className="tp-h2 mt-2">A first look at India</h2>
            <p className="tp-lead mt-2">Six places with photographs of those places. Open Discover when you want a live search.</p>
          </div>
          <Link to="/discover" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-[color:var(--tp-navy)] underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            Explore all destinations
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
        <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 md:grid md:grid-cols-2 md:overflow-visible lg:grid-cols-3">
          {CURATED_DESTINATIONS.map((place) => (
            <button
              key={place.id}
              type="button"
              onClick={() => openDestination(place.name)}
              className="w-[17rem] shrink-0 snap-start overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] text-left shadow-[var(--tp-shadow-subtle)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary md:w-auto"
            >
              <CatalogPhoto item={place} label={place.name} />
              <div className="space-y-1 p-4">
                <h3 className="font-heading text-lg font-semibold text-[color:var(--tp-navy)]">{place.name}</h3>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{place.region}</p>
                <p className="line-clamp-3 text-sm text-muted-foreground">{place.description}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="things-to-do">
        <div className="mb-5 max-w-2xl">
          <p className="tp-eyebrow">Curated</p>
          <h2 id="things-to-do" className="tp-h2 mt-2">Places you can look up</h2>
          <p className="tp-lead mt-2">Named sites in the catalog. Hours, tickets, and ratings are left out because this list does not verify them.</p>
        </div>
        <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Attraction categories">
          <button type="button" aria-pressed={category === ""} onClick={() => setCategory("")} className={`${CHIP} ${category === "" ? CHIP_ON : CHIP_OFF}`}>All</button>
          {ATTRACTION_CATEGORIES.map((item) => (
            <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)} className={`${CHIP} ${category === item ? CHIP_ON : CHIP_OFF}`}>
              {item}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {attractions.map((place) => (
            <article key={place.id} className="overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] shadow-[var(--tp-shadow-subtle)]">
              <CatalogPhoto item={place} label={place.name} />
              <div className="space-y-2 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{place.category} · {place.destination}</p>
                <h3 className="font-heading text-lg font-semibold text-[color:var(--tp-navy)]">{place.name}</h3>
                <p className="line-clamp-3 text-sm text-muted-foreground">{place.description}</p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Link to={discoveryHref({ q: place.name, kind: "attractions", destination: place.destination })} className={tpButtonClass({ size: "sm" })}>
                    View details
                  </Link>
                  <button
                    type="button"
                    onClick={() => openPlanner(attractionPrefill(place), isAuthenticated, navigate)}
                    className={tpButtonClass({ variant: "secondary", size: "sm" })}
                  >
                    Add to itinerary
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
        {attractions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-8 text-center text-sm text-muted-foreground">No curated places in this category.</p>
        ) : null}
      </section>

      <section aria-labelledby="curated-stays">
        <div className="mb-5 max-w-2xl">
          <p className="tp-eyebrow">Curated categories</p>
          <h2 id="curated-stays" className="tp-h2 mt-2">Hotels, hostels, and stays</h2>
          <p className="tp-lead mt-2">These are search starting points. Category photographs are examples of the stay type, not listed properties. Prices and ratings appear only in live Discover results.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STAY_CATEGORIES.map((stay) => (
            <article key={stay.id} className="flex flex-col overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] shadow-[var(--tp-shadow-subtle)]">
              <CatalogPhoto item={stay} label={stay.name} />
              <div className="flex flex-1 flex-col p-4">
                <h3 className="font-heading text-lg font-semibold text-[color:var(--tp-navy)]">{stay.name}</h3>
                <p className="mt-2 line-clamp-4 flex-1 text-sm text-muted-foreground">{stay.description}</p>
                <Link
                  to={discoveryHref({ destination: stay.destination || "", kind: stay.kind, stay: stay.id })}
                  className={tpButtonClass({ variant: "secondary", className: "mt-4 w-full" })}
                >
                  Search live stays
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="trip-ideas">
        <div className="mb-5 max-w-2xl">
          <p className="tp-eyebrow">Templates</p>
          <h2 id="trip-ideas" className="tp-h2 mt-2">Short India outlines</h2>
          <p className="tp-lead mt-2">Three drafts for Jaipur, Manali, and Srinagar. Customizing one opens the trip form. It does not generate or book the trip.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {TRIP_IDEAS.map((idea) => (
            <article key={idea.id} className="flex flex-col overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] shadow-[var(--tp-shadow-subtle)]">
              <CatalogPhoto item={idea} label={idea.destination} />
              <div className="flex flex-1 flex-col p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--tp-emerald)]">Template</p>
                <h3 className="mt-2 font-heading text-xl font-semibold text-[color:var(--tp-navy)]">{idea.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{idea.destination} · {idea.days} days · {idea.days - 1} nights</p>
                <ul className="mt-3 flex-1 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  {idea.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => openPlanner(tripIdeaPrefill(idea), isAuthenticated, navigate)}
                  className={tpButtonClass({ className: "mt-4 w-full" })}
                >
                  Customize this trip
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}
