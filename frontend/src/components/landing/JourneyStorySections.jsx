"use client"

/**
 * Landing storytelling — varied compositions (not repeated text+colored-box).
 */
import { Link } from "react-router-dom"
import {
  ArrowRight,
  Sparkles,
  Crown,
  Ticket,
  Wallet,
  CalendarDays,
  Compass,
  Hotel,
} from "lucide-react"
import { useAuth } from "../../context/AuthContext"
import { useI18n } from "../../context/I18nContext"
import { guardLogin } from "../../utils/landingNav"
import { bookingTypeMeta } from "../../constants/bookingTypes"
import StatusBadge from "../ui/StatusBadge"
import TravelStorySection from "./TravelStorySection"

function EntryPreview({ children }) {
  return (
    <div
      aria-hidden
      className="mt-5 rounded-2xl border border-border bg-muted/50 p-3 transition-colors duration-200 group-hover:border-primary/30 group-hover:bg-[color:var(--tp-mint)]"
    >
      {children}
    </div>
  )
}

function EntryCard({ to, icon: Icon, label, title, body, cta, preview }) {
  return (
    <Link
      to={to}
      className="group flex h-full min-h-11 cursor-pointer flex-col rounded-3xl border border-border bg-card p-5 shadow-sm transition-[transform,box-shadow,border-color] duration-200 hover:border-primary/40 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--tp-surface-muted)] motion-safe:hover:-translate-y-[3px] motion-safe:active:translate-y-0"
    >
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[color:var(--tp-mint)] text-foreground transition-colors duration-200 group-hover:bg-primary/15">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <p className="mt-4 text-[0.6875rem] font-bold uppercase tracking-[0.16em] text-[color:var(--tp-ocean)]">{label}</p>
      <h3 className="tp-h3 mt-1">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
      {preview}
      <span className="mt-auto inline-flex min-h-11 items-center gap-1.5 pt-5 text-sm font-semibold text-primary">
        {cta}
        <ArrowRight className="h-4 w-4 motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:translate-x-1" aria-hidden />
      </span>
    </Link>
  )
}

