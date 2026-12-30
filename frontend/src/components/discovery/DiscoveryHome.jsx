import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Sparkles } from "lucide-react"
import { recommendationAPI } from "../../services/api"
import DestinationHeroImage from "../DestinationHeroImage"
import { CardSkeleton } from "../ui/Skeleton"
import ErrorState from "../ui/ErrorState"
import SectionHeading from "../ui/SectionHeading"
import { tpButtonClass } from "../ui/buttonStyles"
import { destinationsForStyle, stylesFromDestinations } from "../../utils/discoveryHome"
import { useI18n } from "../../context/I18nContext"
import { fill } from "../../i18n/translate.js"

function CatalogSkeleton() {
  const { t } = useI18n()
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-live="polite">
      <span className="sr-only">{t("discovery.loading")}</span>
      {[0, 1, 2].map((key) => (
        <CardSkeleton key={key} />
      ))}
    </div>
  )
}

const CHIP =
  "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-[0.9375rem] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
const CHIP_ON = "border-primary bg-primary text-[#062810]"
const CHIP_OFF = "border-border bg-card text-foreground hover:border-foreground/30"

export default function DiscoveryHome({ onExplore }) {
  const { t } = useI18n()
  const [destinations, setDestinations] = useState([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [style, setStyle] = useState("")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    recommendationAPI
      .getDestinations()
      .then((response) => {
        if (!controller.signal.aborted) setDestinations(response.data?.data ?? [])
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [attempt])

  const styles = stylesFromDestinations(destinations)
  const shown = destinationsForStyle(destinations, style, 6)

  return (
    <div className="space-y-10">
      <section aria-labelledby="popular-destinations">
        <SectionHeading
          id="popular-destinations"
          title={t("discovery.popular")}
          description={t("discovery.popularLead")}
          actions={
            <Link
              to="/recommendations"
              className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-primary hover:bg-primary/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("discovery.matchTrips")}
            </Link>
          }
        />
        {styles.length > 0 ? (
          <div className="no-scrollbar -mx-4 mb-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0" role="group" aria-label={t("discovery.styles")}>
            <button
              type="button"
              aria-pressed={style === ""}
              onClick={() => setStyle("")}
              className={`${CHIP} ${style === "" ? CHIP_ON : CHIP_OFF}`}
            >
              {t("discovery.allStyles")}
            </button>
            {styles.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={style === item.id}
                onClick={() => setStyle(item.id)}
                className={`${CHIP} ${style === item.id ? CHIP_ON : CHIP_OFF}`}
              >
                {t(`discovery.style.${item.id}`)}
                <span className="sr-only">{fill(t("discovery.styleCount"), { count: item.count })}</span>
              </button>
            ))}
          </div>
        ) : null}
        {loading ? <CatalogSkeleton /> : null}
        {failed ? (
          <ErrorState
            partial
            title={t("discovery.popularError")}
            message={t("discovery.popularRetry")}
            onRetry={() => setAttempt((n) => n + 1)}
          />
        ) : null}
        {!loading && !failed && shown.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center text-[0.9375rem] text-muted-foreground">
            {t("discovery.popularEmpty")}
          </p>
        ) : null}
        {!loading && !failed && shown.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((destination) => (
              <button
                key={destination.destination}
                type="button"
                onClick={() => onExplore(destination.destination)}
                className="tp-card tp-card-interactive group overflow-hidden text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <DestinationHeroImage
                  destination={destination.destination}
                  title={destination.title || destination.destination}
                  tags={destination.tags ?? []}
                  coverImage={destination.coverImage}
                  heightClass="h-36"
                  roundedClass="rounded-none"
                />
                <div className="p-4">
                  <h3 className="text-[1.0625rem] font-semibold text-foreground group-hover:text-primary">{destination.destination}</h3>
                  {destination.nightRange ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {fill(
                        destination.nightRange.max === 1 ? t("discovery.nightOne") : t("discovery.nights"),
                        {
                          count:
                            destination.nightRange.min === destination.nightRange.max
                              ? destination.nightRange.min
                              : `${destination.nightRange.min}–${destination.nightRange.max}`,
                        },
                      )}
                    </p>
                  ) : null}
                  <p className="mt-1 text-sm text-muted-foreground">
                    {fill(destination.itineraryCount === 1 ? t("discovery.tripOne") : t("discovery.trips"), {
                      count: destination.itineraryCount,
                    })}
                  </p>
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <section className="tp-ai-surface p-5 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-6">
        <div>
          <h2 className="tp-h3">{t("discovery.aiTitle")}</h2>
          <p className="mt-1 max-w-xl text-[0.9375rem] text-muted-foreground">
            {t("discovery.aiLead")}
          </p>
        </div>
        <Link
          to="/ai-itinerary"
          className={tpButtonClass({ className: "mt-4 shrink-0 sm:mt-0" })}
        >
          <Sparkles className="h-4 w-4" aria-hidden />
          {t("discovery.planWithAi")}
        </Link>
      </section>
    </div>
  )
}
