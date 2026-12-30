"use client"

/**
 * Product landing page (`/`).
 * Travel-first hero + accurate feature storytelling. Discover destinations remain for social proof.
 */
import { lazy, Suspense, useState, useEffect } from "react"
import { Link } from "react-router-dom"
import { MapPin, ArrowRight } from "lucide-react"
import { recommendationAPI } from "../services/api"
import { useAuth } from "../context/AuthContext"
import { useI18n } from "../context/I18nContext"
import LoadingSpinner from "../components/LoadingSpinner"
import ErrorMessage from "../components/ErrorMessage"
import DestinationHeroImage from "../components/DestinationHeroImage"
import { SeoHead, LandingHero, FeatureStrip, JourneyStorySections } from "../components/landing"
import TravelDiscoverySections from "../components/discovery/TravelDiscoverySections"
import { guardLogin } from "../utils/landingNav"
import { fill } from "../i18n/translate"

const TestimonialsSection = lazy(() => import("../components/TestimonialsSection"))
const FaqSection = lazy(() => import("../components/FaqSection"))

function SectionFallback() {
  const { t } = useI18n()
  return (
    <div className="flex justify-center py-16 text-sm text-muted-foreground" aria-hidden>
      {t("home.loading")}
    </div>
  )
}

const Home = () => {
  const { isAuthenticated } = useAuth()
  const { t } = useI18n()
  const [destinations, setDestinations] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetchDestinations = async () => {
    try {
      setError(null)
      const response = await recommendationAPI.getDestinations()
      setDestinations(response.data.data.slice(0, 6))
    } catch (err) {
      console.error("Error fetching destinations:", err)
      setError(t("home.destinationsErrorBody"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchDestinations()
  }, [t])

  return (
    <div className="min-h-screen bg-[color:var(--tp-page)]">
      <SeoHead
        title={`Tripसहायता — ${t("home.companion")}`}
        description={t("home.subhead")}
      />
      <LandingHero />
      <FeatureStrip />
      <section className="bg-[color:var(--tp-page)] py-16 md:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <TravelDiscoverySections />
        </div>
      </section>
      <JourneyStorySections />

      <section className="relative py-16 md:py-24 overflow-hidden bg-[color:var(--tp-page)]">
        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-10 md:mb-12 max-w-2xl">
            <p className="tp-eyebrow">{t("home.discoverEyebrow")}</p>
            <h2 className="tp-h2 mt-3">{t("home.popular")}</h2>
            <p className="tp-lead mt-3">{t("home.popularLead")}</p>
          </div>

          {loading ? (
            <LoadingSpinner size="lg" text={t("home.loadingDestinations")} />
          ) : error ? (
            <ErrorMessage title={t("home.destinationsError")} message={error} onRetry={fetchDestinations} />
          ) : destinations.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-5">
              {destinations.map((destination, index) => {
                const to = isAuthenticated
                  ? `/recommendations?destination=${encodeURIComponent(destination.destination)}`
                  : guardLogin(
                      "/recommendations",
                      `?destination=${encodeURIComponent(destination.destination)}`,
                    )
                const featured = index === 0
                const wide = index === 3
                const col = featured
                  ? "md:col-span-7 md:row-span-2"
                  : wide
                    ? "md:col-span-12"
                    : "md:col-span-5"
                return (
                  <Link
                    key={destination.destination + index}
                    to={to}
                    className={`group relative overflow-hidden rounded-3xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] shadow-[var(--tp-shadow-subtle)] transition hover:-translate-y-0.5 hover:shadow-[var(--tp-shadow-medium)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${col}`}
                  >
                    <DestinationHeroImage
                      destination={destination.destination}
                      title={destination.title || destination.destination}
                      tags={destination.tags ?? []}
                      coverImage={destination.coverImage}
                      heightClass={featured ? "h-64 md:h-full min-h-[18rem]" : wide ? "h-44" : "h-44"}
                      roundedClass="rounded-none"
                      badge={
                        Number.isFinite(Number(destination.itineraryCount)) ? (
                          <div className="absolute top-3 right-3 rounded-full bg-black/55 px-3 py-1 text-xs text-white">
                            {fill(t(Number(destination.itineraryCount) === 1 ? "discovery.tripOne" : "discovery.trips"), { count: destination.itineraryCount })}
                          </div>
                        ) : null
                      }
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/35 to-transparent p-5 pt-16">
                      <h3 className="font-heading text-xl md:text-2xl font-bold text-white">
                        {destination.destination}
                      </h3>
                      <p className="mt-1 text-sm text-white/85">
                        {destination.nightRange.min === destination.nightRange.max
                          ? destination.nightRange.min
                          : `${destination.nightRange.min}–${destination.nightRange.max}`}{" "}
                        {destination.nightRange.max === 1 ? t("home.night") : t("home.nights")}
                      </p>
                      <span className="mt-3 inline-flex items-center text-sm font-semibold text-sky-200 group-hover:text-white">
                        {t("home.viewItineraries")}
                        <ArrowRight className="h-4 w-4 ml-1 transition group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </Link>
                )
              })}
            </div>
          ) : (
            <div className="text-center py-12">
              <MapPin className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <p className="text-muted-foreground">{t("home.emptyDestinations")}</p>
            </div>
          )}

          <div className="mt-10">
            <Link
              to={isAuthenticated ? "/recommendations" : guardLogin("/recommendations")}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[color:var(--tp-blue)] px-6 text-sm font-semibold text-[#062810] hover:bg-[color:var(--tp-blue-hover)]"
            >
              {t("home.viewAll")}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <Suspense fallback={<SectionFallback />}>
        <TestimonialsSection />
        <FaqSection />
      </Suspense>
    </div>
  )
}

export default Home
