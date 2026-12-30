"use client"
import { useFx } from "../context/FxContext"

import { useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Sparkles,
  Loader2,
  MapPin,
  Calendar,
  Hotel,
  Activity,
  Save,
  Wallet,
} from "lucide-react"
import { aiAPI, itineraryAPI } from "../services/api"
import { useToast } from "../hooks/useToast"
import Toast from "../components/Toast"
import { ITINERARY_TAG_OPTIONS } from "../constants/itineraryTags"
import { maybeAutoDownloadTrip } from "../offline/tripDownload"
import { dayHeading, draftFromGenerated, tripLength } from "../utils/itineraryDuration"
import {
  DEFAULT_BUDGET_MAX,
  DEFAULT_BUDGET_MIN,
  budgetDraftFromInput,
  commitBudgetDraft,
  validateBudgetPair,
} from "../utils/budgetDraft"
import { PLANNER_INTERESTS, applyTravelMood, templateFormPatch } from "../utils/aiPlanner"
import PlannerDiscovery from "../components/planner/PlannerDiscovery"

const INTEREST_SUGGESTIONS = PLANNER_INTERESTS

function toggleInterest(list, value) {
  const v = value.trim()
  if (!v) return list
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

export default function AiPersonalizedItinerary() {
  const { formatDisplay } = useFx()
  const navigate = useNavigate()
  const { toasts, showSuccess, showError, removeToast } = useToast()

  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [demo, setDemo] = useState(false)
  const [generated, setGenerated] = useState(null)

  const [destination, setDestination] = useState("")
  const [numberOfNights, setNumberOfNights] = useState(3)
  const [budgetMin, setBudgetMin] = useState(DEFAULT_BUDGET_MIN)
  const [budgetMax, setBudgetMax] = useState(DEFAULT_BUDGET_MAX)
  const [budgetError, setBudgetError] = useState("")
  const [travelStyle, setTravelStyle] = useState("cultural")
  const [interests, setInterests] = useState(["temples", "food & street eats"])
  const [customInterest, setCustomInterest] = useState("")
  const [moodId, setMoodId] = useState("")
  const [selection, setSelection] = useState(null)

  const duration = generated ? draftFromGenerated(generated) : null

  function focusBrief() {
    const form = document.getElementById("trip-brief")
    if (!form) return
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    form.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" })
    document.getElementById("destination")?.focus()
  }

  function chooseMood(mood) {
    if (moodId === mood.id) {
      setMoodId("")
      return
    }
    const next = applyTravelMood(
      { destination, budgetMin, budgetMax, interests, numberOfNights, travelStyle },
      mood,
    )
    setMoodId(mood.id)
    setTravelStyle(next.travelStyle)
    setInterests(next.interests)
  }

  function planDestination(place) {
    setDestination(place.formDestination)
    setSelection({ label: `${place.name}, ${place.country}`, nights: null, days: null })
    focusBrief()
  }

  function customizeTemplate(idea) {
    const patch = templateFormPatch(idea)
    if (patch.destination) setDestination(patch.destination)
    if (patch.numberOfNights) setNumberOfNights(patch.numberOfNights)
    if (patch.travelStyle) setTravelStyle(patch.travelStyle)
    if (patch.interests?.length) {
      setInterests((prev) => {
        const next = [...prev]
        for (const interest of patch.interests) {
          if (!next.includes(interest)) next.push(interest)
        }
        return next
      })
    }
    const [name, country] = String(patch.destination).split(", ")
    setSelection({
      label: country ? `${name}, ${country}` : patch.destination,
      nights: patch.numberOfNights,
      days: patch.numberOfNights == null ? null : patch.numberOfNights + 1,
    })
    focusBrief()
  }

  const addCustomInterest = () => {
    const v = customInterest.trim()
    if (!v) return
    setInterests((prev) => (prev.includes(v) ? prev : [...prev, v]))
    setCustomInterest("")
  }

  const handleGenerate = async (e) => {
    e.preventDefault()
    if (interests.length === 0) {
      showError("Select or add at least one interest")
      return
    }
    const budget = validateBudgetPair(budgetMin, budgetMax)
    if (!budget.ok) {
      setBudgetError(budget.message)
      showError(budget.message)
      return
    }
    setBudgetError("")
    if (!tripLength(numberOfNights)) {
      showError("Choose a whole number of nights from 1 to 14")
      return
    }

    setGenerating(true)
    setGenerated(null)
    try {
      const res = await aiAPI.generateItinerary({
        destination: destination.trim() || undefined,
        numberOfNights,
        budget: { min: budget.min, max: budget.max, currency: "USD" },
        travelStyle,
        interests,
      })
      const itinerary = res.data?.data?.itinerary
      if (!itinerary) throw new Error("No itinerary returned")
      setGenerated(itinerary)
      setDemo(Boolean(res.data?.demo))
      showSuccess(
        res.data?.busyFallback
          ? "AI providers were busy or over quota—we generated a starter itinerary you can save and edit. Check API billing/quotas for full AI plans."
          : res.data?.demo
            ? "Demo itinerary generated. Verify GEMINI_API_KEY / OPENAI_API_KEY billing and quotas for full AI personalization."
            : "Draft itinerary ready. Review each stop before treating it as a plan.",
      )
    } catch (err) {
      showError(err?.response?.data?.message || err?.message || "Could not generate itinerary")
    } finally {
      setGenerating(false)
    }
  }

  const handleSave = async () => {
    if (!generated) return
    setSaving(true)
    try {
      const draft = duration || draftFromGenerated(generated)
      const payload = {
        title: generated.title,
        destination: generated.destination,
        numberOfNights: draft.numberOfNights,
        description: generated.description,
        budget: generated.budget,
        bestTimeToVisit: generated.bestTimeToVisit,
        highlights: generated.highlights || [],
        tags: generated.tags || [travelStyle],
        days: draft.days.map((day) => ({
          dayNumber: day.dayNumber,
          dayLabel: day.dayLabel || "",
          hotel: day.hotel,
          transfers: day.transfers || [],
          activities: (day.activities || []).map((a) => {
            const act = {
              name: a.name,
              description: a.description,
              time: a.time,
              location: a.location,
              category: a.category,
              duration: a.duration || "2-3 hours",
              cost: a.cost ?? 0,
            }
            const lat = Number(a.latitude)
            const lng = Number(a.longitude)
            if (Number.isFinite(lat) && lat >= -90 && lat <= 90) act.latitude = lat
            if (Number.isFinite(lng) && lng >= -180 && lng <= 180) act.longitude = lng
            if (a.geocodedName) act.geocodedName = a.geocodedName
            return act
          }),
          meals: day.meals || [],
        })),
      }
      const res = await itineraryAPI.create(payload)
      const id = res.data?.data?._id
      if (id) maybeAutoDownloadTrip(id)
      showSuccess("Itinerary saved!")
      if (id) navigate(`/itineraries/${id}`)
    } catch (err) {
      showError(err?.response?.data?.error || err?.message || "Could not save itinerary")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[color:var(--tp-page)] py-8 pb-24">
      {toasts.map((toast) => (
        <Toast key={toast.id} type={toast.type} message={toast.message} onClose={() => removeToast(toast.id)} />
      ))}

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <PlannerDiscovery moodId={moodId} onMood={chooseMood} onPlanDestination={planDestination} onCustomize={customizeTemplate} />
        <div className={`mt-12 grid items-start gap-6 sm:mt-16 lg:mt-20 lg:gap-8 ${generated || generating ? "lg:grid-cols-2" : ""}`}>
        <form id="trip-brief" onSubmit={handleGenerate} className="min-w-0 scroll-mt-24 rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] p-6 sm:p-8 space-y-6 shadow-[var(--tp-shadow-subtle)]">
          <h2 className="tp-h3">Trip brief</h2>
          {selection ? (
            <p className="text-sm text-muted-foreground">
              Selected: {selection.label}
              {selection.nights ? ` · ${selection.nights} nights · ${selection.days} days` : ""}
            </p>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1">
              <label className="form-label" htmlFor="destination">Destination (optional)</label>
              <input
                id="destination"
                type="text"
                value={destination}
                onChange={(e) => {
                  setDestination(e.target.value)
                  setSelection(null)
                }}
                className="form-input"
                placeholder="e.g. Kerala, India — or leave blank to let AI choose"
              />
            </div>
            <div className="space-y-1">
              <label className="form-label" htmlFor="nights">Nights</label>
              <select
                id="nights"
                value={numberOfNights}
                onChange={(e) => setNumberOfNights(Number(e.target.value))}
                className="form-select"
              >
                {[1, 2, 3, 4, 5, 7, 10, 14].map((n) => (
                  <option key={n} value={n}>
                    {n} nights
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1">
              <label className="form-label flex items-center gap-1" htmlFor="budget-min">
                <Wallet className="h-4 w-4" />
                Budget min (USD)
              </label>
              <input
                id="budget-min"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={budgetMin}
                onChange={(e) => {
                  const next = budgetDraftFromInput(e.target.value)
                  if (next == null) return
                  setBudgetMin(next)
                  setBudgetError("")
                }}
                onBlur={() => setBudgetMin((current) => commitBudgetDraft(current))}
                className="form-input"
                aria-invalid={Boolean(budgetError)}
                aria-describedby={budgetError ? "budget-error" : undefined}
              />
            </div>
            <div className="space-y-1">
              <label className="form-label" htmlFor="budget-max">Budget max (USD)</label>
              <input
                id="budget-max"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={budgetMax}
                onChange={(e) => {
                  const next = budgetDraftFromInput(e.target.value)
                  if (next == null) return
                  setBudgetMax(next)
                  setBudgetError("")
                }}
                onBlur={() => setBudgetMax((current) => commitBudgetDraft(current))}
                className="form-input"
                aria-invalid={Boolean(budgetError)}
                aria-describedby={budgetError ? "budget-error" : undefined}
              />
            </div>
            {budgetError ? (
              <p id="budget-error" className="md:col-span-2 text-sm text-red-700" role="alert">
                {budgetError}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label className="form-label" htmlFor="travel-style">Travel style</label>
            <select
              id="travel-style"
              value={travelStyle}
              onChange={(e) => setTravelStyle(e.target.value)}
              className="form-select"
              required
            >
              {ITINERARY_TAG_OPTIONS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag.charAt(0).toUpperCase() + tag.slice(1)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="form-label">Interests</label>
            <div className="flex flex-wrap gap-2">
              {INTEREST_SUGGESTIONS.map((item) => {
                const active = interests.includes(item)
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setInterests((prev) => toggleInterest(prev, item))}
                    className={`min-h-11 px-3 py-1.5 rounded-full text-sm border focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2 motion-safe:transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card border-border text-foreground hover:bg-muted"
                    }`}
                  >
                    {item}
                  </button>
                )
              })}
            </div>
            <div className="flex gap-2 mt-2">
              <input
                type="text"
                value={customInterest}
                onChange={(e) => setCustomInterest(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    addCustomInterest()
                  }
                }}
                className="form-input flex-1"
                placeholder="Add custom interest…"
              />
              <button type="button" onClick={addCustomInterest} className="button-secondary shrink-0">
                Add
              </button>
            </div>
            {interests.length > 0 ? (
              <p className="text-xs text-muted-foreground">Selected: {interests.join(", ")}</p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={generating}
            className="w-full inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 py-3 font-semibold text-[#062810] hover:bg-[color:var(--tp-blue-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {generating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
            Generate itinerary
          </button>
        </form>

        {generating ? (
          <div className="min-w-0 rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] p-8 shadow-[var(--tp-shadow-subtle)]" role="status">
            <p className="inline-flex items-center gap-2 font-semibold text-[color:var(--tp-navy)]">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              Building your itinerary…
            </p>
            <p className="mt-2 text-sm text-muted-foreground">This keeps the {numberOfNights} nights you selected, which is {numberOfNights + 1} days.</p>
          </div>
        ) : null}

        {generated ? (
          <div className="min-w-0 space-y-6">
            {demo ? (
              <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100">
                Template outline, not an AI-generated or verified itinerary. The travel model was unavailable, so these stops are suggestions to verify.
              </p>
            ) : null}

            <div className="form-card space-y-4">
              <div>
                <h2 className="font-heading font-semibold text-2xl text-foreground">{generated.title}</h2>
                <div className="flex flex-wrap items-center gap-4 mt-2 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-4 w-4 text-primary" />
                    {generated.destination}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-4 w-4 text-primary" />
                    {duration.numberOfNights} nights · {duration.totalDays} days
                  </span>
                  {generated.budget ? (
                    <span className="inline-flex items-center gap-1">
                      <Wallet className="h-4 w-4 text-primary" />
                      Budget estimate{" "}
                      {formatDisplay(generated.budget.min, generated.budget.currency).label} –{" "}
                      {formatDisplay(generated.budget.max, generated.budget.currency).label}
                      {" "}(not a live price)
                    </span>
                  ) : null}
                </div>
              </div>

              {generated.description ? (
                <p className="text-muted-foreground leading-relaxed">{generated.description}</p>
              ) : null}

              {generated.highlights?.length ? (
                <div>
                  <h3 className="font-semibold text-foreground mb-2">Highlights</h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-muted-foreground">
                    {generated.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {(generated.tags || []).map((tag) => (
                  <span
                    key={tag}
                    className="px-2 py-1 rounded-full text-xs bg-secondary/10 text-secondary border border-secondary/20"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-heading font-semibold text-xl text-foreground">Day-by-day plan</h3>
              <p className="text-sm text-muted-foreground">
                Hotel names, times, and costs here are suggestions to verify. Opening hours, ticket prices, travel times, and availability are not confirmed. A live price appears only when a booking provider returns one.
              </p>
              {(generated.days || []).map((day) => {
                const heading = dayHeading(day)
                return (
                <div key={day.dayNumber} className="form-card space-y-3">
                  <h4 className="font-semibold text-lg text-foreground flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-primary" />
                    Day {heading.number}
                    {heading.label ? <span className="font-normal text-muted-foreground">— {heading.label}</span> : null}
                  </h4>
                  {day.hotel?.name ? (
                    <div className="flex items-start gap-2 text-sm text-muted-foreground">
                      <Hotel className="h-4 w-4 mt-0.5 text-primary shrink-0" />
                      <span>
                        <strong className="text-foreground">{day.hotel.name}</strong> · {day.hotel.location}
                      </span>
                    </div>
                  ) : null}
                  <ul className="space-y-3">
                    {(day.activities || []).map((activity, idx) => (
                      <li key={idx} className="border-l-2 border-primary/30 pl-3">
                        <div className="flex items-start gap-2">
                          <Activity className="h-4 w-4 mt-0.5 text-primary shrink-0" />
                          <div>
                            <p className="font-medium text-foreground">
                              {activity.time} — {activity.name}
                            </p>
                            <p className="text-xs text-muted-foreground">{activity.location}</p>
                            <p className="text-sm text-muted-foreground mt-1">{activity.description}</p>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
                )
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="flex-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 py-3 font-semibold text-[#062810] hover:bg-[color:var(--tp-blue-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2 disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />}
                Save itinerary
              </button>
              <button
                type="button"
                onClick={() => navigate("/create", { state: { prefilled: generated } })}
                className="flex-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[color:var(--tp-border)] bg-card px-4 py-3 font-semibold text-[color:var(--tp-navy)] hover:bg-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2"
              >
                Edit manually
              </button>
            </div>
          </div>
        ) : null}
        </div>

        <section className="mt-12 sm:mt-16 lg:mt-20" aria-labelledby="planner-notes">
          <h2 id="planner-notes" className="font-heading text-xl font-semibold text-[color:var(--tp-navy)]">Before you travel</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">These outlines do not confirm visas, weather, opening hours, or prices. Check an official source for the destination before you go.</p>
        </section>
      </div>
    </div>
  )
}
