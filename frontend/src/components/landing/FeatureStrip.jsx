"use client"

import { Link } from "react-router-dom"
import { ArrowRight, CalendarDays, Compass, FileText, Map, Wallet } from "lucide-react"
import { useAuth } from "../../context/AuthContext"
import { useI18n } from "../../context/I18nContext"
import { CATALOG_IMAGES } from "../../constants/discoveryCatalog"
import { guardLogin } from "../../utils/landingNav"

const HERO = CATALOG_IMAGES.srinagar

const ITEMS = [
  { icon: Map, titleKey: "home.planSmarter", descriptionKey: "home.planSmarterDesc", to: "/ai-itinerary" },
  { icon: CalendarDays, titleKey: "home.manageBookings", descriptionKey: "home.manageBookingsDesc", to: "/bookings" },
  { icon: Wallet, titleKey: "home.trackExpenses", descriptionKey: "home.trackExpensesDesc", to: "/analytics" },
  { icon: FileText, titleKey: "home.storeDocuments", descriptionKey: "home.storeDocumentsDesc", to: "/documents" },
  { icon: Compass, titleKey: "home.exploreDiscover", descriptionKey: "home.exploreDiscoverDesc", to: "/discover" },
]

function destinationFor(item, isAuthenticated) {
  if (item.to === "/discover" || isAuthenticated) return item.to
  return guardLogin(item.to)
}

export default function FeatureStrip() {
  const { isAuthenticated } = useAuth()
  const { t } = useI18n()
  const plan = ITEMS[0]

  return (
    <section aria-label={t("home.featuresLabel")} className="bg-[color:var(--tp-page)]">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="max-w-xl">
            <p className="font-body text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--tp-forest)]">
              {t("home.madeSimple")}
            </p>
            <h2 className="mt-4 font-heading text-[2rem] leading-[1.12] tracking-tight text-[color:var(--tp-navy)] sm:text-[2.65rem] lg:text-[3.15rem] dark:text-foreground">
              {t("home.everything")}
            </h2>
            <p className="mt-5 max-w-lg font-body text-base leading-relaxed text-foreground/80 sm:text-lg">
              {t("home.everythingLead")}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to={destinationFor(plan, isAuthenticated)}
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 font-body text-sm font-semibold text-[#062810] hover:bg-[color:var(--tp-blue-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2"
              >
                {t("home.planSmarter")}
              </Link>
              <Link
                to="/#journey"
                className="inline-flex min-h-11 items-center justify-center gap-1 rounded-full border border-[color:var(--tp-border)] bg-white px-5 font-body text-sm font-semibold text-[color:var(--tp-navy)] hover:bg-[color:var(--tp-surface-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--tp-blue)] focus-visible:ring-offset-2 dark:bg-card dark:text-foreground"
              >
                {t("home.seeHow")}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>

          <figure className="relative m-0 overflow-hidden rounded-[1.75rem] shadow-[var(--tp-shadow-medium)]">
            <img
              src={HERO.url}
              alt={HERO.alt}
              width={1280}
              height={800}
              fetchPriority="high"
              decoding="async"
              className="aspect-[4/3] w-full object-cover object-[center_40%]"
            />
            <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-5 pb-4 pt-16">
              <p className="font-body text-sm font-medium text-white">Srinagar, India</p>
              <p className="mt-1 font-body text-[0.6875rem] leading-snug text-white/90">{HERO.credit}</p>
            </figcaption>
          </figure>
        </div>

        <ul className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:mt-16 lg:grid-cols-6 lg:gap-6">
          {ITEMS.map((item, index) => {
            const Icon = item.icon
            const span = index < 3 ? "lg:col-span-2" : index === 3 ? "lg:col-span-2 lg:col-start-2" : "lg:col-span-2"
            return (
              <li key={item.titleKey} className={span}>
                <Link
                  to={destinationFor(item, isAuthenticated)}
                  className="group flex h-full flex-col rounded-3xl border border-[color:var(--tp-border)] bg-white p-6 shadow-[var(--tp-shadow-subtle)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-safe:transition motion-safe:duration-200 motion-safe:hover:-translate-y-0.5 motion-safe:hover:shadow-[var(--tp-shadow-medium)] dark:bg-card sm:p-7"
                >
                  <Icon className="h-6 w-6 text-[color:var(--tp-forest)]" aria-hidden />
                  <span className="mt-6 font-body text-lg font-semibold leading-snug text-[color:var(--tp-navy)] dark:text-foreground">
                    {t(item.titleKey)}
                  </span>
                  <span className="mt-2 flex-1 font-body text-sm leading-relaxed text-foreground/80">
                    {t(item.descriptionKey)}
                  </span>
                  <ArrowRight className="mt-6 h-4 w-4 text-[color:var(--tp-forest)] motion-safe:transition-transform motion-safe:group-hover:translate-x-1" aria-hidden />
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
