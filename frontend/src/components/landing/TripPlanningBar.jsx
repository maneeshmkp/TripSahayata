"use client"

/**
 * Floating trip planning bar — wires into Create Itinerary (destination + nights).
 * Travelers is local UI only (not stored by the create form today).
 */
import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { MapPin, Calendar, Users, ArrowRight } from "lucide-react"
import { useAuth } from "../../context/AuthContext"
import { useI18n } from "../../context/I18nContext"
import { fill } from "../../i18n/translate"
import { guardLogin } from "../../utils/landingNav"
import { buildCreatePrefill, stashCreatePrefill } from "../../utils/tripPlanning"

const POPULAR = [
  { city: "Paris", src: "/landing/dest-paris.jpg" },
  { city: "Bali", src: "/landing/dest-bali.jpg" },
  { city: "Tokyo", src: "/landing/dest-tokyo.jpg" },
  { city: "Dubai", src: "/landing/dest-dubai.jpg" },
  { city: "London", src: "/landing/dest-london.jpg" },
]

export default function TripPlanningBar() {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const { t } = useI18n()
  const [destination, setDestination] = useState("")
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  const [travelers, setTravelers] = useState(1)

  const startPlanning = (destOverride) => {
    const dest = typeof destOverride === "string" ? destOverride : destination
    const prefilled = buildCreatePrefill({
      destination: dest,
      startDate,
      endDate,
    })
    if (isAuthenticated) {
      navigate("/create", { state: { prefilled } })
      return
    }
    stashCreatePrefill(prefilled)
    navigate(guardLogin("/create"))
  }

  const onSubmit = (e) => {
    e.preventDefault()
    startPlanning()
  }

  return (
      <div className="w-full max-w-6xl mx-auto">
      <form
        onSubmit={onSubmit}
        className="landing-plan-bar rounded-[1.6rem] border border-[#edf3ee] bg-white text-[#0b3b24] shadow-[0_16px_40px_rgba(20,60,40,0.1)] focus-within:ring-2 focus-within:ring-[#14532d]/30"
      >
        <div className="flex flex-col lg:flex-row lg:items-stretch">
          <label className="landing-plan-field landing-plan-destination flex-1 min-w-0">
            <span className="landing-plan-label">
              <MapPin className="h-3.5 w-3.5" aria-hidden />
              {t("home.where")}
            </span>
            <input
              type="text"
              name="destination"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder={t("home.searchDestination")}
              autoComplete="off"
              className="landing-plan-input"
            />
          </label>

          <div className="landing-plan-divider" aria-hidden />

          <label className="landing-plan-field landing-plan-when">
            <span className="landing-plan-label">
              <Calendar className="h-3.5 w-3.5" aria-hidden />
              {t("home.when")}
            </span>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2">
              <input
                type="date"
                name="startDate"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-label={t("home.startDate")}
                className="landing-plan-input landing-plan-date [color-scheme:light]"
              />
              <span className="shrink-0 text-sm font-semibold text-[#5b6472]" aria-hidden>{t("home.to")}</span>
              <input
                type="date"
                name="endDate"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                aria-label={t("home.endDate")}
                className="landing-plan-input landing-plan-date [color-scheme:light]"
              />
            </div>
            <span className="sr-only">{t("home.datesNote")}</span>
          </label>

          <div className="landing-plan-divider" aria-hidden />

          <label className="landing-plan-field landing-plan-travelers w-full shrink-0">
            <span className="landing-plan-label">
              <Users className="h-3.5 w-3.5" aria-hidden />
              {t("home.travelersLabel")}
            </span>
            <select
              name="travelers"
              value={travelers}
              onChange={(e) => setTravelers(Number(e.target.value))}
              className="landing-plan-input appearance-none"
              aria-describedby="travelers-note"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {fill(n === 1 ? t("home.travelerOne") : t("home.travelerMany"), { count: n })}
                </option>
              ))}
            </select>
            <span id="travelers-note" className="sr-only">
              {t("home.travelersNote")}
            </span>
          </label>

          <div className="flex items-stretch p-3 sm:p-4 lg:pl-2">
            <button
              type="submit"
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[color:var(--tp-blue)] px-7 text-sm font-semibold text-[#062810] transition hover:bg-[color:var(--tp-blue-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#067a32] focus-visible:ring-offset-2 active:bg-[color:var(--tp-blue-hover)] sm:h-[3.25rem] sm:text-[0.95rem] lg:w-auto"
            >
              {t("home.startPlanning")}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      </form>

      <div className="mt-6 flex items-center justify-center gap-4 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" role="group" aria-label={t("home.cityShortcuts")}>
        <span className="shrink-0 text-sm font-medium text-muted-foreground">{t("home.cityShortcuts")}</span>
        {POPULAR.map((item) => (
          <button
            key={item.city}
            type="button"
            onClick={() => {
              setDestination(item.city)
              startPlanning(item.city)
            }}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full py-1 pr-1 text-sm font-medium text-foreground transition hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <img src={item.src} alt="" className="h-10 w-10 rounded-full object-cover ring-2 ring-white" />
            {item.city}
          </button>
        ))}
        <button
          type="button"
          onClick={() => navigate("/discover")}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-semibold text-primary hover:bg-white/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {t("home.exploreAll")}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  )
}
