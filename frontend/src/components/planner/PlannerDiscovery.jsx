import { useState } from "react"
import { Link } from "react-router-dom"
import { PLANNER_AD_SLOTS_ENABLED, PLANNER_HERO_IMAGE, PLANNER_REGIONS, PLANNER_THEMES } from "../../constants/plannerCatalog"
import { discoveryHref } from "../../utils/discoveryCatalog"
import {
  TRAVEL_MOODS,
  destinationForTemplate,
  filterPlannerDestinations,
  plannerPhotoState,
  templateLength,
  visibleTemplates,
} from "../../utils/aiPlanner"
import { CATALOG_IMAGES } from "../../constants/discoveryCatalog"
import PhotoCredit from "./PhotoCredit"

const SECTION = "mt-10 sm:mt-14 lg:mt-16"
const SCROLLER = "mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
const CHIP =
  "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 font-body text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2 motion-safe:transition-colors"
const CHIP_ON = "border-primary bg-primary font-semibold text-[#062810] underline decoration-[#062810] decoration-2 underline-offset-4"
const CHIP_OFF = "border-[color:var(--tp-border)] bg-card font-medium text-foreground hover:bg-muted"
const ACTION =
  "inline-flex min-h-11 items-center justify-center rounded-full px-4 font-body text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2"
const ACTION_PRIMARY = `${ACTION} bg-primary text-[#062810] hover:bg-[color:var(--tp-blue-hover)]`
const ACTION_QUIET = `${ACTION} border border-[color:var(--tp-border)] text-[color:var(--tp-navy)] hover:bg-muted`

function PlannerPhoto({ image, eager = false, label }) {
  const [failed, setFailed] = useState(false)
  if (plannerPhotoState(image, failed) === "fallback") {
    return (
      <div className="flex aspect-[16/10] items-center justify-center bg-[color:var(--tp-surface-muted)] px-4 text-center text-sm text-muted-foreground" role="img" aria-label={`${label}. Photo unavailable.`}>
        Photo unavailable
      </div>
    )
  }
  return (
    <figure className="relative m-0">
      <img
        src={image.url}
        alt={image.alt}
        width={1280}
        height={800}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
        decoding="async"
        className="aspect-[16/10] w-full object-cover object-center"
        onError={() => setFailed(true)}
      />
      <PhotoCredit image={image} />
    </figure>
  )
}

function PlannerAdSlot() {
  if (!PLANNER_AD_SLOTS_ENABLED) return null
  return (
    <aside className={`${SECTION} rounded-3xl border border-dashed border-[color:var(--tp-border)] px-6 py-8 text-sm text-muted-foreground`} aria-label="Advertising">
      Advertising
    </aside>
  )
}