function Cta({ to, children, light = false }) {
  return (
    <Link
      to={to}
      className={
        light
          ? "inline-flex h-11 items-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-[color:var(--tp-navy)] transition hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          : "inline-flex h-11 items-center gap-2 rounded-xl bg-[color:var(--tp-blue)] px-5 text-sm font-semibold text-[#062810] transition hover:bg-[color:var(--tp-blue-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#067a32]"
      }
    >
      {children}
      <ArrowRight className="h-4 w-4" aria-hidden />
    </Link>
  )
}

export default function JourneyStorySections() {
  const { isAuthenticated } = useAuth()
  const { t } = useI18n()
  const to = (path) => (isAuthenticated ? path : guardLogin(path))

  const journey = [
    { step: "01", title: t("home.step.dream"), copy: t("home.step.dreamCopy") },
    { step: "02", title: t("home.step.plan"), copy: t("home.step.planCopy") },
    { step: "03", title: t("home.step.organize"), copy: t("home.step.organizeCopy") },
    { step: "04", title: t("home.step.travel"), copy: t("home.step.travelCopy") },
  ]

  return (
    <div id="journey">
      {/* Route journey */}
      <section className="py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="tp-eyebrow">{t("home.pathEyebrow")}</p>
            <h2 className="tp-h2 mt-3">{t("home.pathTitle")}</h2>
            <p className="tp-lead mt-3">{t("home.pathLead")}</p>
          </div>

          <ol className="relative mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <div
              aria-hidden
              className="pointer-events-none absolute left-[12%] right-[12%] top-10 hidden h-px bg-primary/25 lg:block"
            />
            {journey.map((item) => (
              <li
                key={item.step}
                className="relative rounded-2xl border border-[color:var(--tp-border)] bg-[color:var(--tp-surface)] p-5 shadow-[var(--tp-shadow-subtle)]"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[color:var(--tp-navy)] text-xs font-bold text-white">
                  {item.step}
                </span>
                <h3 className="tp-h3 mt-4">{item.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{item.copy}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Trip entry points — itineraries, bookings, and travel spending. */}
      <section className="border-y border-[color:var(--tp-border)] bg-[color:var(--tp-surface-muted)] py-16 md:py-24 dark:bg-muted/30">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="tp-eyebrow">{t("home.oneTripEyebrow")}</p>
            <h2 className="tp-h2 mt-3">{t("home.oneTripTitle")}</h2>
            <p className="tp-lead mt-3">{t("home.oneTripLead")}</p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            <EntryCard
              to={to("/itineraries")}
              icon={CalendarDays}
              label={t("home.entry.plan.label")}
              title={t("home.entry.plan.title")}
              body={t("home.entry.plan.body")}
              cta={t("home.entry.plan.cta")}
              preview={
                <EntryPreview>
                  <p className="text-xs font-bold uppercase tracking-wider text-foreground">{t("home.day01")}</p>
                  <ul className="mt-2 space-y-1.5">
                    {[
                      [t("home.day.walk"), t("home.preview.morning")],
                      [t("home.day.cafe"), t("home.preview.afternoon")],
                    ].map(([name, when]) => (
                      <li key={name} className="flex items-center justify-between gap-3 rounded-lg bg-card px-3 py-2">
                        <span className="min-w-0 truncate text-sm font-medium text-foreground">{name}</span>
                        <span className="shrink-0 text-xs font-semibold text-muted-foreground">{when}</span>
                      </li>
                    ))}
                    <li className="flex items-center gap-2 rounded-lg bg-card px-3 py-2 text-sm font-medium text-foreground">
                      <Hotel className="h-3.5 w-3.5 shrink-0 text-[color:var(--tp-ocean)]" />
                      {t("home.day.checkin")}
                    </li>
                  </ul>
                </EntryPreview>
              }
            />
            <EntryCard
              to={to("/bookings")}
              icon={Ticket}
              label={t("home.entry.organize.label")}
              title={t("home.entry.organize.title")}
              body={t("home.entry.organize.body")}
              cta={t("home.entry.organize.cta")}
              preview={
                <EntryPreview>
                  <ul className="space-y-1.5">
                    {[
                      ["flight", "home.preview.flight", "success", "home.preview.confirmed"],
                      ["hotel", "home.preview.hotel", "info", "home.preview.upcoming"],
                      ["activity", "home.preview.activity", "warning", "home.preview.pending"],
                    ].map(([type, labelKey, tone, statusKey]) => {
                      const meta = bookingTypeMeta(type)
                      return (
                        <li key={type} className="flex items-center justify-between gap-2 rounded-lg bg-card px-3 py-2">
                          <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-sm" aria-hidden>
                              {meta.icon}
                            </span>
                            {t(labelKey)}
                          </span>
                          <StatusBadge tone={tone} className="shrink-0 px-2 py-0 text-xs">
                            {t(statusKey)}
                          </StatusBadge>
                        </li>
                      )
                    })}
                  </ul>
                </EntryPreview>
              }
            />
            <EntryCard
              to={to("/analytics")}
              icon={Wallet}
              label={t("home.entry.control.label")}
              title={t("home.entry.control.title")}
              body={t("home.entry.control.body")}
              cta={t("home.entry.control.cta")}
              preview={
                <EntryPreview>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      ["home.preview.budget", "w-full"],
                      ["home.preview.spent", "w-3/5"],
                      ["home.preview.remaining", "w-2/5"],
                    ].map(([key, width]) => (
                      <div key={key} className="rounded-lg bg-card px-2 py-2">
                        <p className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">{t(key)}</p>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className={`h-full rounded-full bg-[hsl(var(--success))] ${width}`} />
                        </div>
                      </div>
                    ))}
                  </div>
                </EntryPreview>
              }
            />
          </div>
        </div>
      </section>

      <TravelStorySection />

      {/* AI assistant */}
      <section className="relative overflow-hidden py-16 md:py-24">
        <div className="absolute inset-0 bg-gradient-to-br from-[#0b3b24] via-[#0b3b24] to-[#14532d]" />
        <div
          aria-hidden
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              "radial-gradient(circle at 15% 20%, rgba(56,189,248,0.35), transparent 35%), radial-gradient(circle at 85% 70%, rgba(125,211,252,0.25), transparent 40%)",
          }}
        />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:px-8">
          <div>
            <p className="text-[0.7rem] font-bold uppercase tracking-[0.18em] text-sky-200">Tripसहायता</p>
            <h2 className="mt-3 font-heading text-3xl sm:text-4xl font-bold text-white tracking-tight">
              {t("home.aiTitle")}
            </h2>
            <p className="mt-4 max-w-lg text-sky-100/90 leading-relaxed">{t("home.aiLead")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Cta to={to("/ai-itinerary")} light>
                {t("home.openPlanner")}
              </Cta>
              <Link
                to={to("/chat")}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/30 px-5 text-sm font-semibold text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Sparkles className="h-4 w-4" aria-hidden />
                {t("home.openCopilot")}
              </Link>
            </div>
          </div>

          <div className="rounded-3xl border border-white/15 bg-white/10 p-5 backdrop-blur-md text-sky-50">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-200/90">{t("home.sampleBrief")}</p>
            <p className="mt-3 text-sm leading-relaxed">{t("home.sampleText")}</p>
            <div className="mt-5 space-y-2">
              {[t("home.ai.1"), t("home.ai.2"), t("home.ai.3")].map((line, i) => (
                <div
                  key={line}
                  className="rounded-xl bg-white/10 px-3 py-2 text-sm"
                  style={{ opacity: 1 - i * 0.12 }}
                >
                  {line}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Discover cue */}
      <section className="py-14 md:py-16">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex items-start gap-3">
            <Compass className="mt-1 h-6 w-6 text-[color:var(--tp-ocean)]" aria-hidden />
            <div>
              <h2 className="tp-h3">{t("home.inspiration")}</h2>
              <p className="tp-lead mt-1">{t("home.inspirationLead")}</p>
            </div>
          </div>
          <Cta to={to("/discover")}>{t("home.openDiscover")}</Cta>
        </div>
      </section>

      {/* Premium */}
      <section className="pb-20 md:pb-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="overflow-hidden rounded-[2rem] border border-[color:var(--tp-border)] bg-[color:var(--tp-navy)] px-6 py-12 text-center sm:px-12">
            <Crown className="mx-auto h-8 w-8 text-amber-300" aria-hidden />
            <h2 className="mt-4 font-heading text-3xl sm:text-4xl font-bold text-white">{t("home.premiumTitle")}</h2>
            <p className="mx-auto mt-3 max-w-xl text-sky-100/85">{t("home.premiumLead")}</p>
            <Link
              to="/premium"
              className="mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-white px-6 text-sm font-semibold text-[color:var(--tp-navy)] hover:bg-sky-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {t("home.viewPremium")}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
