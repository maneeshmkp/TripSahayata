"use client"

import { useEffect, useId, useState } from "react"
import { useNavigate } from "react-router-dom"
import { ExternalLink, X } from "lucide-react"
import { itineraryAPI, savedDiscoveryAPI } from "../../services/api"
import { useAuth } from "../../context/AuthContext"
import { planBody, planMessage, shown } from "../../utils/discoveryPlan"
import { hotelRatingDisplay, ratingAttribution } from "../../utils/ratingAttribution"
import { findTimeConflict } from "../../utils/placeVisit"
import { stashCreatePrefill } from "../../utils/tripPlanning"
import { tpButtonClass } from "../ui/buttonStyles"
import { useFx } from "../../context/FxContext"

function Sheet({ title, onClose, children }) {
  const titleId = useId()
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-navy/40 sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-lg sm:max-w-lg sm:rounded-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={titleId} className="pt-2 text-xl font-semibold leading-snug text-foreground">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function detailRatingRows(item) {
  if (item.type === "destination") return []
  if (item.type === "flight") return [["Airline rating", "No airline rating available"]]
  if (item.type === "hotel") {
    const display = hotelRatingDisplay(item)
    return [
      ["Google rating", display.google.value == null ? "Google rating unavailable" : String(display.google.value)],
      ["Search rating", display.search ? String(display.search.value) : "Not provided"],
    ]
  }
  const attributed = ratingAttribution(item.source, item.rating)
  return [[attributed.label || "Rating", attributed.value == null ? "Not provided" : String(attributed.value)]]
}

function detailPrice(item, formatDisplay) {
  const amount = Number(item.price)
  if (!Number.isFinite(amount) || amount <= 0) {
    if (item.priceLevel) return item.priceLevel
    if (item.type === "attraction") return "Ticket price unavailable"
    if (item.type === "destination") return "Not provided"
    return "Price unavailable"
  }
  const basis = item.priceBasis === "per_night" ? " per night" : ""
  return `${formatDisplay(item.price, item.currency).label}${basis}`
}

export function DiscoveryDetail({ item, onClose, onSave, onAdd, saved }) {
  const { formatDisplay } = useFx()
  const [imageFailed, setImageFailed] = useState(false)
  useEffect(() => {
    setImageFailed(false)
  }, [item?.images?.[0]])
  if (!item) return null
  const rows = [
    ...detailRatingRows(item),
    ["Price", detailPrice(item, formatDisplay)],
    ["Duration", shown(item.duration)],
    ["Hours", shown(item.openingHours)],
    ["Address", shown(item.address || item.location?.name)],
    ["Cancellation", shown(item.cancellationPolicy)],
    ["Provider", shown(item.source || item.provider)],
  ]
  return (
    <Sheet title={item.name || "Details"} onClose={onClose}>
      {item.images?.[0] && !imageFailed ? (
        <img
          src={item.images[0]}
          alt={item.imageAlt || (item.name ? (item.type === "flight" ? `Logo of ${item.name}` : `Photo of ${item.name}`) : "")}
          loading="lazy"
          className={`mb-4 h-44 w-full rounded-xl bg-muted ${item.type === "flight" ? "object-contain p-6" : "object-cover"}`}
          onError={() => setImageFailed(true)}
        />
      ) : null}
      <dl className="divide-y divide-border text-[0.9375rem]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={() => onAdd(item)} className={tpButtonClass()}>
          Add to trip
        </button>
        <button type="button" onClick={() => onSave(item)} aria-pressed={Boolean(saved)} className={tpButtonClass({ variant: "secondary" })}>
          {saved ? "Saved" : "Save"}
        </button>
        {item.bookingUrl ? (
          <a href={item.bookingUrl} target="_blank" rel="noreferrer" className={tpButtonClass({ variant: "ghost" })}>
            Provider
            <ExternalLink className="h-4 w-4" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
      </div>
    </Sheet>
  )
}

export function CompareBar({ items, onRemove, onChoose }) {
  const { formatDisplay } = useFx()
  if (!items.length) return null
  return (
    <section
      aria-label="Compare places"
      className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 rounded-2xl border border-border bg-card p-3 shadow-lg md:bottom-4"
    >
      <p className="mb-1 px-1 text-sm font-semibold text-foreground">Comparing {items.length}</p>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <li key={item.sourceId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">{item.name}</span>
            <span className="tabular-nums text-muted-foreground">
              {item.price == null ? (item.type === "attraction" ? "Ticket price unavailable" : item.priceLevel || "Price unavailable") : formatDisplay(item.price, item.currency).label}
              {item.rating != null ? ` · ${item.rating}` : ""}
              {item.duration ? ` · ${item.duration}` : ""}
              {item.cancellationPolicy ? ` · ${item.cancellationPolicy}` : ""}
            </span>
            <span className="flex gap-1">
              <button type="button" onClick={() => onRemove(item)} className="min-h-11 rounded-lg px-2.5 font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
                Remove
              </button>
              <button type="button" onClick={() => onChoose(item)} className="min-h-11 rounded-lg px-2.5 font-semibold text-primary hover:bg-primary/5">
                Add to trip
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function AddToTripSheet({ item, onClose }) {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const [trips, setTrips] = useState([])
  const [tripId, setTripId] = useState("")
  const [days, setDays] = useState([])
  const [dayNumber, setDayNumber] = useState(1)
  const [time, setTime] = useState("")
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [ackConflict, setAckConflict] = useState(false)

  useEffect(() => {
    if (!isAuthenticated) return undefined
    let cancelled = false
    savedDiscoveryAPI.trips().then((res) => {
      if (!cancelled) setTrips(res.data?.data || [])
    }).catch((err) => {
      if (!cancelled) setError(err?.response?.data?.message || "Could not load trips")
    })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (!tripId) return undefined
    let cancelled = false
    itineraryAPI.getById(tripId).then((res) => {
      const list = res.data?.data?.days || res.data?.days || []
      if (!cancelled) {
        setDays(list)
        setDayNumber(list[0]?.dayNumber || 1)
      }
    }).catch(() => {
      if (!cancelled) setError("Could not load trip days")
    })
    return () => {
      cancelled = true
    }
  }, [tripId])

  const selectedDay = days.find((day) => Number(day.dayNumber) === Number(dayNumber))
  const conflict = findTimeConflict(selectedDay?.activities, time)

  useEffect(() => {
    setAckConflict(false)
  }, [time, dayNumber, tripId])

  async function confirm(allowDuplicate = false) {
    if (!isAuthenticated) {
      navigate("/login")
      return
    }
    if (item.type === "destination") {
      stashCreatePrefill({ destination: item.name, days: [] })
      navigate("/create")
      return
    }
    setLoading(true)
    setError("")
    try {
      const res = await itineraryAPI.planDiscovery(tripId, planBody(item, { dayNumber, time, allowDuplicate }))
      const data = res.data?.data
      setStatus(planMessage(data))
    } catch (err) {
      setError(err?.response?.data?.message || "Could not add this to the trip")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Sheet title="Add to trip" onClose={onClose}>
      <p className="mb-4 text-[0.9375rem] text-muted-foreground">
        <span className="font-medium text-foreground">{item.name}</span> will be added to your plan. Nothing is booked.
      </p>
      {!isAuthenticated ? <p className="mb-3 text-sm text-foreground">Sign in to choose a trip.</p> : null}
      <label className="mb-3 block">
        <span className="form-label">Trip</span>
        <select value={tripId} onChange={(event) => setTripId(event.target.value)} className="form-select">
          <option value="">Select a trip</option>
          {trips.map((trip) => (
            <option key={trip.id} value={trip.id}>
              {trip.title}
            </option>
          ))}
        </select>
      </label>
      <label className="mb-3 block">
        <span className="form-label">Day</span>
        <select value={dayNumber} onChange={(event) => setDayNumber(Number(event.target.value))} className="form-select">
          {(days.length ? days : [{ dayNumber: 1 }]).map((day) => (
            <option key={day.dayNumber} value={day.dayNumber}>
              Day {day.dayNumber}
            </option>
          ))}
        </select>
      </label>
      <label className="mb-4 block">
        <span className="form-label">Time (optional)</span>
        <input value={time} onChange={(event) => setTime(event.target.value)} placeholder="15:00" className="form-input" />
      </label>
      {conflict ? (
        <p className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-destructive" role="alert">
          Adding this to Day {dayNumber} at {conflict.time} will conflict with {conflict.name}. Nothing is overwritten until you choose to add it anyway.
        </p>
      ) : null}
      {error ? (
        <p className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <p className="mb-3 rounded-lg bg-success-soft px-3 py-2 text-sm text-foreground" role="status">
          {status}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={loading || !tripId || (Boolean(conflict) && !ackConflict)} onClick={() => confirm(false)} className={tpButtonClass()}>
          {loading ? "Adding…" : "Add to this day"}
        </button>
        {conflict && !ackConflict ? (
          <button type="button" disabled={loading || !tripId} onClick={() => { setAckConflict(true); confirm(false) }} className={tpButtonClass({ variant: "secondary" })}>
            Add anyway
          </button>
        ) : null}
        {status.includes("already planned") && item.type !== "hotel" ? (
          <button type="button" disabled={loading} onClick={() => confirm(true)} className={tpButtonClass({ variant: "secondary" })}>
            Add again
          </button>
        ) : null}
      </div>
    </Sheet>
  )
}
