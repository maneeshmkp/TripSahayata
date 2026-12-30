"use client"

/**
 * Full-bleed illustrated travel scene.
 * Contrast strategy: content-safe radial + top navy wash — not an opaque box.
 */
const HERO_SRC = "/landing/hero-travel-scene.png"

export default function HeroTravelBackground() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[#3a8fd4]" />

      <img
        src={HERO_SRC}
        alt=""
        width={1920}
        height={1080}
        className="absolute inset-0 h-full w-full scale-[1.02] object-cover object-[center_38%] sm:object-[center_34%]"
        fetchPriority="high"
        decoding="async"
      />

      {/* Top band for navbar readability */}
      <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[rgba(7,26,18,0.72)] via-[rgba(7,26,18,0.38)] to-transparent" />

      {/* Content-safe zone behind headline (center) — translucent navy, not opaque white */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(ellipse 70% 58% at 50% 38%, rgba(8, 28, 58, 0.62) 0%, rgba(8, 28, 58, 0.28) 46%, transparent 74%),
            linear-gradient(180deg, rgba(8, 28, 58, 0.2) 0%, transparent 42%, rgba(8, 28, 58, 0.28) 100%)
          `,
        }}
      />

      <div className="landing-cloud landing-cloud-a" />
      <div className="landing-cloud landing-cloud-b" />

      <div className="absolute inset-x-0 bottom-0 h-40 sm:h-52 bg-gradient-to-b from-transparent via-[color:var(--tp-page)]/75 to-[color:var(--tp-page)]" />
    </div>
  )
}
