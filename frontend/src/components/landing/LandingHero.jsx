"use client"

/**
 * Sage homepage hero. The right-hand collage matches the travel photo stack:
 * lake, coastal town, temple gate, trust badge, and handwritten note.
 */
import { Leaf } from "lucide-react"
import { useI18n } from "../../context/I18nContext"
import TripPlanningBar from "./TripPlanningBar"

const FRAME = "rounded-[1.45rem] bg-white p-[0.4rem] shadow-[0_18px_40px_rgba(20,70,40,0.14)]"

function LeafCluster({ className }) {
  return (
    <svg viewBox="0 0 140 180" className={className} aria-hidden>
      <path d="M78 168c-6-42 8-78 36-112 8 34 4 68-14 98 16-2 34-16 42-32-6 28-28 48-50 54-6 10-12 8-14-8z" fill="#b7d7ae" />
      <path d="M74 170c4-36 22-70 46-104" fill="none" stroke="#3f7a48" strokeWidth="2" strokeLinecap="round" />
      <path d="M70 150c-28-8-48-36-52-68 22 6 40 22 50 46-16 4-24 12-28 22 12 2 22 2 30 0z" fill="#9dcaa0" />
      <path d="M64 146c-18-18-30-42-28-66" fill="none" stroke="#3f7a48" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function TravelerFace({ position }) {
  return (
    <span
      className="inline-block h-8 w-8 rounded-full border-2 border-white bg-cover bg-no-repeat"
      style={{
        backgroundImage: "url(/landing/hero-travelers.jpg)",
        backgroundSize: "300% 100%",
        backgroundPosition: position,
      }}
    />
  )
}

function PhotoCollage() {
  const { t } = useI18n()
  return (
    <div className="relative mx-auto h-[23rem] w-full max-w-[40rem] sm:h-[27rem] lg:h-[26.5rem] lg:max-w-none">
      <LeafCluster className="pointer-events-none absolute -left-16 top-16 z-0 hidden h-44 w-36 lg:block" />
      <svg viewBox="0 0 64 40" className="pointer-events-none absolute left-[14%] top-1 z-20 hidden h-8 w-12 text-[#3f7a48] lg:block" aria-hidden>
        <path d="M8 28c6-14 10-18 14-20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M22 30c4-16 10-20 16-18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M36 32c6-12 12-14 18-10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>

      <div className={`absolute left-0 top-10 z-10 w-[58%] -rotate-[2deg] sm:top-8 lg:top-6 ${FRAME}`}>
        <img
          src="/landing/hero-lake.jpg"
          alt="Traveler looking over a mountain lake"
          width={900}
          height={675}
          className="h-56 w-full rounded-[1.15rem] object-cover object-[center_35%] sm:h-72 lg:h-[22rem]"
          // React 18.3 does not map fetchPriority; the HTML attribute still requests high priority.
          // eslint-disable-next-line react/no-unknown-property
          fetchpriority="high"
        />
      </div>

      <div className={`absolute right-[7%] top-0 z-20 w-[40%] rotate-[7deg] lg:right-[11%] ${FRAME}`}>
        <img
          src="/landing/hero-coast.jpg"
          alt="Colorful coastal town above the sea"
          width={600}
          height={800}
          className="h-40 w-full rounded-[1.1rem] object-cover sm:h-48 lg:h-[13.5rem]"
          decoding="async"
        />
      </div>

      <div className={`absolute bottom-8 right-[2%] z-30 w-[32%] rotate-[10deg] lg:bottom-[7.25rem] lg:right-[7%] ${FRAME}`}>
        <img
          src="/landing/hero-temple.jpg"
          alt="Stone temple gate in the hills"
          width={640}
          height={640}
          className="h-28 w-full rounded-[1.1rem] object-cover object-[center_30%] sm:h-36"
          decoding="async"
        />
      </div>

      <div className="absolute left-[34%] top-3 z-40 flex items-center gap-2 rounded-[1.15rem] bg-white px-2 py-1.5 shadow-[0_10px_28px_rgba(20,70,40,0.12)] sm:left-[38%] sm:top-5">
        <span className="flex -space-x-2">
          <TravelerFace position="0% center" />
          <TravelerFace position="50% center" />
          <TravelerFace position="100% center" />
        </span>
        <span className="pr-1.5 text-left leading-tight">
          <span className="block text-[0.7rem] text-muted-foreground">{t("home.trustedBy")}</span>
          <span className="block text-[0.8125rem] font-semibold text-foreground">{t("home.travelers")}</span>
        </span>
      </div>

      <div className="absolute -right-2 top-4 hidden items-start gap-0.5 text-[#245c38] lg:flex" aria-hidden>
        <svg viewBox="0 0 54 78" className="mt-1 h-[4.5rem] w-11">
          <path d="M10 12c16-10 34 2 30 22-4 18 2 30 8 38" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M36 62c6 4 10 8 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M40 66l10 8-1-12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <p className="font-[Caveat,cursive] text-[1.7rem] font-semibold leading-[0.98] text-[#1e4a30]">
          {t("home.explore")}
          <br />
          {t("home.plan")}
          <br />
          {t("home.travel")}
          <br />
          {t("home.repeat")}
        </p>
      </div>
    </div>
  )
}

export default function LandingHero() {
  const { t } = useI18n()
  return (
    <section className="relative flex min-h-[calc(100dvh-4rem)] flex-col overflow-hidden bg-[#e8f6e9] dark:bg-background">
      <div className="pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-[#d7efd8]/80 blur-2xl dark:hidden" aria-hidden />
      <div className="pointer-events-none absolute right-[-4rem] top-8 h-80 w-80 rounded-full bg-[#d4edd6]/70 blur-2xl dark:hidden" aria-hidden />
      <div className="pointer-events-none absolute bottom-10 left-1/3 h-40 w-40 rounded-full bg-[#e3f5e4] dark:hidden" aria-hidden />
      <div className="relative z-10 mx-auto grid w-full max-w-7xl items-start gap-6 px-4 pb-2 pt-24 sm:px-6 sm:pt-28 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:gap-2 lg:px-8 lg:pt-28">
        <div className="max-w-xl lg:pt-8">
          <p className="inline-flex items-center gap-2 text-sm font-medium text-secondary">
            <Leaf className="h-4 w-4" aria-hidden />
            {t("home.companion")}
          </p>
          <h1 className="mt-4 max-w-[8.4em] font-heading text-[2.05rem] font-bold leading-[1.05] tracking-tight text-foreground sm:text-[2.55rem] lg:text-[3.15rem]">
            {t("home.headline")}
          </h1>
          <p className="mt-4 max-w-[22rem] text-base leading-relaxed text-muted-foreground sm:text-[1.0625rem]">
            {t("home.subhead")}
          </p>
        </div>
        <PhotoCollage />
      </div>

      <div className="relative z-20 mx-auto -mt-8 w-full max-w-7xl px-4 pb-8 sm:-mt-12 sm:px-6 lg:-mt-20 lg:px-8 lg:pb-12">
        <TripPlanningBar />
      </div>
    </section>
  )
}
