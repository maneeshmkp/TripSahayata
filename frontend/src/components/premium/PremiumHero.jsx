import { Crown, Loader2 } from "lucide-react"
import { useI18n } from "../../context/I18nContext"
import { PREMIUM_GREEN as G } from "./premiumCopy"

const PHOTOS = [
  { src: "/landing/hero-lake.jpg", alt: "Traveler above a mountain lake" },
  { src: "/landing/dest-bali.jpg", alt: "Bali coastline" },
  { src: "/landing/hero-coast.jpg", alt: "Coastal town above the sea" },
]

export default function PremiumHero({ onPrimary, primaryLabel, busy, disabled, note }) {
  const { t } = useI18n()
  return (
    <header className="mb-8 grid items-center gap-8 lg:mb-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
      <div>
        <div
          className="inline-flex h-11 w-11 items-center justify-center rounded-2xl"
          style={{ backgroundColor: G.soft, color: G.main }}
        >
          <Crown className="h-5 w-5" aria-hidden />
        </div>
        <p className="mt-4 text-sm font-semibold" style={{ color: G.main }}>
          {t("premium.kicker")}
        </p>
        <h1 className="mt-2 font-heading text-[2rem] font-bold leading-[1.08] tracking-tight text-foreground sm:text-[2.5rem]">
          {t("premium.line1")}
          <br />
          {t("premium.line2")}
        </h1>
        <p className="mt-3 max-w-md text-base leading-relaxed text-muted-foreground">{t("premium.lead")}</p>
        {primaryLabel ? (
          <button
            type="button"
            onClick={onPrimary}
            disabled={busy || disabled}
            className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60"
            style={{ backgroundColor: G.fill, color: G.onFill }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {primaryLabel}
          </button>
        ) : null}
        {note ? <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">{note}</p> : null}
      </div>

      <div className="grid grid-cols-3 gap-3" aria-hidden>
        {PHOTOS.map((photo, index) => (
          <img
            key={photo.src}
            src={photo.src}
            alt=""
            width={320}
            height={420}
            className={`h-36 w-full rounded-2xl object-cover shadow-sm sm:h-44 lg:h-56 ${
              index === 1 ? "mt-6" : ""
            }`}
            loading="lazy"
            decoding="async"
          />
        ))}
      </div>
    </header>
  )
}