export default function PlannerDiscovery({ moodId, onMood, onPlanDestination, onCustomize }) {
  const [query, setQuery] = useState("")
  const [region, setRegion] = useState("")
  const [theme, setTheme] = useState("")
  const [showAll, setShowAll] = useState(false)
  const [heroFailed, setHeroFailed] = useState(false)
  const destinations = filterPlannerDestinations({ region, theme, query })
  const capped = !region && !theme && query.trim().length < 2 && !showAll
  const shown = capped ? destinations.slice(0, 6) : destinations
  const featured = shown[0]
  const rest = shown.slice(1)
  const templates = visibleTemplates(moodId)
  const hero = heroFailed ? CATALOG_IMAGES.manaliTown : PLANNER_HERO_IMAGE
  const matches = query.trim().length >= 2 ? filterPlannerDestinations({ query }).slice(0, 6) : []

  return (
    <div>
      <section className="grid items-center gap-6 overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] shadow-[var(--tp-shadow-subtle)] lg:grid-cols-[1.05fr_0.95fr]">
        <div className="p-6 sm:p-8">
          <p className="tp-eyebrow">Plan with AI</p>
          <h1 className="tp-h1 mt-3 max-w-xl">Where will your next adventure take you?</h1>
          <p className="tp-lead mt-3 max-w-xl">
            Choose a city, a mood, or an editable outline, then set nights, budget, and interests before you generate a draft.
          </p>
          <label className="mt-5 block font-body text-sm font-medium text-foreground" htmlFor="world-search">
            Search a city or country
          </label>
          <input
            id="world-search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setShowAll(false)
            }}
            className="form-input mt-2"
            placeholder="Try Tokyo, France, or Jaipur"
            role="combobox"
            aria-expanded={matches.length > 0}
            aria-controls="world-search-results"
            autoComplete="off"
          />
          {matches.length > 0 ? (
            <ul id="world-search-results" className="mt-2 overflow-hidden rounded-2xl border border-[color:var(--tp-border)] bg-card" role="listbox">
              {matches.map((place) => (
                <li key={place.id}>
                  <button
                    type="button"
                    role="option"
                    className="flex min-h-11 w-full items-center px-4 text-left text-sm hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)]"
                    onClick={() => {
                      setQuery(place.name)
                      onPlanDestination(place)
                    }}
                  >
                    {place.name}, {place.country}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => document.getElementById("trip-brief")?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })}
              className={ACTION_PRIMARY}
            >
              Start planning
            </button>
            <Link
              to="/discover"
              className={ACTION_QUIET}
            >
              Open Discover
            </Link>
          </div>
        </div>
        <figure className="relative m-0 aspect-[16/10] lg:aspect-auto lg:min-h-[18rem]">
          <img
            src={hero.url}
            alt={hero.alt}
            width={1280}
            height={800}
            fetchPriority="high"
            decoding="async"
            className="h-full w-full object-cover"
            onError={() => setHeroFailed(true)}
          />
          <PhotoCredit image={hero} />
        </figure>
      </section>

      <section className={SECTION} aria-labelledby="travel-moods">
        <h2 id="travel-moods" className="tp-h2">Shape the trip brief</h2>
        <p className="tp-lead mt-2 max-w-2xl">A mood sets travel style and adds an interest the form already accepts. Destination, nights, and budget stay as you left them.</p>
        <div className={SCROLLER} role="list">
          {TRAVEL_MOODS.map((mood) => {
            const active = moodId === mood.id
            return (
              <button key={mood.id} type="button" role="listitem" aria-pressed={active} onClick={() => onMood(mood)} className={`${CHIP} ${active ? CHIP_ON : CHIP_OFF}`}>
                {mood.label}
              </button>
            )
          })}
        </div>
      </section>

      <section className={SECTION} aria-labelledby="explore-world">
        <h2 id="explore-world" className="tp-h2">Find a city to plan</h2>
        <p className="tp-lead mt-2 max-w-2xl">Photographs of real places, grouped by region and theme. Nothing here is ranked, priced, or held for you.</p>
        <div className={SCROLLER} role="group" aria-label="Regions">
          <button type="button" aria-pressed={region === ""} onClick={() => setRegion("")} className={`${CHIP} ${region === "" ? CHIP_ON : CHIP_OFF}`}>All regions</button>
          {PLANNER_REGIONS.map((item) => (
            <button key={item.id} type="button" aria-pressed={region === item.id} onClick={() => setRegion(item.id)} className={`${CHIP} ${region === item.id ? CHIP_ON : CHIP_OFF}`}>{item.label}</button>
          ))}
        </div>
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Themes">
          <button type="button" aria-pressed={theme === ""} onClick={() => setTheme("")} className={`${CHIP} ${theme === "" ? CHIP_ON : CHIP_OFF}`}>All themes</button>
          {PLANNER_THEMES.map((item) => (
            <button key={item.id} type="button" aria-pressed={theme === item.id} onClick={() => setTheme(item.id)} className={`${CHIP} ${theme === item.id ? CHIP_ON : CHIP_OFF}`}>{item.label}</button>
          ))}
        </div>
        {featured ? (
          <article className="mt-6 overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-card shadow-[var(--tp-shadow-subtle)] lg:grid lg:grid-cols-2">
            <PlannerPhoto image={featured.image} label={featured.name} />
            <div className="flex flex-col justify-center p-5 sm:p-7">
              <p className="font-body text-sm text-foreground/70">{featured.country}</p>
              <h3 className="mt-1 font-heading text-2xl leading-tight text-foreground sm:text-3xl">{featured.name}</h3>
              <p className="mt-3 max-w-prose font-body text-base leading-relaxed text-foreground/80">{featured.description}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to={discoveryHref({ destination: featured.discoverQuery, kind: "destinations" })} className={ACTION_QUIET}>Explore destination</Link>
                <button type="button" onClick={() => onPlanDestination(featured)} className={ACTION_PRIMARY}>Plan a trip</button>
              </div>
            </div>
          </article>
        ) : (
          <p className="mt-6 rounded-3xl border border-dashed border-[color:var(--tp-border)] px-6 py-10 text-center text-sm text-muted-foreground">No destinations match this search.</p>
        )}
        {rest.length > 0 ? (
          <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 lg:gap-6">
            {rest.map((place) => (
              <article key={place.id} className="flex h-full flex-col overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-card shadow-[var(--tp-shadow-subtle)] motion-safe:transition-shadow motion-safe:hover:shadow-[var(--tp-shadow-medium)]">
                <PlannerPhoto image={place.image} label={place.name} />
                <div className="flex flex-1 flex-col p-4 sm:p-5">
                  <p className="font-body text-sm text-foreground/70">{place.country}</p>
                  <h3 className="mt-1 font-heading text-xl leading-snug text-foreground">{place.name}</h3>
                  <p className="mt-2 line-clamp-3 flex-1 font-body text-sm leading-relaxed text-foreground/80">{place.description}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link to={discoveryHref({ destination: place.discoverQuery, kind: "destinations" })} className={ACTION_QUIET}>Explore destination</Link>
                    <button type="button" onClick={() => onPlanDestination(place)} className={ACTION_PRIMARY}>Plan a trip</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : null}
        {capped && destinations.length > shown.length ? (
          <button type="button" onClick={() => setShowAll(true)} className="mt-5 inline-flex min-h-11 items-center rounded-full border border-[color:var(--tp-border)] px-4 font-semibold text-[color:var(--tp-navy)] hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)]">
            View all destinations
          </button>
        ) : null}
      </section>

      <PlannerAdSlot />

      <section className={SECTION} aria-labelledby="trip-templates">
        <h2 id="trip-templates" className="tp-h2">Start from an outline</h2>
        <p className="tp-lead mt-2 max-w-2xl">Each outline is a draft you can edit. It is not a booked tour. Days include departure, so the day count is nights plus one.</p>
        {templates.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-[color:var(--tp-border)] px-6 py-8 text-sm text-muted-foreground">No curated template uses this mood. The trip brief is unchanged except for the style and interests that mood supports.</p>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
            {templates.map((idea) => {
              const place = destinationForTemplate(idea)
              const length = templateLength(idea)
              return (
                <article key={idea.id} className="flex h-full flex-col overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-card shadow-[var(--tp-shadow-subtle)]">
                  <PlannerPhoto image={place?.image} label={place?.name || idea.title} />
                  <div className="flex flex-1 flex-col p-4 sm:p-5">
                    <p className="font-body text-xs font-medium uppercase tracking-wide text-foreground/70">{place?.name}, {place?.country}</p>
                    <h3 className="mt-2 font-heading text-xl leading-snug text-foreground">{idea.title}</h3>
                    <p className="mt-2 font-body text-sm text-foreground/75">{length?.nights} nights · {length?.days} days</p>
                    <p className="mt-3 font-body text-sm leading-relaxed text-foreground/80">{idea.description}</p>
                    <ul className="mt-3 flex-1 space-y-1 font-body text-sm leading-relaxed text-foreground/75">
                      {idea.highlights.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    <button type="button" onClick={() => onCustomize(idea)} className={`${ACTION_PRIMARY} mt-5 w-full`}>
                      Customize this trip
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
